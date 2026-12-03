-- APILayer is no longer planned (product decision 2026-12-02): it was only ever shown as "not yet
-- available", so no connection can have used it. Drop it from the allowed marketplaces.
delete from connections where marketplace = 'apilayer';
alter table connections drop constraint if exists connections_marketplace_check;
alter table connections
  add constraint connections_marketplace_check
  check (marketplace in ('mock', 'rapidapi', 'zyla', 'apimarket') or (marketplace = 'direct' and status = 'revoked'));
