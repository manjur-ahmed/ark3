-- API.market joins RapidAPI and Zyla as a marketplace customers can connect.
alter table connections drop constraint if exists connections_marketplace_check;
alter table connections
  add constraint connections_marketplace_check
  check (marketplace in ('mock', 'rapidapi', 'zyla', 'apilayer', 'apimarket') or (marketplace = 'direct' and status = 'revoked'));
