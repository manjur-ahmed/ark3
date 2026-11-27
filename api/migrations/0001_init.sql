-- ark3 initial schema. Every tenant-owned row carries workspace_id, and every
-- query in the API filters on it. Money is stored as integer micro-units of a
-- named currency (never floating point); NULL cost means "unknown".

create extension if not exists pgcrypto;

create table workspaces (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  created_at  timestamptz not null default now()
);

create table users (
  id            uuid primary key default gen_random_uuid(),
  -- Immutable public namespace identifier used in gateway URLs. Not a secret
  -- and never used for authentication on its own.
  public_id     text not null unique check (public_id ~ '^usr_[a-z0-9]{10,32}$'),
  email         text not null unique,
  password_hash text not null,
  created_at    timestamptz not null default now()
);

create table memberships (
  workspace_id uuid not null references workspaces(id) on delete cascade,
  user_id      uuid not null references users(id) on delete cascade,
  role         text not null check (role in ('owner', 'admin', 'member')),
  created_at   timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create table gateway_keys (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references workspaces(id) on delete cascade,
  name          text not null,
  prefix        text not null,              -- first characters, shown in the UI
  key_hash      text not null unique,        -- sha256 of the full key
  -- {"groups": "all"} or {"groups": ["<group uuid>", ...]}
  scopes        jsonb not null default '{"groups":"all"}',
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz,
  revoked_at    timestamptz
);
create index gateway_keys_workspace on gateway_keys (workspace_id);

-- A customer's own marketplace or direct-provider account. The platform owns
-- no upstream accounts; every row here belongs to one workspace.
create table connections (
  id                uuid primary key default gen_random_uuid(),
  workspace_id      uuid not null references workspaces(id) on delete cascade,
  marketplace       text not null check (marketplace in ('mock', 'rapidapi', 'direct', 'zyla', 'datalayer')),
  label             text not null,
  secret_ciphertext text,                    -- envelope-encrypted credential
  secret_hint       text,                    -- last 4 characters, for display
  auth_config       jsonb not null default '{}', -- non-secret auth shape (header name etc.)
  status            text not null default 'unverified'
                    check (status in ('unverified', 'active', 'invalid', 'revoked')),
  verified_at       timestamptz,
  created_at        timestamptz not null default now(),
  revoked_at        timestamptz
);
create index connections_workspace on connections (workspace_id);

-- The actual supplier behind an endpoint. The same supplier resold on two
-- marketplaces shares one failure domain, so it is not real redundancy.
create table providers (
  id             uuid primary key default gen_random_uuid(),
  workspace_id   uuid not null references workspaces(id) on delete cascade,
  supplier       text not null,
  failure_domain text not null,
  created_at     timestamptz not null default now(),
  unique (workspace_id, supplier)
);

-- An imported API endpoint the customer is already subscribed to.
create table endpoints (
  id             uuid primary key default gen_random_uuid(),
  workspace_id   uuid not null references workspaces(id) on delete cascade,
  connection_id  uuid not null references connections(id) on delete cascade,
  provider_id    uuid not null references providers(id),
  name           text not null,
  method         text not null check (method in ('GET', 'POST')),
  base_url       text not null,              -- scheme + allowlisted host
  path           text not null,              -- may contain {param} placeholders
  static_headers jsonb not null default '{}', -- non-secret headers (e.g. X-RapidAPI-Host)
  spec_hash      text,
  template_key   text,                       -- internal mapping template, if one matched
  -- Customer-supplied mapping for a manual import: {operation, mapping,
  -- fixture: {input, response}}. Validated like any template before use.
  draft_mapping  jsonb,
  capabilities   jsonb not null default '{}',
  -- Entitlement facts the customer told us about this subscription.
  cost_micros    bigint check (cost_micros is null or cost_micros >= 0),
  currency       text not null default 'USD',
  quota_note     text,
  enabled        boolean not null default true,
  created_at     timestamptz not null default now(),
  removed_at     timestamptz
);
create index endpoints_workspace on endpoints (workspace_id);
create index endpoints_connection on endpoints (connection_id);

create table groups (
  id                 uuid primary key default gen_random_uuid(),
  workspace_id       uuid not null references workspaces(id) on delete cascade,
  owner_namespace_id text not null references users(public_id),
  display_name       text not null,
  slug               text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 64),
  policy             jsonb not null,
  created_at         timestamptz not null default now(),
  deleted_at         timestamptz
);
-- Slugs are unique per namespace among live groups.
create unique index groups_namespace_slug on groups (owner_namespace_id, slug) where deleted_at is null;
create index groups_workspace on groups (workspace_id);

create table group_sources (
  id          uuid primary key default gen_random_uuid(),
  group_id    uuid not null references groups(id) on delete cascade,
  endpoint_id uuid not null references endpoints(id) on delete cascade,
  enabled     boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (group_id, endpoint_id)
);

-- Immutable, versioned declarative adapter config. Never updated in place:
-- a change is a new row with a higher version.
create table adapter_versions (
  id                uuid primary key default gen_random_uuid(),
  workspace_id      uuid not null references workspaces(id) on delete cascade,
  endpoint_id       uuid not null references endpoints(id) on delete cascade,
  operation         text not null,   -- e.g. instagram.get_post
  operation_version text not null,   -- e.g. 1.0
  version           int  not null,
  mapping           jsonb not null,
  status            text not null check (status in ('draft', 'approved', 'retired')),
  test_results      jsonb not null default '[]',
  provenance        jsonb not null default '{}',
  approved_by       uuid references users(id),
  approved_at       timestamptz,
  created_at        timestamptz not null default now(),
  unique (endpoint_id, operation, version)
);

create table group_functions (
  id                uuid primary key default gen_random_uuid(),
  group_id          uuid not null references groups(id) on delete cascade,
  slug              text not null check (slug ~ '^[a-z0-9]+(_[a-z0-9]+)*$'),
  operation         text not null,
  operation_version text not null,
  policy_override   jsonb,
  status            text not null check (status in ('draft', 'published', 'unpublished')),
  config_version    int not null default 1,
  published_at      timestamptz,
  created_at        timestamptz not null default now(),
  unique (group_id, slug)
);

create table function_candidates (
  id                 uuid primary key default gen_random_uuid(),
  function_id        uuid not null references group_functions(id) on delete cascade,
  group_source_id    uuid not null references group_sources(id) on delete cascade,
  adapter_version_id uuid not null references adapter_versions(id),
  priority           int not null default 100,
  enabled            boolean not null default true,
  created_at         timestamptz not null default now(),
  unique (function_id, group_source_id)
);

-- Published config history, for rollback. Append-only.
create table function_config_history (
  id             uuid primary key default gen_random_uuid(),
  function_id    uuid not null references group_functions(id) on delete cascade,
  config_version int not null,
  snapshot       jsonb not null,  -- candidates + adapter ids at publish time
  created_by     uuid references users(id),
  created_at     timestamptz not null default now(),
  unique (function_id, config_version)
);

create table request_traces (
  id                    uuid primary key default gen_random_uuid(),
  workspace_id          uuid not null references workspaces(id) on delete cascade,
  group_id              uuid references groups(id) on delete set null,
  function_id           uuid references group_functions(id) on delete set null,
  gateway_key_id        uuid references gateway_keys(id) on delete set null,
  request_id            text not null unique,
  outcome               text not null check (outcome in ('success', 'error')),
  http_status           int not null,
  error_code            text,
  duration_ms           int not null,
  attempt_count         int not null,
  recovered             boolean not null default false, -- success after >=1 failed attempt
  served_by_endpoint_id uuid references endpoints(id) on delete set null,
  estimated_cost_micros bigint,
  created_at            timestamptz not null default now()
);
create index request_traces_workspace_time on request_traces (workspace_id, created_at desc);
create index request_traces_function_time on request_traces (function_id, created_at desc);

create table attempts (
  id                 uuid primary key default gen_random_uuid(),
  trace_id           uuid not null references request_traces(id) on delete cascade,
  seq                int not null,
  endpoint_id        uuid references endpoints(id) on delete set null,
  adapter_version_id uuid references adapter_versions(id) on delete set null,
  outcome            text not null,  -- valid | failed
  classification     text not null,  -- ok, timeout, upstream_5xx, rate_limited, ...
  http_status        int,
  duration_ms        int not null,
  cost_micros        bigint,
  detail             text,           -- sanitised, never contains credentials
  created_at         timestamptz not null default now()
);
create index attempts_trace on attempts (trace_id);

create table audit_events (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  actor_id     uuid references users(id) on delete set null,
  action       text not null,
  target       text,
  detail       jsonb not null default '{}',
  created_at   timestamptz not null default now()
);
create index audit_events_workspace_time on audit_events (workspace_id, created_at desc);
