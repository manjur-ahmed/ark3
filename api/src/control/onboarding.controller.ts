import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AdapterMapping, UpstreamRequest } from '../adapters/mapping';
import { templateByKey } from '../adapters/templates';
import { ApiError, badRequest, notFound } from '../common/http-error';
import { connectorFor } from '../connectors/connectors';
import { GatewayCore } from '../core/gateway-core';
import { Db } from '../db/db';
import { getOperation, loadCatalog, OperationCatalog, OperationDefinition } from '../operations/registry';
import { MIN_CONFIDENCE, openAiConfig, PROMPT_VERSION, proposeWithOpenAi, SampleRequest, sampleHash } from './ai-mapper';
import { testMapping } from './proposer';
import { audit, CurrentSession, parse, SessionGuard } from './session';
import type { Session } from './session';

const Normalise = z.object({
  /** Explicit consent for one upstream call using the customer's own key and quota. */
  consent: z.boolean().default(false),
  /** Alternative to the sample call: a response the customer pasted from the marketplace docs. */
  sampleResponse: z.unknown().optional(),
  /** Restrict mapping to one function (e.g. an AI-designed custom operation). */
  operation: z.string().max(120).optional(),
});

const PATH_TEMPLATE = /^\/[A-Za-z0-9._~\-/{}%]*$/;

/** A path template may only replace whole segments of the original path with {placeholders}. */
function safePathTemplate(original: string, template: string): boolean {
  if (!PATH_TEMPLATE.test(template)) return false;
  const a = original.split('/');
  const b = template.split('/');
  if (a.length !== b.length) return false;
  return b.every((seg, i) => seg === a[i] || /^\{[A-Za-z0-9_]{1,64}\}$/.test(seg));
}

/** All catalog operations, or just the requested one. */
function targetOps(catalog: OperationCatalog, slug?: string): OperationDefinition[] {
  if (!slug) return catalog.all();
  const op = catalog.latest(slug);
  if (!op) throw badRequest('Unknown function');
  return [op];
}

@Controller('control')
@UseGuards(SessionGuard)
export class OnboardingController {
  constructor(
    private readonly db: Db,
    private readonly core: GatewayCore,
  ) {}

  /** Where a new workspace is in the onboarding flow. */
  @Get('onboarding')
  async status(@CurrentSession() s: Session) {
    const row = await this.db.one(
      `select (select count(*)::int from connections where workspace_id = $1 and status <> 'revoked') as connections,
              (select count(*)::int from groups where workspace_id = $1 and deleted_at is null) as groups,
              (select count(*)::int from group_functions gf join groups g on g.id = gf.group_id
                 where g.workspace_id = $1 and g.deleted_at is null and gf.status = 'published') as published_functions`,
      [s.workspaceId],
    );
    return { ...row, aiAvailable: Boolean(openAiConfig()), aiModel: openAiConfig()?.model ?? null };
  }

  @Post('groups/:groupId/sources/:sourceId/normalise')
  @HttpCode(200)
  async normalise(
    @CurrentSession() s: Session,
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('sourceId', ParseUUIDPipe) sourceId: string,
    @Body() body: unknown,
  ) {
    const input = parse(Normalise, body);
    const src = await this.db.one(
      `select e.id, e.name, e.method, e.base_url, e.path, e.static_headers, e.sample_request, e.template_key,
              c.id as connection_id, c.marketplace, c.status as connection_status
         from group_sources gs
         join groups g on g.id = gs.group_id and g.workspace_id = $3 and g.deleted_at is null
         join endpoints e on e.id = gs.endpoint_id and e.workspace_id = $3 and e.removed_at is null
         join connections c on c.id = e.connection_id and c.workspace_id = $3
        where gs.id = $1 and gs.group_id = $2 and gs.enabled`,
      [sourceId, groupId, s.workspaceId],
    );
    if (!src) throw notFound('Source not found in this group');

    // 1. A sample response: pasted, or one consented call with the customer's key.
    let sample: unknown = input.sampleResponse;
    let sampleSource: 'pasted' | 'live_call' = 'pasted';
    if (sample === undefined || sample === null || sample === '') {
      if (!input.consent) {
        throw new ApiError(422, 'consent_required', 'Allow one test request (it uses one call of your quota), or paste an example response instead.');
      }
      if (!connectorFor(src.marketplace)?.canDispatch()) {
        throw new ApiError(
          422,
          'live_calls_disabled',
          'Live calls are turned off in this environment. Paste an example response from the API’s docs instead.',
        );
      }
      const req = this.sampleRequest(src);
      const res = await this.core.sendWithConnection(src.connection_id, req, 8000);
      await audit(this.db, s, 'endpoint.sample_call', src.id, { status: res.status || null, consented: true });
      if (res.status < 200 || res.status >= 300 || res.json === undefined) {
        throw new ApiError(
          422,
          'sample_call_failed',
          res.failure === 'timeout'
            ? 'The test request timed out. Try again, or paste an example response.'
            : `The test request didn’t return usable JSON (HTTP ${res.status || 'no response'}). Check the example parameters, or paste an example response.`,
        );
      }
      sample = res.json;
      sampleSource = 'live_call';
    }

    // 2. Draft mapping: AI when configured, otherwise an internal template if one exists.
    const ai = openAiConfig();
    let op: OperationDefinition | null;
    let mapping: AdapterMapping;
    let sampleInput: Record<string, string>;
    let confidence = 1;
    let notes = '';
    let provenance: Record<string, unknown>;
    if (ai) {
      let proposal;
      try {
        proposal = await proposeWithOpenAi(
          ai,
          { method: src.method, path: src.path },
          src.sample_request,
          sample,
          fetch,
          targetOps(await loadCatalog(this.db, s.workspaceId), input.operation),
        );
      } catch (error) {
        throw new ApiError(502, 'ai_unavailable', (error as Error).message, true);
      }
      op = proposal.operation;
      mapping = proposal.mapping;
      sampleInput = proposal.sampleInput;
      confidence = proposal.confidence;
      notes = proposal.notes;
      if (proposal.pathTemplate && proposal.pathTemplate !== src.path) {
        if (!safePathTemplate(src.path, proposal.pathTemplate))
          throw new ApiError(422, 'mapping_invalid', 'The AI proposed an unsafe path; map this API manually.');
        await this.db.many(`update endpoints set path = $2 where id = $1`, [src.id, proposal.pathTemplate]);
      }
      provenance = { kind: 'ai', model: proposal.model, promptVersion: PROMPT_VERSION, sampleHash: sampleHash(sample), sampleSource };
    } else {
      const t = templateByKey(src.template_key);
      if (!t) {
        throw new ApiError(
          422,
          'ai_not_configured',
          'AI normalisation isn’t configured on this server (OPENAI_API_KEY is not set), and there is no built-in mapping for this API.',
        );
      }
      op = getOperation(t.operation, t.operationVersion) ?? null;
      mapping = t.mapping;
      sampleInput = t.fixture.input;
      notes = 'AI is not configured on this server, so a built-in mapping was used.';
      provenance = { kind: 'template', ref: t.key, sampleHash: sampleHash(sample), sampleSource };
    }

    if (!op) {
      return { operation: null, valid: false, tests: [], notes: notes || 'This API doesn’t match a supported function yet.', provenance };
    }

    // 3. Validate exactly like any other mapping, plus the confidence gate.
    const fixture = { input: sampleInput, response: sample };
    const tests = testMapping(op, {
      operation: op.slug,
      operationVersion: op.version,
      mapping,
      fixture,
      provenance: { kind: 'customer', ref: src.id },
    });
    if (provenance.kind === 'ai') {
      // Low-confidence AI mappings are blocked from publication (spec section 10).
      tests.push({
        name: 'AI confidence',
        passed: confidence >= MIN_CONFIDENCE,
        detail: confidence >= MIN_CONFIDENCE ? undefined : `${confidence.toFixed(2)} is below ${MIN_CONFIDENCE}`,
      });
    }
    const valid = tests.every((t) => t.passed);

    await this.db.many(`update endpoints set draft_mapping = $2 where id = $1`, [
      src.id,
      JSON.stringify({ operation: op.slug, operationVersion: op.version, mapping, fixture, provenance }),
    ]);
    await audit(this.db, s, 'endpoint.normalised', src.id, { operation: op.slug, valid, provenance: provenance.kind });
    return {
      operation: { slug: op.slug, version: op.version, title: op.title, functionSlug: op.functionSlug },
      valid,
      tests,
      mapping,
      sampleInput,
      confidence,
      notes,
      provenance,
    };
  }

  /** The example request from import (or the template), with the customer's key added later by the connector. */
  private sampleRequest(src: {
    method: 'GET' | 'POST';
    base_url: string;
    path: string;
    static_headers: Record<string, string>;
    sample_request: SampleRequest | null;
  }): UpstreamRequest {
    const sample = src.sample_request ?? {};
    let path = src.path;
    for (const [k, v] of Object.entries(sample.pathParams ?? {})) path = path.split(`{${k}}`).join(encodeURIComponent(v));
    if (/\{[^}]*\}/.test(path)) throw badRequest('This API needs an example value for its path. Re-import it with a full example URL.');
    const url = new URL(src.base_url);
    url.pathname = (url.pathname.replace(/\/$/, '') + path).replace(/\/{2,}/g, '/');
    url.search = new URLSearchParams(sample.query ?? {}).toString();
    const req: UpstreamRequest = { method: src.method, url: url.toString(), headers: { accept: 'application/json', ...(src.static_headers ?? {}) } };
    if (src.method === 'POST') {
      req.headers['content-type'] = 'application/json';
      req.body = JSON.stringify(sample.body ?? {});
    }
    return req;
  }
}
