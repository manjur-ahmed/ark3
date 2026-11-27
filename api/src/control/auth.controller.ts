import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { hashPassword, newGatewayKey, newPublicUserId, signSession, verifyPassword } from '../common/crypto';
import { ApiError } from '../common/http-error';
import { loadConfig } from '../config';
import { STATE_STORE } from '../core/core.module';
import { Db } from '../db/db';
import type { StateStore } from '../state/state-store';
import { CurrentSession, parse, SESSION_COOKIE, SessionGuard } from './session';
import type { Session } from './session';

const Credentials = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(10, 'must be at least 10 characters').max(200),
});

const SESSION_DAYS = 7;

@Controller('auth')
export class AuthController {
  constructor(
    private readonly db: Db,
    @Inject(STATE_STORE) private readonly store: StateStore,
  ) {}

  private setSession(reply: FastifyReply, uid: string, wid: string) {
    const config = loadConfig();
    const token = signSession({ uid, wid, exp: Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400 }, config.sessionSecret);
    reply.setCookie(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: 'strict',
      secure: config.production,
      path: '/',
      maxAge: SESSION_DAYS * 86400,
    });
  }

  private async throttle(req: FastifyRequest, email: string) {
    const n = await this.store.incrBy(`login:${req.ip}:${email}`, 1, 15 * 60_000);
    if (n > 10) throw new ApiError(429, 'rate_limited', 'Too many attempts; try again later', true);
  }

  @Post('signup')
  async signup(@Body() body: unknown, @Req() req: FastifyRequest, @Res({ passthrough: true }) reply: FastifyReply) {
    const { email, password } = parse(Credentials, body);
    await this.throttle(req, email);
    const passwordHash = await hashPassword(password);
    const key = newGatewayKey();
    const created = await this.db
      .tx(async (client) => {
        const ws = await client.query(`insert into workspaces (name) values ($1) returning id`, [`${email.split('@')[0]}'s workspace`]);
        const user = await client.query(`insert into users (public_id, email, password_hash) values ($1,$2,$3) returning id, public_id`, [
          newPublicUserId(),
          email,
          passwordHash,
        ]);
        await client.query(`insert into memberships (workspace_id, user_id, role) values ($1,$2,'owner')`, [ws.rows[0].id, user.rows[0].id]);
        await client.query(`insert into gateway_keys (workspace_id, name, prefix, key_hash) values ($1,'Default key',$2,$3)`, [
          ws.rows[0].id,
          key.prefix,
          key.hash,
        ]);
        await client.query(`insert into audit_events (workspace_id, actor_id, action) values ($1,$2,'user.signup')`, [
          ws.rows[0].id,
          user.rows[0].id,
        ]);
        return { workspaceId: ws.rows[0].id as string, userId: user.rows[0].id as string, publicId: user.rows[0].public_id as string };
      })
      .catch((error: { code?: string }) => {
        if (error.code === '23505') throw new ApiError(409, 'email_taken', 'An account with that email already exists');
        throw error;
      });
    this.setSession(reply, created.userId, created.workspaceId);
    // The gateway key is shown exactly once; only its hash is stored.
    return { user: { email, publicId: created.publicId }, gatewayKey: key.key };
  }

  @Post('login')
  @HttpCode(200)
  async login(@Body() body: unknown, @Req() req: FastifyRequest, @Res({ passthrough: true }) reply: FastifyReply) {
    const { email, password } = parse(Credentials.extend({ password: z.string().min(1).max(200) }), body);
    await this.throttle(req, email);
    const user = await this.db.one(
      `select u.id, u.public_id, u.password_hash, m.workspace_id from users u join memberships m on m.user_id = u.id where u.email = $1 limit 1`,
      [email],
    );
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      throw new ApiError(401, 'invalid_credentials', 'Email or password is incorrect');
    }
    this.setSession(reply, user.id, user.workspace_id);
    return { user: { email, publicId: user.public_id } };
  }

  @Post('logout')
  @HttpCode(204)
  logout(@Res({ passthrough: true }) reply: FastifyReply) {
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
  }

  @Get('me')
  @UseGuards(SessionGuard)
  async me(@CurrentSession() s: Session) {
    const row = await this.db.one(`select u.email, u.public_id, w.name as workspace from users u join workspaces w on w.id = $2 where u.id = $1`, [
      s.userId,
      s.workspaceId,
    ]);
    return {
      user: { email: row.email, publicId: row.public_id },
      workspace: { id: s.workspaceId, name: row.workspace, role: s.role },
      gatewayBaseUrl: `${loadConfig().gatewayPublicUrl}/${row.public_id}`,
    };
  }
}
