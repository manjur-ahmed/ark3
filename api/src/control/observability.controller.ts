import { Controller, Get, Query, UseGuards, Param, Inject } from '@nestjs/common';
import { z } from 'zod';
import { badRequest, notFound } from '../common/http-error';
import { loadConfig } from '../config';
import { STATE_STORE } from '../core/core.module';
import { Db } from '../db/db';
import { inputJsonSchema, loadCatalog, outputJsonSchema } from '../operations/registry';
import type { StateStore } from '../state/state-store';
import { CurrentSession, decodeCursor, encodeCursor, parse, SessionGuard } from './session';
import type { Session } from './session';

const Filters = z.object({
  range: z.enum(['24h', '7d', '30d']).default('24h'),
  groupId: z.string().uuid().optional(),
  functionId: z.string().uuid().optional(),
});

const RANGE_SQL = { '24h': `interval '24 hours'`, '7d': `interval '7 days'`, '30d': `interval '30 days'` };

@Controller('control')
@UseGuards(SessionGuard)
export class ObservabilityController {
  constructor(
    private readonly db: Db,
    @Inject(STATE_STORE) private readonly store: StateStore,
  ) {}

  /** Canonical contracts this build supports (for docs and the dashboard). */
  @Get('operations')
  async operations(@CurrentSession() s: Session) {
    return {
      operations: (await loadCatalog(this.db, s.workspaceId)).all().map((o) => ({
        slug: o.slug,
        version: o.version,
        title: o.title,
        functionSlug: o.functionSlug,
        input: inputJsonSchema(o),
        output: outputJsonSchema(o),
      })),
    };
  }

  @Get('requests')
  async requests(@CurrentSession() s: Session, @Query() query: Record<string, string>) {
    const q = parse(
      z.object({
        groupId: z.string().uuid().optional(),
        functionId: z.string().uuid().optional(),
        outcome: z.enum(['success', 'error']).optional(),
        cursor: z.string().optional(),
        limit: z.coerce.number().int().min(1).max(100).default(25),
      }),
      query,
    );
    const cursor = decodeCursor(q.cursor);
    const rows = await this.db.many(
      `select t.id, t.request_id, t.outcome, t.http_status, t.error_code, t.duration_ms, t.attempt_count, t.recovered, t.estimated_cost_micros, t.created_at,
              g.display_name as group_name, g.slug as group_slug, gf.slug as function_slug, p.supplier as served_by
         from request_traces t left join groups g on g.id = t.group_id left join group_functions gf on gf.id = t.function_id
         left join endpoints e on e.id = t.served_by_endpoint_id left join providers p on p.id = e.provider_id
        where t.workspace_id = $1 and ($2::uuid is null or t.group_id = $2) and ($3::uuid is null or t.function_id = $3)
          and ($4::timestamptz is null or (t.created_at, t.id) < ($4, $5::uuid)) and ($7::text is null or t.outcome = $7)
        order by t.created_at desc, t.id desc limit $6`,
      [
        s.workspaceId,
        q.groupId ?? null,
        q.functionId ?? null,
        cursor?.at ?? null,
        cursor?.id ?? '00000000-0000-0000-0000-000000000000',
        q.limit + 1,
        q.outcome ?? null,
      ],
    );
    const page = rows.slice(0, q.limit);
    return { requests: page, nextCursor: rows.length > q.limit ? encodeCursor(page[page.length - 1].created_at, page[page.length - 1].id) : null };
  }

  @Get('requests/:requestId')
  async request(@CurrentSession() s: Session, @Param('requestId') requestId: string) {
    const trace = await this.db.one(
      `select t.*, g.display_name as group_name, gf.slug as function_slug from request_traces t
         left join groups g on g.id = t.group_id left join group_functions gf on gf.id = t.function_id
        where t.request_id = $1 and t.workspace_id = $2`,
      [requestId, s.workspaceId],
    );
    if (!trace) throw notFound('Request not found');
    const attempts = await this.db.many(
      `select a.seq, a.outcome, a.classification, a.http_status, a.duration_ms, a.cost_micros, a.detail, e.name as endpoint_name, p.supplier, p.failure_domain
         from attempts a left join endpoints e on e.id = a.endpoint_id left join providers p on p.id = e.provider_id
        where a.trace_id = $1 order by a.seq`,
      [trace.id],
    );
    return { trace, attempts };
  }

  @Get('analytics')
  async analytics(@CurrentSession() s: Session, @Query() query: Record<string, string>) {
    const f = parse(Filters, query);
    const where = `t.workspace_id = $1 and t.created_at > now() - ${RANGE_SQL[f.range]} and ($2::uuid is null or t.group_id = $2) and ($3::uuid is null or t.function_id = $3)`;
    const params = [s.workspaceId, f.groupId ?? null, f.functionId ?? null];
    const summary = await this.db.one(
      `select count(*)::int as logical_requests,
              count(*) filter (where outcome = 'success')::int as valid_successes,
              count(*) filter (where recovered)::int as recovered,
              coalesce(sum(attempt_count), 0)::int as upstream_attempts,
              percentile_cont(0.95) within group (order by duration_ms) as p95_ms,
              sum(estimated_cost_micros)::bigint as estimated_cost_micros,
              count(*) filter (where estimated_cost_micros is null)::int as unknown_cost_requests
         from request_traces t where ${where}`,
      params,
    );
    const bucket = f.range === '24h' ? 'hour' : 'day';
    const series = await this.db.many(
      `select date_trunc('${bucket}', t.created_at) as bucket, count(*)::int as requests,
              count(*) filter (where outcome = 'success')::int as successes, count(*) filter (where recovered)::int as recovered,
              coalesce(sum(attempt_count), 0)::int as attempts, percentile_cont(0.95) within group (order by duration_ms) as p95_ms
         from request_traces t where ${where} group by 1 order by 1`,
      params,
    );
    const groups = await this.db.many(
      `select g.id, g.display_name, g.slug, count(t.id)::int as requests, count(*) filter (where t.outcome = 'success')::int as successes,
              count(*) filter (where t.recovered)::int as recovered, percentile_cont(0.95) within group (order by t.duration_ms) as p95_ms
         from request_traces t join groups g on g.id = t.group_id where ${where} group by g.id order by requests desc`,
      params,
    );
    const errors = await this.db.many(
      `select error_code, count(*)::int as n from request_traces t where ${where} and outcome = 'error' group by 1 order by 2 desc`,
      params,
    );
    const attemptClasses = await this.db.many(
      `select a.classification, count(*)::int as n from attempts a join request_traces t on t.id = a.trace_id where ${where} group by 1 order by 2 desc`,
      params,
    );
    return {
      range: f.range,
      bucket,
      summary: {
        ...summary,
        valid_success_rate: summary.logical_requests ? summary.valid_successes / summary.logical_requests : null,
        p95_ms: summary.p95_ms === null ? null : Math.round(summary.p95_ms),
      },
      series: series.map((r) => ({ ...r, p95_ms: r.p95_ms === null ? null : Math.round(r.p95_ms) })),
      groups: groups.map((g) => ({
        ...g,
        success_rate: g.requests ? g.successes / g.requests : null,
        p95_ms: g.p95_ms === null ? null : Math.round(g.p95_ms),
      })),
      errors,
      attemptClasses,
    };
  }

  @Get('usage')
  async usage(@CurrentSession() s: Session) {
    const month = new Date().toISOString().slice(0, 7);
    let used: number | null = null;
    try {
      used = Number((await this.store.get(`usage:${s.workspaceId}:${month}`)) ?? 0);
    } catch {
      used = null;
    }
    return { month, logicalRequests: used, included: loadConfig().freeMonthlyRequests, plan: 'free' };
  }

  @Get('audit')
  /**
   * The workspace's event log, newest first, a page at a time. ?cursor (from nextCursor) continues it,
   * ?type narrows it to one kind (group, function, key, connection, build), ?targets to given IDs.
   */
  async audit(@CurrentSession() s: Session, @Query() query: Record<string, string>) {
    const q = parse(
      z.object({
        targets: z.string().max(2000).optional(),
        type: z.enum(['group', 'function', 'key', 'connection', 'build']).optional(),
        limit: z.coerce.number().int().min(1).max(100).default(100),
        cursor: z.string().max(200).optional(),
      }),
      query,
    );
    const targets = q.targets
      ?.split(',')
      .map((t) => t.trim())
      .filter((t) => /^[0-9a-f-]{36}$/.test(t));
    // Builds are recorded as quickstart.* events.
    const prefix = q.type ? `${q.type === 'build' ? 'quickstart' : q.type}.%` : null;
    let after: [string, string] | null = null;
    if (q.cursor) {
      const [ts, id] = Buffer.from(q.cursor, 'base64url').toString().split('|');
      if (!ts || !/^[0-9a-f-]{36}$/.test(id ?? '') || Number.isNaN(Date.parse(ts))) throw badRequest('Invalid cursor');
      after = [ts, id];
    }
    const rows = await this.db.many(
      `select a.id, a.action, a.target, a.detail, a.created_at, u.email as actor,
              -- What the event was about, by name (whatever kind of thing the target is).
              coalesce(g.display_name, gf.slug, k.name, c.label) as target_name,
              coalesce(g.id, gf.group_id) as group_id
         from audit_events a left join users u on u.id = a.actor_id
         left join groups g on g.id::text = a.target
         left join group_functions gf on gf.id::text = a.target
         left join gateway_keys k on k.id::text = a.target
         left join connections c on c.id::text = a.target
        where a.workspace_id = $1 and ($2::text[] is null or a.target = any($2)) and ($3::text is null or a.action like $3)
          and ($4::timestamptz is null or (a.created_at, a.id) < ($4::timestamptz, $5::uuid))
        order by a.created_at desc, a.id desc limit $6`,
      [s.workspaceId, targets?.length ? targets : null, prefix, after?.[0] ?? null, after?.[1] ?? null, q.limit + 1],
    );
    const page = rows.slice(0, q.limit);
    const last = page.at(-1);
    return {
      events: page,
      nextCursor: rows.length > q.limit && last ? Buffer.from(`${new Date(last.created_at).toISOString()}|${last.id}`).toString('base64url') : null,
    };
  }
}
