import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { newRequestId } from '../common/crypto';
import { ApiError, badRequest, notFound } from '../common/http-error';
import { loadConfig } from '../config';
import { GatewayCore } from '../core/gateway-core';
import { Db } from '../db/db';
import { inputJsonSchema, loadCatalog, outputJsonSchema, validateInput } from '../operations/registry';
import type { OperationDefinition } from '../operations/registry';
import { effectivePolicy, parsePolicy } from '../routing/policy';
import { GroupsController } from './groups.controller';
import { mappingSourceFor, proposeForGroup, testMapping } from './proposer';
import { audit, CurrentSession, parse, SessionGuard } from './session';
import type { Session } from './session';

const FN_SLUG = /^[a-z0-9]+(_[a-z0-9]+)*$/;

const CreateDraft = z.object({
  operation: z.string(),
  slug: z.string().max(64).regex(FN_SLUG).optional(),
  groupSourceIds: z.array(z.string().uuid()).min(1).max(20),
  /** Editable example request body, validated against the contract. */
  exampleInput: z.record(z.string(), z.string()).optional(),
});

/**
 * A test example rebuilt from what's documented: the contract's own example inputs and the endpoint's
 * documented example response. Used when a mapping's original example was lost (e.g. older builds).
 */
function fixtureFromDocs(op: OperationDefinition, doc: { responseExample?: unknown } | null) {
  if (doc?.responseExample === undefined) return undefined;
  return { input: Object.fromEntries(op.input.filter((f) => f.required !== false).map((f) => [f.name, f.example])), response: doc.responseExample };
}

const UpdateFunction = z.object({
  policyOverride: z.any().optional(),
  exampleInput: z.record(z.string(), z.string()).optional(),
  candidates: z
    .array(z.object({ id: z.string().uuid(), priority: z.number().int().min(0).max(1000).optional(), enabled: z.boolean().optional() }))
    .optional(),
});

@Controller('control/groups/:groupId/functions')
@UseGuards(SessionGuard)
export class FunctionsController {
  constructor(
    private readonly db: Db,
    private readonly core: GatewayCore,
    private readonly groups: GroupsController,
  ) {}

  private async ownedFunction(s: Session, groupId: string, functionId: string) {
    await this.groups.ownedGroup(s, groupId);
    const fn = await this.db.one(`select * from group_functions where id = $1 and group_id = $2`, [functionId, groupId]);
    if (!fn) throw notFound('Function not found');
    return fn;
  }

  @Get()
  async list(@CurrentSession() s: Session, @Param('groupId', ParseUUIDPipe) groupId: string) {
    await this.groups.ownedGroup(s, groupId);
    return { functions: await this.db.many(`select * from group_functions where group_id = $1 order by created_at`, [groupId]) };
  }

  /** Proposals from this group's selected sources only. No writes. */
  @Post('propose')
  @HttpCode(200)
  async propose(@CurrentSession() s: Session, @Param('groupId', ParseUUIDPipe) groupId: string) {
    await this.groups.ownedGroup(s, groupId);
    return proposeForGroup(this.db, s.workspaceId, groupId);
  }

  /** Create (or extend) a draft function from selected group sources. New candidates start disabled. */
  @Post()
  async createDraft(@CurrentSession() s: Session, @Param('groupId', ParseUUIDPipe) groupId: string, @Body() body: unknown) {
    await this.groups.ownedGroup(s, groupId);
    const input = parse(CreateDraft, body);
    const op = (await loadCatalog(this.db, s.workspaceId)).latest(input.operation);
    if (!op) throw badRequest('Unknown canonical operation');
    const slug = input.slug ?? op.functionSlug;
    if (input.exampleInput) {
      const check = validateInput(op, input.exampleInput);
      if (!check.ok) throw badRequest(`Example payload: ${check.message}`, 'invalid_example');
    }
    const sources = await this.db.many(
      `select gs.id as group_source_id, e.id, e.template_key, e.draft_mapping
         from group_sources gs join endpoints e on e.id = gs.endpoint_id and e.workspace_id = $3 and e.removed_at is null
        where gs.id = any($1) and gs.group_id = $2 and gs.enabled`,
      [input.groupSourceIds, groupId, s.workspaceId],
    );
    if (sources.length !== new Set(input.groupSourceIds).size) throw badRequest('Every source must be an enabled member of this group');
    // Keep the caller's order: it sets each new candidate's priority (the order tried in fixed-order routing).
    // The query above returns rows in no particular order.
    sources.sort((a, b) => input.groupSourceIds.indexOf(a.group_source_id) - input.groupSourceIds.indexOf(b.group_source_id));

    return this.db.tx(async (client) => {
      const existing = await client.query(`select * from group_functions where group_id = $1 and slug = $2 for update`, [groupId, slug]);
      let fn = existing.rows[0];
      if (fn && (fn.operation !== op.slug || fn.operation_version !== op.version)) {
        throw new ApiError(
          409,
          'contract_mismatch',
          `Function "${slug}" already serves ${fn.operation} ${fn.operation_version}; a different contract needs a new function`,
        );
      }
      if (!fn) {
        fn = (
          await client.query(
            `insert into group_functions (group_id, slug, operation, operation_version, status, config_version, example_input) values ($1,$2,$3,$4,'draft',0,$5) returning *`,
            [groupId, slug, op.slug, op.version, input.exampleInput ? JSON.stringify(input.exampleInput) : null],
          )
        ).rows[0];
      }
      if (existing.rows[0] && input.exampleInput) {
        await client.query(`update group_functions set example_input = $2 where id = $1`, [fn.id, JSON.stringify(input.exampleInput)]);
      }
      const added: string[] = [];
      for (const src of sources) {
        const mapping = mappingSourceFor(src);
        if (!mapping || mapping.operation !== op.slug || mapping.operationVersion !== op.version) {
          throw badRequest(`Source ${src.group_source_id} has no mapping for ${op.slug} ${op.version}`);
        }
        const tests = testMapping(op, mapping);
        const adapterId = await this.ensureAdapter(client, s, src.id, op.slug, op.version, mapping, tests);
        const inserted = await client.query(
          `insert into function_candidates (function_id, group_source_id, adapter_version_id, enabled, priority)
           values ($1,$2,$3,false, 100 + (select count(*) from function_candidates where function_id = $1) * 10)
           on conflict (function_id, group_source_id) do nothing returning id`,
          [fn.id, src.group_source_id, adapterId],
        );
        if (inserted.rows[0]) added.push(inserted.rows[0].id);
      }
      await client.query(`insert into audit_events (workspace_id, actor_id, action, target, detail) values ($1,$2,'function.drafted',$3,$4)`, [
        s.workspaceId,
        s.userId,
        fn.id,
        { added },
      ]);
      return { function: fn, addedCandidates: added };
    });
  }

  /** Adapter versions are immutable: reuse an identical one, otherwise append a new version as a draft. */
  private async ensureAdapter(client: PoolClient, s: Session, endpointId: string, operation: string, version: string, source: any, tests: any[]) {
    const same = await client.query(
      `select id from adapter_versions where endpoint_id = $1 and operation = $2 and operation_version = $3 and mapping = $4 and status <> 'retired'
       order by version desc limit 1`,
      [endpointId, operation, version, JSON.stringify(source.mapping)],
    );
    // The adapter keeps its own test example (the endpoint's draft slot can later be reused for another function).
    if (same.rows[0]) {
      await client.query(
        `update adapter_versions set provenance = provenance || jsonb_build_object('fixture', $2::jsonb) where id = $1 and not provenance ? 'fixture'`,
        [same.rows[0].id, JSON.stringify(source.fixture ?? null)],
      );
      return same.rows[0].id as string;
    }
    const next = await client.query(`select coalesce(max(version), 0) + 1 as v from adapter_versions where endpoint_id = $1 and operation = $2`, [
      endpointId,
      operation,
    ]);
    const row = await client.query(
      `insert into adapter_versions (workspace_id, endpoint_id, operation, operation_version, version, mapping, status, test_results, provenance)
       values ($1,$2,$3,$4,$5,$6,'draft',$7,$8) returning id`,
      [
        s.workspaceId,
        endpointId,
        operation,
        version,
        next.rows[0].v,
        JSON.stringify(source.mapping),
        JSON.stringify(tests),
        { ...source.provenance, fixture: source.fixture },
      ],
    );
    return row.rows[0].id as string;
  }

  @Get(':functionId')
  async get(@CurrentSession() s: Session, @Param('groupId', ParseUUIDPipe) groupId: string, @Param('functionId', ParseUUIDPipe) functionId: string) {
    const fn = await this.ownedFunction(s, groupId, functionId);
    const group = await this.groups.ownedGroup(s, groupId);
    const op = (await loadCatalog(this.db, s.workspaceId)).get(fn.operation, fn.operation_version)!;
    const candidates = await this.db.many(
      `select fc.id, fc.priority, fc.enabled, gs.enabled as source_enabled, e.id as endpoint_id, e.name as endpoint_name, e.cost_micros,
              p.supplier, p.failure_domain, c.status as connection_status, c.marketplace,
              av.id as adapter_version_id, av.version as adapter_version, av.status as adapter_status, av.mapping, av.test_results, av.provenance,
              fc.last_sampled_at, fc.last_sample_ok, fc.last_sample_detail
         from function_candidates fc join group_sources gs on gs.id = fc.group_source_id
         join endpoints e on e.id = gs.endpoint_id join providers p on p.id = e.provider_id join connections c on c.id = e.connection_id
         join adapter_versions av on av.id = fc.adapter_version_id
        where fc.function_id = $1 and e.workspace_id = $2 order by fc.priority`,
      [functionId, s.workspaceId],
    );
    const history = await this.db.many(
      `select config_version, created_at from function_config_history where function_id = $1 order by config_version desc`,
      [functionId],
    );
    const url = `${loadConfig().gatewayPublicUrl}/${group.owner_namespace_id}/${group.slug}/${fn.slug}`;
    const example = Object.fromEntries(op.input.map((f) => [f.name, f.example]));
    // Which API the router would try first (active) and next (main backup) right now.
    const loaded = await this.core.loadFunction(functionId, s.workspaceId, fn.status !== 'published');
    const order = loaded ? await this.core.routingOrder(loaded, fn.status !== 'published') : [];
    return {
      function: { ...fn, policy_effective: effectivePolicy(group.policy, fn.policy_override), url },
      operation: {
        slug: op.slug,
        version: op.version,
        title: op.title,
        capabilities: op.capabilities,
        input: inputJsonSchema(op),
        output: outputJsonSchema(op),
      },
      candidates: candidates.map((c) => {
        const rank = order.indexOf(c.id);
        return { ...c, role: rank === 0 ? 'active' : rank === 1 ? 'backup' : rank > 1 ? 'standby' : 'unavailable' };
      }),
      exampleInput: loaded ? await this.core.exampleInput(loaded) : example,
      history,
      health: fn.status === 'published' ? await this.core.functionHealth(functionId, s.workspaceId) : null,
      curl: `curl -X POST ${url} \\\n  -H "Authorization: Bearer $ARK3_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '${JSON.stringify(example)}'`,
    };
  }

  @Patch(':functionId')
  async update(
    @CurrentSession() s: Session,
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('functionId', ParseUUIDPipe) functionId: string,
    @Body() body: unknown,
  ) {
    await this.ownedFunction(s, groupId, functionId);
    const input = parse(UpdateFunction, body);
    if (input.exampleInput !== undefined) {
      const current = await this.ownedFunction(s, groupId, functionId);
      const op = (await loadCatalog(this.db, s.workspaceId)).get(current.operation, current.operation_version)!;
      const check = validateInput(op, input.exampleInput);
      if (!check.ok) throw badRequest(`Example payload: ${check.message}`, 'invalid_example');
      await this.db.many(`update group_functions set example_input = $2 where id = $1`, [functionId, JSON.stringify(input.exampleInput)]);
    }
    if (input.policyOverride !== undefined) {
      if (input.policyOverride !== null) {
        try {
          parsePolicy(input.policyOverride);
        } catch (error) {
          throw badRequest((error as Error).message, 'invalid_policy');
        }
      }
      await this.db.many(`update group_functions set policy_override = $2 where id = $1`, [functionId, input.policyOverride]);
    }
    for (const c of input.candidates ?? []) {
      // Enabling is only allowed for candidates whose adapter is approved.
      await this.db.many(
        `update function_candidates fc set priority = coalesce($3, fc.priority),
                enabled = case when $4::boolean is true and exists (select 1 from adapter_versions av where av.id = fc.adapter_version_id and av.status = 'approved')
                               then true when $4::boolean is false then false else fc.enabled end
          where fc.id = $1 and fc.function_id = $2`,
        [c.id, functionId, c.priority ?? null, c.enabled ?? null],
      );
    }
    await audit(this.db, s, 'function.updated', functionId);
    return this.get(s, groupId, functionId);
  }

  /** Review complete: re-run tests, approve adapters, enable candidates, bump config version. */
  @Post(':functionId/publish')
  @HttpCode(200)
  async publish(
    @CurrentSession() s: Session,
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('functionId', ParseUUIDPipe) functionId: string,
    @Body() body: unknown,
  ) {
    const fn = await this.ownedFunction(s, groupId, functionId);
    const { candidateIds } = parse(z.object({ candidateIds: z.array(z.string().uuid()).optional() }), body);
    const op = (await loadCatalog(this.db, s.workspaceId)).get(fn.operation, fn.operation_version)!;
    const result = await this.db.tx(async (client) => {
      const rows = (
        await client.query(
          `select fc.id, fc.enabled, av.id as adapter_id, av.status, av.mapping, av.provenance, e.template_key, e.draft_mapping, e.doc, e.id as endpoint_id
             from function_candidates fc join adapter_versions av on av.id = fc.adapter_version_id
             join group_sources gs on gs.id = fc.group_source_id and gs.enabled join endpoints e on e.id = gs.endpoint_id and e.removed_at is null
            where fc.function_id = $1 and av.workspace_id = $2`,
          [functionId, s.workspaceId],
        )
      ).rows;
      const toPublish = rows.filter((r) => r.enabled || !candidateIds || candidateIds.includes(r.id));
      if (!toPublish.length) throw new ApiError(422, 'nothing_to_publish', 'No candidates to publish');
      for (const r of toPublish) {
        // Test against the adapter's own example. The endpoint's draft is only a fallback for older adapters, and only
        // when it's for this same function (a later build may have reused the endpoint's draft slot for another one).
        const source = mappingSourceFor({ id: r.endpoint_id, template_key: r.template_key, draft_mapping: r.draft_mapping });
        const fixture =
          r.provenance?.fixture ??
          (source && source.operation === fn.operation && source.operationVersion === fn.operation_version ? source.fixture : undefined) ??
          fixtureFromDocs(op, r.doc);
        if (!fixture)
          throw new ApiError(422, 'tests_failed', 'Publication blocked: this mapping has no test example and its API has no documented example');
        const tests = testMapping(op, {
          operation: op.slug,
          operationVersion: op.version,
          mapping: r.mapping,
          fixture,
          provenance: r.provenance ?? { kind: 'ai' },
        });
        const failed = tests.filter((t) => !t.passed);
        if (failed.length) {
          throw new ApiError(
            422,
            'tests_failed',
            `Publication blocked: ${failed.map((t) => `${t.name}${t.detail ? ` (${t.detail})` : ''}`).join('; ')}`,
          );
        }
        await client.query(
          `update adapter_versions set status = 'approved', approved_by = $2, approved_at = now(), test_results = $3 where id = $1 and status = 'draft'`,
          [r.adapter_id, s.userId, JSON.stringify(tests)],
        );
        await client.query(`update function_candidates set enabled = true where id = $1`, [r.id]);
      }
      const updated = (
        await client.query(
          `update group_functions set status = 'published', config_version = config_version + 1, published_at = now() where id = $1 returning *`,
          [functionId],
        )
      ).rows[0];
      await this.snapshot(client, s, functionId, updated.config_version);
      return updated;
    });
    await audit(this.db, s, 'function.published', functionId, { configVersion: result.config_version });
    return this.get(s, groupId, functionId);
  }

  private async snapshot(client: PoolClient, s: Session, functionId: string, version: number) {
    const cands = await client.query(`select id, adapter_version_id, enabled, priority from function_candidates where function_id = $1`, [
      functionId,
    ]);
    await client.query(`insert into function_config_history (function_id, config_version, snapshot, created_by) values ($1,$2,$3,$4)`, [
      functionId,
      version,
      JSON.stringify({ candidates: cands.rows }),
      s.userId,
    ]);
  }

  @Post(':functionId/rollback')
  @HttpCode(200)
  async rollback(
    @CurrentSession() s: Session,
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('functionId', ParseUUIDPipe) functionId: string,
    @Body() body: unknown,
  ) {
    await this.ownedFunction(s, groupId, functionId);
    const { configVersion } = parse(z.object({ configVersion: z.number().int().min(1) }), body);
    await this.db.tx(async (client) => {
      const h = await client.query(`select snapshot from function_config_history where function_id = $1 and config_version = $2`, [
        functionId,
        configVersion,
      ]);
      if (!h.rows[0]) throw notFound('No such config version');
      const snap = h.rows[0].snapshot.candidates as Array<{ id: string; adapter_version_id: string; enabled: boolean; priority: number }>;
      await client.query(`update function_candidates set enabled = false where function_id = $1`, [functionId]);
      for (const c of snap) {
        await client.query(`update function_candidates set enabled = $2, adapter_version_id = $3, priority = $4 where id = $1 and function_id = $5`, [
          c.id,
          c.enabled,
          c.adapter_version_id,
          c.priority,
          functionId,
        ]);
      }
      const updated = await client.query(`update group_functions set config_version = config_version + 1 where id = $1 returning config_version`, [
        functionId,
      ]);
      await this.snapshot(client, s, functionId, updated.rows[0].config_version);
    });
    await audit(this.db, s, 'function.rolled_back', functionId, { to: configVersion });
    return this.get(s, groupId, functionId);
  }

  @Delete(':functionId')
  async unpublish(
    @CurrentSession() s: Session,
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('functionId', ParseUUIDPipe) functionId: string,
  ) {
    await this.ownedFunction(s, groupId, functionId);
    await this.db.many(`update group_functions set status = 'unpublished' where id = $1`, [functionId]);
    await audit(this.db, s, 'function.unpublished', functionId);
    return { unpublished: true };
  }

  /** Test from the dashboard: a real routed request through this group's candidates. */
  /** Sample-test every API behind the function now (one call each, with its example input). */
  @Post(':functionId/sample')
  @HttpCode(200)
  async sample(
    @CurrentSession() s: Session,
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('functionId', ParseUUIDPipe) functionId: string,
  ) {
    const row = await this.ownedFunction(s, groupId, functionId);
    const fn = await this.core.loadFunction(functionId, s.workspaceId, true);
    if (!fn) throw notFound('Function not found');
    const results = await this.core.sampleFunction(fn, row.status !== 'published');
    await audit(this.db, s, 'function.sampled', functionId, { passed: results.filter((r) => r.ok).length, total: results.length });
    return { results };
  }

  @Post(':functionId/test')
  @HttpCode(200)
  async test(
    @CurrentSession() s: Session,
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('functionId', ParseUUIDPipe) functionId: string,
    @Body() body: unknown,
  ) {
    await this.ownedFunction(s, groupId, functionId);
    // draft: true tests unpublished candidates before publishing (onboarding step 7).
    const { input, draft } = parse(z.object({ input: z.any(), draft: z.boolean().default(false) }), body);
    const fn = await this.core.loadFunction(functionId, s.workspaceId, draft);
    if (!fn) throw new ApiError(422, 'not_published', 'Publish the function before testing it, or test the draft');
    const requestId = newRequestId();
    const result = await this.core.execute(fn, input, requestId, null, draft);
    return {
      status: result.status,
      body: result.body,
      attempts: result.attempts.map((a) => ({
        seq: a.seq,
        provider: a.candidate.providerName,
        endpointId: a.candidate.endpointId,
        classification: a.classification,
        httpStatus: a.httpStatus,
        durationMs: a.durationMs,
        detail: a.detail,
      })),
      excluded: result.excluded,
    };
  }
}
