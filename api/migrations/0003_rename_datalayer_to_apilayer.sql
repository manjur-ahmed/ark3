-- "Datalayer" was the working name for APILayer (confirmed 2026-11-28).
alter table connections drop constraint if exists connections_marketplace_check;
update connections set marketplace = 'apilayer' where marketplace = 'datalayer';
alter table connections
  add constraint connections_marketplace_check
  check (marketplace in ('mock', 'rapidapi', 'zyla', 'apilayer') or (marketplace = 'direct' and status = 'revoked'));
