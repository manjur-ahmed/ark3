-- Workspace-defined canonical operations (spec: "custom canonical operations").
-- AI proposes them from the customer's own APIs; the customer reviews them.
-- Immutable per (slug, version) like the built-in ones.
create table custom_operations (
  id             uuid primary key default gen_random_uuid(),
  workspace_id   uuid not null references workspaces(id) on delete cascade,
  slug           text not null check (slug ~ '^[a-z0-9]+(_[a-z0-9]+)*\.[a-z0-9]+(_[a-z0-9]+)*$'),
  version        text not null default '1.0',
  title          text not null,
  function_slug  text not null check (function_slug ~ '^[a-z0-9]+(_[a-z0-9]+)*$'),
  input          jsonb not null,  -- [{name, description, example, required}]
  output         jsonb not null,  -- [{path, type, required, description, itemFields?}]
  provenance     jsonb not null default '{}',
  created_at     timestamptz not null default now(),
  unique (workspace_id, slug, version)
);

-- What we learned about each imported endpoint from its public listing.
alter table endpoints add column if not exists listing_url text;
alter table endpoints add column if not exists doc jsonb; -- {summary, description, params[], responseExample}
