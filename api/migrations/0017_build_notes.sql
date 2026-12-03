-- What the last build couldn't use, in words for the customer: links it skipped, endpoints it couldn't get an
-- example response for. Shown with the build's result, then replaced by the next build's notes.
alter table groups add column if not exists build_notes jsonb not null default '[]'::jsonb;
