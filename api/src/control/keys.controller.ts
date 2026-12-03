import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { newGatewayKey } from '../common/crypto';
import { badRequest, notFound } from '../common/http-error';
import { Db } from '../db/db';
import { audit, CurrentSession, parse, SessionGuard } from './session';
import type { Session } from './session';

// groups: [] creates an unbound key that can call nothing. Onboarding makes
// one on page load and binds it to the group when the group is created
// (POST /control/groups with keyId), so the key never has wider access.
const CreateKey = z.object({
  name: z.string().trim().min(1).max(60),
  groups: z.union([z.literal('all'), z.array(z.string().uuid()).max(100)]).default('all'),
});

@Controller('control/keys')
@UseGuards(SessionGuard)
export class KeysController {
  constructor(private readonly db: Db) {}

  @Get()
  async list(@CurrentSession() s: Session) {
    const keys = await this.db.many(
      `select id, name, prefix, scopes, created_at, last_used_at, revoked_at from gateway_keys where workspace_id = $1 order by created_at desc`,
      [s.workspaceId],
    );
    return { keys };
  }

  @Post()
  async create(@CurrentSession() s: Session, @Body() body: unknown) {
    const { name, groups } = parse(CreateKey, body);
    if (groups !== 'all') {
      const owned = await this.db.one(`select count(*)::int as n from groups where id = any($1) and workspace_id = $2 and deleted_at is null`, [
        groups,
        s.workspaceId,
      ]);
      if (owned.n !== new Set(groups).size) throw badRequest('One or more groups do not exist in this workspace');
    }
    const key = newGatewayKey();
    const row = await this.db.one(
      `insert into gateway_keys (workspace_id, name, prefix, key_hash, scopes) values ($1,$2,$3,$4,$5) returning id, name, prefix, scopes, created_at`,
      [s.workspaceId, name, key.prefix, key.hash, { groups }],
    );
    await audit(this.db, s, 'key.created', row.id, { scopes: row.scopes });
    return { key: row, secret: key.key };
  }

  @Post(':id/revoke')
  @HttpCode(200)
  async revoke(@CurrentSession() s: Session, @Param('id', ParseUUIDPipe) id: string) {
    const row = await this.db.one(
      `update gateway_keys set revoked_at = coalesce(revoked_at, now()) where id = $1 and workspace_id = $2 returning id`,
      [id, s.workspaceId],
    );
    if (!row) throw notFound('Key not found');
    await audit(this.db, s, 'key.revoked', id);
    return { revoked: true };
  }
}
