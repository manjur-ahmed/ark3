-- Onboarding: functions are built in the background while the customer adds
-- the code snippet; the dashboard polls build status and the first call.
alter table groups add column if not exists build_status text check (build_status in ('building', 'ready', 'failed'));
alter table groups add column if not exists build_error text;
alter table groups add column if not exists build_started_at timestamptz;
alter table groups add column if not exists build_finished_at timestamptz;
-- Last authenticated call to the group's base endpoint (connection check).
alter table groups add column if not exists last_ping_at timestamptz;
