import { CanActivate, createParamDecorator, ExecutionContext, Injectable } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { ApiError } from '../common/http-error';
import { verifySession } from '../common/crypto';
import { loadConfig } from '../config';
import { Db } from '../db/db';

export const SESSION_COOKIE = 'ark3_session';

export interface Session {
  userId: string;
  workspaceId: string;
  publicId: string;
  role: string;
}

/**
 * Cookie session + CSRF defence: the cookie is httpOnly and SameSite=Strict,
 * and every state-changing request must also carry `X-Ark3-Csrf: 1`, a
 * custom header a cross-site form or image cannot send. Membership (and so
 * tenant ownership) is re-read on every request.
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly db: Db) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<FastifyRequest & { session?: Session }>();
    const token = (req as any).cookies?.[SESSION_COOKIE] as string | undefined;
    const payload = verifySession(token, loadConfig().sessionSecret);
    if (!payload) throw new ApiError(401, 'unauthenticated', 'Sign in required');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers['x-ark3-csrf'] !== '1') {
      throw new ApiError(403, 'csrf', 'Missing CSRF header');
    }
    const member = await this.db.one(
      `select u.id, u.public_id, m.role from users u join memberships m on m.user_id = u.id where u.id = $1 and m.workspace_id = $2`,
      [payload.uid, payload.wid],
    );
    if (!member) throw new ApiError(401, 'unauthenticated', 'Sign in required');
    req.session = { userId: member.id, workspaceId: payload.wid, publicId: member.public_id, role: member.role };
    return true;
  }
}

export const CurrentSession = createParamDecorator((_: unknown, ctx: ExecutionContext): Session => {
  return ctx.switchToHttp().getRequest<{ session: Session }>().session;
});

/** Parse a request body with zod, turning failures into a 400 with a readable message. */
export function parse<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  const result = schema.safeParse(body ?? {});
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new ApiError(400, 'invalid_request', `${issue.path.join('.') || 'body'}: ${issue.message}`);
  }
  return result.data;
}

export async function audit(db: Db, s: Session, action: string, target: string | null, detail: Record<string, unknown> = {}) {
  await db.many(`insert into audit_events (workspace_id, actor_id, action, target, detail) values ($1,$2,$3,$4,$5)`, [
    s.workspaceId,
    s.userId,
    action,
    target,
    detail,
  ]);
}

/** Opaque cursor over (created_at, id) for stable pagination. */
export function decodeCursor(cursor?: string): { at: string; id: string } | null {
  if (!cursor) return null;
  try {
    const [at, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
    if (!at || !/^[0-9a-f-]{36}$/.test(id)) return null;
    return { at, id };
  } catch {
    return null;
  }
}
export const encodeCursor = (at: Date | string, id: string) =>
  Buffer.from(`${at instanceof Date ? at.toISOString() : at}|${id}`).toString('base64url');
