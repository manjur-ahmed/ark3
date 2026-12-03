import { Body, Controller, Get, Headers, Inject, Param, Post, Res } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { loadConfig } from '../config';
import { newRequestId, sha256 } from '../common/crypto';
import { GatewayCore } from '../core/gateway-core';
import { STATE_STORE } from '../core/core.module';
import { Db } from '../db/db';
import type { StateStore } from '../state/state-store';

// Public data-plane endpoints:
//   GET  https://api.ark3.io/{namespace}/{group_slug}                 connection check (auth only, no upstream call)
//   POST https://api.ark3.io/{namespace}/{group_slug}/{function_slug} call a function
// The namespace in the path is never authentication. The bearer key must
// belong to that namespace's workspace (and be scoped to the group) before
// anything about the group or function is looked up or dispatched.
//
// "X-Ark3-Test: true" lets the group's own keys call a function that is still
// a draft (onboarding's function test, before publishing). Responses to such
// calls carry "X-Ark3-Test: true".

interface Authorized {
  key: { id: string; workspace_id: string };
  group: { id: string; slug: string };
}

type AuthFailure = [status: number, code: string, message: string];

@Controller()
export class GatewayController {
  constructor(
    private readonly db: Db,
    private readonly core: GatewayCore,
    @Inject(STATE_STORE) private readonly store: StateStore,
  ) {}

  @Get('healthz')
  health() {
    return { ok: true };
  }

  /** Key -> namespace -> group -> scope, in that order, before anything else. */
  private async authorize(authorization: string | undefined, namespace: string, groupSlug: string): Promise<Authorized | AuthFailure> {
    const match = /^Bearer (ark3_[A-Za-z0-9]{40})$/.exec(authorization ?? '');
    if (!match) return [401, 'invalid_gateway_key', 'Missing or malformed gateway key'];
    const key = await this.db.one(`select id, workspace_id, scopes from gateway_keys where key_hash = $1 and revoked_at is null`, [sha256(match[1])]);
    if (!key) return [401, 'invalid_gateway_key', 'Invalid or revoked gateway key'];

    const owner = await this.db.one(
      `select u.public_id from users u join memberships m on m.user_id = u.id where u.public_id = $1 and m.workspace_id = $2`,
      [namespace, key.workspace_id],
    );
    if (!owner) return [403, 'namespace_forbidden', 'This key is not authorized for that namespace'];

    const group = await this.db.one(
      `select id, slug from groups where owner_namespace_id = $1 and slug = $2 and workspace_id = $3 and deleted_at is null`,
      [namespace, groupSlug, key.workspace_id],
    );
    if (!group) return [404, 'group_not_found', 'No such group'];
    const scoped = key.scopes?.groups === 'all' || (Array.isArray(key.scopes?.groups) && key.scopes.groups.includes(group.id));
    if (!scoped) return [403, 'group_forbidden', 'This key is not authorized for that group'];
    return { key, group };
  }

  /** Per-key rate limit (and optionally the monthly quota). Fails closed if state is unavailable. */
  private async limit(key: Authorized['key'], countQuota: boolean): Promise<AuthFailure | null> {
    const config = loadConfig();
    try {
      const minute = Math.floor(Date.now() / 60_000);
      const perMinute = await this.store.incrBy(`rl:${key.id}:${minute}`, 1, 61_000);
      if (perMinute > config.ratePerMinute) return [429, 'rate_limited', 'Gateway rate limit exceeded'];
      if (!countQuota) return null;
      const month = new Date().toISOString().slice(0, 7);
      const used = await this.store.incrBy(`usage:${key.workspace_id}:${month}`, 1, 40 * 24 * 3_600_000);
      if (used > config.freeMonthlyRequests) {
        await this.store.incrBy(`usage:${key.workspace_id}:${month}`, -1);
        return [429, 'quota_exceeded', 'Monthly logical request quota exceeded'];
      }
      return null;
    } catch {
      return [503, 'state_unavailable', 'Rate limiting is unavailable, so the request was refused'];
    }
  }

  /** Connection check: proves the app can reach ark3 and authenticate. Makes no upstream call. */
  @Get(':namespace/:groupSlug')
  async check(
    @Param('namespace') namespace: string,
    @Param('groupSlug') groupSlug: string,
    @Headers('authorization') authorization: string | undefined,
    @Res() reply: FastifyReply,
  ) {
    const requestId = newRequestId();
    const fail = ([status, code, message]: AuthFailure) =>
      reply
        .status(status)
        .header('x-request-id', requestId)
        .send({ error: { code, message, request_id: requestId, retryable: status === 429 || status === 503 } });
    const auth = await this.authorize(authorization, namespace, groupSlug);
    if (Array.isArray(auth)) return fail(auth);
    const limited = await this.limit(auth.key, false);
    if (limited) return fail(limited);
    await this.db.many(`update groups set last_ping_at = now() where id = $1`, [auth.group.id]);
    void this.db.many(`update gateway_keys set last_used_at = now() where id = $1`, [auth.key.id]).catch(() => undefined);
    const fns = await this.db.many(`select slug from group_functions where group_id = $1 and status = 'published' order by slug`, [auth.group.id]);
    return reply
      .header('x-request-id', requestId)
      .send({ ok: true, group: auth.group.slug, functions: fns.map((f) => f.slug), request_id: requestId });
  }

  @Post(':namespace/:groupSlug/:functionSlug')
  async call(
    @Param('namespace') namespace: string,
    @Param('groupSlug') groupSlug: string,
    @Param('functionSlug') functionSlug: string,
    @Headers('authorization') authorization: string | undefined,
    @Headers('x-ark3-test') testHeader: string | undefined,
    @Body() body: unknown,
    @Res() reply: FastifyReply,
  ) {
    const requestId = newRequestId();
    const test = testHeader === 'true';
    const fail = ([status, code, message]: AuthFailure) =>
      reply
        .status(status)
        .header('x-request-id', requestId)
        .send({ error: { code, message, request_id: requestId, retryable: status === 429 || status === 503 } });

    const auth = await this.authorize(authorization, namespace, groupSlug);
    if (Array.isArray(auth)) return fail(auth);

    // Resolve the function within that group only (drafts only for test calls).
    const fnRow = await this.db.one(
      `select id from group_functions where group_id = $1 and slug = $2 and (status = 'published' or ($3 and status = 'draft'))`,
      [auth.group.id, functionSlug, test],
    );
    if (!fnRow) {
      // The caller is already authorized for this group, so listing its function names is safe and saves guesswork.
      const available = await this.db.many(
        `select slug from group_functions where group_id = $1 and (status = 'published' or ($2 and status = 'draft')) order by slug`,
        [auth.group.id, test],
      );
      const names = available.map((f) => f.slug).join(', ');
      if (!test) {
        const drafts = await this.db.many(`select slug from group_functions where group_id = $1 and status = 'draft' order by slug`, [auth.group.id]);
        if (drafts.some((d) => d.slug === functionSlug))
          return fail([
            404,
            'function_not_published',
            `"${functionSlug}" is a draft. Publish it, or send the header "X-Ark3-Test: true" to call it while testing.`,
          ]);
        if (!names && drafts.length)
          return fail([
            404,
            'function_not_found',
            `No published function "${functionSlug}" in this group. Draft functions (callable with "X-Ark3-Test: true"): ${drafts.map((d) => d.slug).join(', ')}`,
          ]);
      }
      return fail([
        404,
        'function_not_found',
        `No ${test ? '' : 'published '}function "${functionSlug}" in this group. ${names ? `Available: ${names}` : 'It has no functions yet.'}`,
      ]);
    }
    const fn = await this.core.loadFunction(fnRow.id, auth.key.workspace_id, test);
    if (!fn) return fail([404, 'function_not_found', 'No such published function in this group']);

    const limited = await this.limit(auth.key, true);
    if (limited) return fail(limited);

    void this.db.many(`update gateway_keys set last_used_at = now() where id = $1`, [auth.key.id]).catch(() => undefined);
    const result = await this.core.execute(fn, body, requestId, auth.key.id, test);
    if (test) void reply.header('x-ark3-test', 'true');
    return reply.status(result.status).header('x-request-id', requestId).send(result.body);
  }
}
