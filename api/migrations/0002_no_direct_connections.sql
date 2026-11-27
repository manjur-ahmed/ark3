-- Direct connections to individual HTTPS APIs are not offered (product
-- decision 2026-11-27). Revoke any that exist, then disallow the value.
update connections
   set status = 'revoked', secret_ciphertext = null, revoked_at = coalesce(revoked_at, now())
 where marketplace = 'direct';

-- Revoked historical rows may keep the old value; nothing new can use it.
alter table connections drop constraint if exists connections_marketplace_check;
alter table connections
  add constraint connections_marketplace_check
  check (marketplace in ('mock', 'rapidapi', 'zyla', 'datalayer') or (marketplace = 'direct' and status = 'revoked'));
