import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { applyResponseMapping, validateMapping } from '../adapters/mapping';
import { checkOutput } from '../adapters/validate-output';
import { templateByKey } from '../adapters/templates';
import { openSecret, sealSecret, secretHint } from '../common/crypto';
import { ApiError, badRequest, notFound } from '../common/http-error';
import { loadConfig } from '../config';
import { connectorFor, MARKETPLACES } from '../connectors/connectors';
import { Db } from '../db/db';
import { assertPublicHost, checkUrlShape, UnsafeUrlError } from '../net/ssrf';
import { loadCatalog, validateInput } from '../operations/registry';
import { audit, CurrentSession, parse, SessionGuard } from './session';
import type { Session } from './session';

const CreateConnection = z.object({
  marketplace: z.enum(MARKETPLACES as [string, ...string[]]),
  label: z.string().trim().min(1).max(80),
  secret: z.string().min(1).max(4096),
  authConfig: z
    .object({
      header: z
        .string()
        .regex(/^[A-Za-z0-9-]{1,64}$/)
        .optional(),
      scheme: z
        .string()
        .regex(/^[A-Za-z]{1,20}$/)
        .optional(),
    })
    .default({}),
});

const HEADER_NAME = /^[A-Za-z0-9-]{1,64}$/;
const FORBIDDEN_STATIC_HEADERS =
  /^(authorization|cookie|host|x-rapidapi-key|x-api-key|x-mock-key|proxy-.*|content-length|transfer-encoding|connection)$/i;

const ManualImport = z.object({
  connectionId: z.string().uuid(),
  name: z.string().trim().min(1).max(120),
  supplier: z.string().trim().min(1).max(120),
  failureDomain: z.string().trim().min(1).max(120).optional(),
  method: z.enum(['GET', 'POST']),
  baseUrl: z.string().url().max(300),
  path: z
    .string()
    .max(300)
    .regex(/^\/[A-Za-z0-9._~\-/{}%]*$/, 'path may only contain URL path characters and {param} placeholders'),
  staticHeaders: z
    .record(
      z.string(),
      z
        .string()
        .max(200)
        .regex(/^[^\r\n]*$/),
    )
    .default({})
    .refine((h) => Object.keys(h).every((k) => HEADER_NAME.test(k) && !FORBIDDEN_STATIC_HEADERS.test(k)), 'header name not allowed'),
  costMicros: z.number().int().min(0).nullable().default(null),
  quotaNote: z.string().max(200).optional(),
  /** Example request from the marketplace docs: query values and/or a JSON body. Used for the consented sample call. */
  sampleRequest: z
    .object({
      query: z.record(z.string().regex(/^[A-Za-z0-9_.-]{1,64}$/), z.string().max(500)).default({}),
      body: z.record(z.string(), z.unknown()).optional(),
    })
    .optional(),
  /** Optional deterministic mapping for one canonical operation, validated against a fixture. */
  mapping: z
    .object({
      operation: z.string(),
      mapping: z.any(),
      fixture: z.object({ input: z.record(z.string(), z.string()), response: z.any() }),
    })
    .optional(),
});

/** Example request for a synthetic mock subscription, derived from its template's fixture. */
function sampleRequestFromTemplate(key: string) {
  const t = templateByKey(key);
  if (!t) return null;
  const sample: { query: Record<string, string>; body?: Record<string, string>; pathParams: Record<string, string> } = { query: {}, pathParams: {} };
  for (const p of t.mapping.request.params) {
    const v = t.fixture.input[p.from];
    if (p.in === 'query') sample.query[p.name] = v;
    else if (p.in === 'path') sample.pathParams[p.name] = v;
    else if (p.in === 'body') sample.body = { ...(sample.body ?? {}), [p.name]: v };
  }
  return sample;
}

@Controller('control')
@UseGuards(SessionGuard)
export class ConnectionsController {
  constructor(private readonly db: Db) {}

  /** The connection types this build supports, with honest availability notes. */
  @Get('platforms')
  platforms() {
    return { platforms: MARKETPLACES.map((m) => connectorFor(m)!.info()) };
  }

  @Get('connections')
  async list(@CurrentSession() s: Session) {
    const connections = await this.db.many(
      `select id, marketplace, label, secret_hint, status, verified_at, created_at, revoked_at
         from connections where workspace_id = $1 and status <> 'revoked' order by created_at`,
      [s.workspaceId],
    );
    const endpoints = await this.db.many(
      `select e.id, e.connection_id, e.name, e.method, e.base_url, e.path, e.cost_micros, e.currency, e.template_key is not null as has_template,
              e.draft_mapping is not null as has_mapping, e.enabled, e.created_at, p.supplier, p.failure_domain,
              (select count(*)::int from group_sources gs join groups g on g.id = gs.group_id and g.deleted_at is null
                where gs.endpoint_id = e.id and gs.enabled) as group_count
         from endpoints e join providers p on p.id = e.provider_id
        where e.workspace_id = $1 and e.removed_at is null order by e.created_at`,
      [s.workspaceId],
    );
    return {
      connections: connections.map((c) => ({
        ...c,
        secret: c.secret_hint ? `••••${c.secret_hint}` : '••••',
        platform: connectorFor(c.marketplace)?.info(),
        endpoints: endpoints.filter((e) => e.connection_id === c.id),
      })),
    };
  }

  @Post('connections')
  async create(@CurrentSession() s: Session, @Body() body: unknown) {
    const input = parse(CreateConnection, body);
    const connector = connectorFor(input.marketplace)!;
    const info = connector.info();
    if (!info.available) throw new ApiError(422, 'platform_unavailable', info.availabilityNote);
    const status = await connector.validateCredential(input.secret, input.authConfig);
    if (status === 'invalid') throw new ApiError(422, 'credential_invalid', 'The platform rejected this credential');
    const row = await this.db.one(
      `insert into connections (workspace_id, marketplace, label, secret_ciphertext, secret_hint, auth_config, status, verified_at)
       values ($1,$2,$3,$4,$5,$6,$7, case when $7 = 'active' then now() end) returning id, marketplace, label, status`,
      [
        s.workspaceId,
        input.marketplace,
        input.label,
        sealSecret(input.secret, loadConfig().devSecretsKey!),
        secretHint(input.secret),
        input.authConfig,
        status,
      ],
    );
    await audit(this.db, s, 'connection.created', row.id, { marketplace: input.marketplace });
    return { connection: row };
  }

  private async owned(s: Session, id: string) {
    const row = await this.db.one(`select * from connections where id = $1 and workspace_id = $2 and status <> 'revoked'`, [id, s.workspaceId]);
    if (!row) throw notFound('Connection not found');
    return row;
  }

  @Post('connections/:id/test')
  @HttpCode(200)
  async test(@CurrentSession() s: Session, @Param('id', ParseUUIDPipe) id: string) {
    const conn = await this.owned(s, id);
    const connector = connectorFor(conn.marketplace)!;
    const status = await connector.validateCredential(openSecret(conn.secret_ciphertext, loadConfig().devSecretsKey!), conn.auth_config);
    await this.db.many(`update connections set status = $2, verified_at = case when $2 = 'active' then now() else verified_at end where id = $1`, [
      id,
      status,
    ]);
    return { status };
  }

  /** Discovery of the customer's existing subscriptions, only where the platform genuinely supports it. */
  @Post('connections/:id/refresh')
  @HttpCode(200)
  async refresh(@CurrentSession() s: Session, @Param('id', ParseUUIDPipe) id: string) {
    const conn = await this.owned(s, id);
    const connector = connectorFor(conn.marketplace)!;
    if (!connector.listSubscriptions) {
      throw new ApiError(422, 'discovery_unsupported', connector.info().discoveryNote);
    }
    const subs = await connector.listSubscriptions(openSecret(conn.secret_ciphertext, loadConfig().devSecretsKey!));
    const origin = loadConfig().mockUpstreamUrl!;
    let imported = 0;
    for (const sub of subs) {
      if (!templateByKey(sub.template)) continue;
      const exists = await this.db.one(`select id from endpoints where connection_id = $1 and template_key = $2 and removed_at is null`, [
        id,
        sub.template,
      ]);
      if (exists) continue;
      const provider = await this.upsertProvider(s.workspaceId, sub.supplier, sub.failureDomain);
      await this.db.many(
        `insert into endpoints (workspace_id, connection_id, provider_id, name, method, base_url, path, template_key, cost_micros, sample_request)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [s.workspaceId, id, provider, sub.name, sub.method, origin, sub.path, sub.template, sub.costMicros, sampleRequestFromTemplate(sub.template)],
      );
      imported++;
    }
    await this.db.many(`update connections set status = 'active', verified_at = now() where id = $1`, [id]);
    await audit(this.db, s, 'connection.refreshed', id, { imported });
    return { imported, discovered: subs.length };
  }

  /** Revoking a connection disables its sources in every group immediately (dispatch checks status). */
  @Delete('connections/:id')
  async revoke(@CurrentSession() s: Session, @Param('id', ParseUUIDPipe) id: string) {
    await this.owned(s, id);
    await this.db.many(`update connections set status = 'revoked', secret_ciphertext = null, revoked_at = now() where id = $1`, [id]);
    await audit(this.db, s, 'connection.revoked', id);
    return { revoked: true };
  }

  private async upsertProvider(workspaceId: string, supplier: string, failureDomain: string): Promise<string> {
    const row = await this.db.one(
      `insert into providers (workspace_id, supplier, failure_domain) values ($1,$2,$3)
       on conflict (workspace_id, supplier) do update set supplier = excluded.supplier returning id`,
      [workspaceId, supplier, failureDomain],
    );
    return row.id;
  }

  /** Manual import of an endpoint the customer already subscribes to. */
  @Post('imports')
  async manualImport(@CurrentSession() s: Session, @Body() body: unknown) {
    const input = parse(ManualImport, body);
    const conn = await this.owned(s, input.connectionId);
    const config = loadConfig();
    let origin: string;
    try {
      origin = checkUrlShape(input.baseUrl, { mockOrigin: config.mockUpstreamUrl, allowMock: conn.marketplace === 'mock' });
      if (conn.marketplace !== 'mock') await assertPublicHost(new URL(origin).hostname);
      else if (origin !== config.mockUpstreamUrl) throw new UnsafeUrlError('Mock connections may only use the mock origin');
    } catch (error) {
      throw new ApiError(422, 'unsafe_url', error instanceof UnsafeUrlError ? error.message : 'URL rejected');
    }
    if (input.mapping) {
      const op = (await loadCatalog(this.db, s.workspaceId)).latest(input.mapping.operation);
      if (!op) throw badRequest('Unknown canonical operation');
      const problems = validateMapping(input.mapping.mapping, op);
      if (problems.length) throw new ApiError(422, 'mapping_invalid', problems.join('; '));
      const fixtureInput = validateInput(op, input.mapping.fixture.input);
      if (!fixtureInput.ok) throw new ApiError(422, 'fixture_invalid', fixtureInput.message);
      try {
        const verdict = checkOutput(op, fixtureInput.value, applyResponseMapping(input.mapping.mapping, op, input.mapping.fixture.response));
        if (!verdict.valid) throw new ApiError(422, 'fixture_mismatch', `Fixture does not satisfy the contract: ${verdict.detail}`);
      } catch (error) {
        if (error instanceof ApiError) throw error;
        throw new ApiError(422, 'fixture_mismatch', (error as Error).message);
      }
      input.mapping = { ...input.mapping, operation: op.slug };
    }
    const provider = await this.upsertProvider(s.workspaceId, input.supplier, input.failureDomain ?? input.supplier.toLowerCase());
    const row = await this.db.one(
      `insert into endpoints (workspace_id, connection_id, provider_id, name, method, base_url, path, static_headers, cost_micros, quota_note, draft_mapping, sample_request)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning id, name`,
      [
        s.workspaceId,
        conn.id,
        provider,
        input.name,
        input.method,
        origin,
        input.path,
        input.staticHeaders,
        input.costMicros,
        input.quotaNote ?? null,
        input.mapping
          ? { ...input.mapping, operationVersion: (await loadCatalog(this.db, s.workspaceId)).latest(input.mapping.operation)!.version }
          : null,
        input.sampleRequest ?? null,
      ],
    );
    await audit(this.db, s, 'endpoint.imported', row.id, { connectionId: conn.id });
    return { endpoint: row };
  }

  @Delete('endpoints/:id')
  async removeEndpoint(@CurrentSession() s: Session, @Param('id', ParseUUIDPipe) id: string) {
    const row = await this.db.one(`update endpoints set removed_at = now(), enabled = false where id = $1 and workspace_id = $2 returning id`, [
      id,
      s.workspaceId,
    ]);
    if (!row) throw notFound('Endpoint not found');
    await audit(this.db, s, 'endpoint.removed', id);
    return { removed: true };
  }
}
