import { Body, Controller, Get, Headers, Inject, Param, Post, Res } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { loadConfig } from '../config';
import { newRequestId, sha256 } from '../common/crypto';
import { GatewayCore } from '../core/gateway-core';
import { STATE_STORE } from '../core/core.module';
import { Db } from '../db/db';
import type { StateStore } from '../state/state-store';

// Public data-plane endpoint:
//   POST https://api.ark3.io/{user_id}/{group_slug}/{function_slug}
// The user ID in the path is a namespace, never authentication. The bearer
// key must belong to that namespace's workspace (and be scoped to the group)
// before anything about the group or function is looked up or dispatched.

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

  @Post(':userId/:groupSlug/:functionSlug')
  async call(
    @Param('userId') userId: string,
    @Param('groupSlug') groupSlug: string,
    @Param('functionSlug') functionSlug: string,
    @Headers('authorization') authorization: string | undefined,
    @Body() body: unknown,
    @Res() reply: FastifyReply,
  ) {
    const requestId = newRequestId();
    const fail = (status: number, code: string, message: string, retryable = false) =>
      reply
        .status(status)
        .header('x-request-id', requestId)
        .send({ error: { code, message, request_id: requestId, retryable } });

    // 1. Authenticate the key.
    const match = /^Bearer (ark3_[A-Za-z0-9]{40})$/.exec(authorization ?? '');
    if (!match) return fail(401, 'invalid_gateway_key', 'Missing or malformed gateway key');
    const key = await this.db.one(`select id, workspace_id, scopes from gateway_keys where key_hash = $1 and revoked_at is null`, [sha256(match[1])]);
    if (!key) return fail(401, 'invalid_gateway_key', 'Invalid or revoked gateway key');

    // 2. The namespace must belong to the key's workspace.
    const owner = await this.db.one(
      `select u.public_id from users u join memberships m on m.user_id = u.id where u.public_id = $1 and m.workspace_id = $2`,
      [userId, key.workspace_id],
    );
    if (!owner) return fail(403, 'namespace_forbidden', 'This key is not authorized for that namespace');

    // 3. Resolve the group within the namespace, then check key scope.
    const group = await this.db.one(
      `select id from groups where owner_namespace_id = $1 and slug = $2 and workspace_id = $3 and deleted_at is null`,
      [userId, groupSlug, key.workspace_id],
    );
    if (!group) return fail(404, 'group_not_found', 'No such group');
    const scoped = key.scopes?.groups === 'all' || (Array.isArray(key.scopes?.groups) && key.scopes.groups.includes(group.id));
    if (!scoped) return fail(403, 'group_forbidden', 'This key is not authorized for that group');

    // 4. Resolve the published function within that group only.
    const fnRow = await this.db.one(`select id from group_functions where group_id = $1 and slug = $2 and status = 'published'`, [
      group.id,
      functionSlug,
    ]);
    if (!fnRow) return fail(404, 'function_not_found', 'No such published function in this group');
    const fn = await this.core.loadFunction(fnRow.id, key.workspace_id);
    if (!fn) return fail(404, 'function_not_found', 'No such published function in this group');

    // 5. Gateway rate limit and monthly quota. Fail closed if state is unavailable.
    const config = loadConfig();
    try {
      const minute = Math.floor(Date.now() / 60_000);
      const perMinute = await this.store.incrBy(`rl:${key.id}:${minute}`, 1, 61_000);
      if (perMinute > config.ratePerMinute) return fail(429, 'rate_limited', 'Gateway rate limit exceeded', true);
      const month = new Date().toISOString().slice(0, 7);
      const used = await this.store.incrBy(`usage:${key.workspace_id}:${month}`, 1, 40 * 24 * 3_600_000);
      if (used > config.freeMonthlyRequests) {
        await this.store.incrBy(`usage:${key.workspace_id}:${month}`, -1);
        return fail(429, 'quota_exceeded', 'Monthly logical request quota exceeded', false);
      }
    } catch {
      return fail(503, 'state_unavailable', 'Rate limiting is unavailable, so the request was refused', true);
    }

    void this.db.many(`update gateway_keys set last_used_at = now() where id = $1`, [key.id]).catch(() => undefined);
    const result = await this.core.execute(fn, body, requestId, key.id);
    return reply.status(result.status).header('x-request-id', requestId).send(result.body);
  }
}
