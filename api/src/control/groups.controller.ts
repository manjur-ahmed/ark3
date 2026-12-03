import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { ApiError, badRequest, conflict, notFound } from '../common/http-error';
import { loadConfig } from '../config';
import { GatewayCore } from '../core/gateway-core';
import { Db } from '../db/db';
import { loadCatalog } from '../operations/registry';
import { DEFAULT_POLICY, parsePolicy } from '../routing/policy';
import { audit, CurrentSession, parse, SessionGuard } from './session';
import type { Session } from './session';

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
    .replace(/-+$/g, '');
}

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const CreateGroup = z.object({
  displayName: z.string().trim().min(1).max(80),
  slug: z.string().max(64).regex(SLUG, 'lowercase letters, digits and single hyphens only').optional(),
  endpointIds: z.array(z.string().uuid()).max(50).default([]),
  /** An unbound key (groups: []) to scope to this group as it's created. */
  keyId: z.string().uuid().optional(),
});

const UpdateGroup = z.object({
  displayName: z.string().trim().min(1).max(80).optional(),
  slug: z.string().optional(),
  policy: z.any().optional(),
  /** Sample testing: periodic real calls to every API behind each published function (uses the customer's quota). */
  samplingEnabled: z.boolean().optional(),
  /** Once a day, every 2 or 3 days, or once a week. */
  samplingIntervalMinutes: z.union([z.literal(1440), z.literal(2880), z.literal(4320), z.literal(10080)]).optional(),
  /** Sample every function on every API, instead of one function per API (more calls). */
  samplingAllFunctions: z.boolean().optional(),
});

export const READINESS_ORDER = ['unavailable', 'degraded', 'single', 'untested', 'redundant'] as const;

@Controller('control/groups')
@UseGuards(SessionGuard)
export class GroupsController {
  constructor(
    private readonly db: Db,
    private readonly core: GatewayCore,
  ) {}

  async ownedGroup(s: Session, id: string) {
    const g = await this.db.one(`select * from groups where id = $1 and workspace_id = $2 and deleted_at is null`, [id, s.workspaceId]);
    if (!g) throw notFound('Group not found');
    return g;
  }

  private baseUrl(namespace: string, slug: string) {
    return `${loadConfig().gatewayPublicUrl}/${namespace}/${slug}`;
  }

  async groupHealth(s: Session, groupId: string) {
    const fns = await this.db.many(`select id, slug from group_functions where group_id = $1 and status = 'published'`, [groupId]);
    if (!fns.length) return { readiness: 'no_functions' as const, functions: [] };
    const functions = await Promise.all(fns.map(async (f) => ({ id: f.id, slug: f.slug, ...(await this.core.functionHealth(f.id, s.workspaceId)) })));
    const worst = functions.map((f) => f.readiness).sort((a, b) => READINESS_ORDER.indexOf(a) - READINESS_ORDER.indexOf(b))[0];
    return { readiness: worst, functions };
  }

  @Get()
  async list(@CurrentSession() s: Session) {
    const groups = await this.db.many(
      `select g.id, g.display_name, g.slug, g.owner_namespace_id, g.created_at, g.build_status,
              (select count(*)::int from group_sources gs where gs.group_id = g.id and gs.enabled) as source_count,
              (select count(*)::int from group_functions gf where gf.group_id = g.id and gf.status = 'published') as function_count
         from groups g where g.workspace_id = $1 and g.deleted_at is null order by g.created_at`,
      [s.workspaceId],
    );
    return {
      groups: await Promise.all(
        groups.map(async (g) => ({
          ...g,
          base_url: this.baseUrl(g.owner_namespace_id, g.slug),
          health: (await this.groupHealth(s, g.id)).readiness,
        })),
      ),
    };
  }

  @Post()
  async create(@CurrentSession() s: Session, @Body() body: unknown) {
    const input = parse(CreateGroup, body);
    const slug = input.slug ?? slugify(input.displayName);
    if (!slug || !SLUG.test(slug)) throw badRequest('Could not derive a URL slug from that name; provide one');
    const endpointIds = [...new Set(input.endpointIds)];
    if (endpointIds.length) {
      const owned = await this.db.one(`select count(*)::int as n from endpoints where id = any($1) and workspace_id = $2 and removed_at is null`, [
        endpointIds,
        s.workspaceId,
      ]);
      if (owned.n !== endpointIds.length) throw badRequest('One or more selected APIs are not imported in this workspace');
    }
    const group = await this.db
      .tx(async (client) => {
        const g = await client.query(
          `insert into groups (workspace_id, owner_namespace_id, display_name, slug, policy) values ($1,$2,$3,$4,$5) returning id, slug, display_name`,
          [s.workspaceId, s.publicId, input.displayName, slug, DEFAULT_POLICY],
        );
        for (const endpointId of endpointIds) {
          await client.query(`insert into group_sources (group_id, endpoint_id) values ($1,$2)`, [g.rows[0].id, endpointId]);
        }
        if (input.keyId) {
          const bound = await client.query(
            `update gateway_keys set scopes = jsonb_build_object('groups', jsonb_build_array($1::text)), name = left($4 || ' key', 60)
              where id = $2 and workspace_id = $3 and revoked_at is null and scopes->'groups' = '[]'::jsonb returning id`,
            [g.rows[0].id, input.keyId, s.workspaceId, input.displayName],
          );
          if (!bound.rowCount) throw badRequest('That key can’t be attached to a new group');
          // Unbound keys left behind (e.g. the page was reloaded) are revoked.
          await client.query(
            `update gateway_keys set revoked_at = now() where workspace_id = $1 and revoked_at is null and scopes->'groups' = '[]'::jsonb`,
            [s.workspaceId],
          );
        }
        return g.rows[0];
      })
      .catch((error: { code?: string }) => {
        if (error.code === '23505') throw conflict(`A group with the URL slug "${slug}" already exists`, 'slug_taken');
        throw error;
      });
    await audit(this.db, s, 'group.created', group.id, { slug });
    return { group: { ...group, base_url: this.baseUrl(s.publicId, slug) } };
  }

  @Get(':id')
  async get(@CurrentSession() s: Session, @Param('id', ParseUUIDPipe) id: string) {
    const g = await this.ownedGroup(s, id);
    const sources = await this.db.many(
      `select gs.id, gs.enabled, gs.created_at, e.id as endpoint_id, e.name, e.method, e.path, e.cost_micros,
              p.supplier, p.failure_domain, c.marketplace, c.label as connection_label, c.status as connection_status
         from group_sources gs join endpoints e on e.id = gs.endpoint_id join providers p on p.id = e.provider_id
         join connections c on c.id = e.connection_id
        where gs.group_id = $1 and e.workspace_id = $2 and e.removed_at is null order by gs.created_at`,
      [id, s.workspaceId],
    );
    const functions = await this.db.many(
      `select gf.id, gf.slug, gf.operation, gf.operation_version, gf.status, gf.config_version, gf.published_at,
              (select count(*)::int from function_candidates fc where fc.function_id = gf.id and fc.enabled) as candidate_count,
              -- Different APIs behind the function: 2+ means it's shared, so one can back up another.
              (select count(distinct e.provider_id)::int from function_candidates fc
                 join group_sources gs on gs.id = fc.group_source_id join endpoints e on e.id = gs.endpoint_id
                -- Drafts keep their candidates disabled until published, so count them all for a draft.
                where fc.function_id = gf.id and (fc.enabled or gf.status = 'draft')) as provider_count,
              -- The APIs behind it, by name (same rule as provider_count).
              (select coalesce(array_agg(distinct p.supplier order by p.supplier), '{}') from function_candidates fc
                 join group_sources gs on gs.id = fc.group_source_id join endpoints e on e.id = gs.endpoint_id join providers p on p.id = e.provider_id
                where fc.function_id = gf.id and (fc.enabled or gf.status = 'draft')) as suppliers,
              -- Sample tests: how many of its APIs passed their latest one, out of how many were sampled.
              (select count(*)::int from function_candidates fc where fc.function_id = gf.id and fc.last_sample_ok) as samples_passed,
              (select count(*)::int from function_candidates fc where fc.function_id = gf.id and fc.last_sampled_at is not null) as samples_run,
              -- Last 7 days of real traffic.
              (select count(*)::int from request_traces t where t.function_id = gf.id and t.created_at > now() - interval '7 days') as requests_7d,
              (select count(*)::int from request_traces t where t.function_id = gf.id and t.created_at > now() - interval '7 days' and t.outcome = 'success') as successes_7d,
              (select percentile_cont(0.5) within group (order by t.duration_ms) from request_traces t
                where t.function_id = gf.id and t.created_at > now() - interval '7 days' and t.outcome = 'success') as p50_ms_7d,
              (select max(t.created_at) from request_traces t where t.function_id = gf.id) as last_request_at
         from group_functions gf where gf.group_id = $1 order by gf.created_at`,
      [id],
    );
    const catalog = await loadCatalog(this.db, s.workspaceId);
    for (const f of functions) {
      const op = catalog.get(f.operation, f.operation_version);
      f.title = op?.title ?? f.slug;
      f.inputs = op?.input.map((i) => i.name) ?? [];
      f.p50_ms_7d = f.p50_ms_7d === null ? null : Math.round(f.p50_ms_7d);
    }
    return {
      group: {
        id: g.id,
        display_name: g.display_name,
        slug: g.slug,
        policy: parsePolicy(g.policy),
        base_url: this.baseUrl(g.owner_namespace_id, g.slug),
        created_at: g.created_at,
        build_status: g.build_status,
        build_error: g.build_error,
        build_notes: g.build_notes ?? [],
        build_total: g.build_total,
        last_ping_at: g.last_ping_at,
        sampling_enabled: g.sampling_enabled,
        sampling_interval_minutes: g.sampling_interval_minutes,
        sampling_all_functions: g.sampling_all_functions,
        // The customer's app already calls ark3 through another group, so onboarding needn't test the connection again.
        workspace_connected: Boolean(
          await this.db.one(`select 1 from groups where workspace_id = $1 and id <> $2 and deleted_at is null and last_ping_at is not null limit 1`, [
            s.workspaceId,
            id,
          ]),
        ),
      },
      sources,
      functions,
      health: await this.groupHealth(s, id),
    };
  }

  @Patch(':id')
  async update(@CurrentSession() s: Session, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const g = await this.ownedGroup(s, id);
    const input = parse(UpdateGroup, body);
    if (input.slug !== undefined && input.slug !== g.slug) {
      // Published URLs stay stable. Changing a slug needs an alias/migration
      // flow so existing callers don't break; that isn't built yet.
      throw new ApiError(422, 'slug_change_unsupported', 'URL slugs cannot be changed yet. Renaming the group only changes its display name.');
    }
    let policy = g.policy;
    if (input.policy !== undefined) {
      try {
        policy = parsePolicy(input.policy, parsePolicy(g.policy));
      } catch (error) {
        throw badRequest((error as Error).message, 'invalid_policy');
      }
    }
    await this.db.many(
      `update groups set display_name = $2, policy = $3, sampling_enabled = $4, sampling_interval_minutes = $5, sampling_all_functions = $6 where id = $1`,
      [
        id,
        input.displayName ?? g.display_name,
        policy,
        input.samplingEnabled ?? g.sampling_enabled,
        input.samplingIntervalMinutes ?? g.sampling_interval_minutes,
        input.samplingAllFunctions ?? g.sampling_all_functions,
      ],
    );
    await audit(this.db, s, 'group.updated', id, {
      displayName: input.displayName,
      policyChanged: input.policy !== undefined,
      sampling: input.samplingEnabled,
      samplingIntervalMinutes: input.samplingIntervalMinutes,
      samplingAllFunctions: input.samplingAllFunctions,
    });
    return this.get(s, id);
  }

  @Delete(':id')
  async remove(@CurrentSession() s: Session, @Param('id', ParseUUIDPipe) id: string) {
    await this.ownedGroup(s, id);
    await this.db.many(`update groups set deleted_at = now() where id = $1`, [id]);
    await audit(this.db, s, 'group.deleted', id);
    return { deleted: true };
  }

  @Post(':id/sources')
  async addSource(@CurrentSession() s: Session, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    await this.ownedGroup(s, id);
    const { endpointId } = parse(z.object({ endpointId: z.string().uuid() }), body);
    const e = await this.db.one(`select id from endpoints where id = $1 and workspace_id = $2 and removed_at is null`, [endpointId, s.workspaceId]);
    if (!e) throw badRequest('That API is not imported in this workspace');
    const row = await this.db.one(
      `insert into group_sources (group_id, endpoint_id) values ($1,$2)
       on conflict (group_id, endpoint_id) do update set enabled = true returning id`,
      [id, endpointId],
    );
    await audit(this.db, s, 'group.source_added', id, { endpointId });
    // Published functions are unchanged: a new source only becomes a
    // candidate after a new proposal is reviewed and published.
    return { source: row };
  }

  /** Removal takes effect for the very next dispatch (candidates are read per request). */
  @Delete(':id/sources/:sourceId')
  async removeSource(@CurrentSession() s: Session, @Param('id', ParseUUIDPipe) id: string, @Param('sourceId', ParseUUIDPipe) sourceId: string) {
    await this.ownedGroup(s, id);
    const row = await this.db.one(`update group_sources set enabled = false where id = $1 and group_id = $2 returning id`, [sourceId, id]);
    if (!row) throw notFound('Source not found in this group');
    await audit(this.db, s, 'group.source_removed', id, { sourceId });
    return { removed: true };
  }
}
