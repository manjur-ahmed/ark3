-- Sample testing: when switched on for a group, ark3 periodically calls each
-- API behind each published function with the function's example input, to
-- check backups still work before they're needed. Off by default because
-- every sample is a real call on the customer's own plan.
alter table groups
  add column sampling_enabled boolean not null default false,
  add column sampling_interval_minutes int not null default 360
    check (sampling_interval_minutes between 15 and 10080);

-- Latest sample result per (function, API).
alter table function_candidates
  add column last_sampled_at timestamptz,
  add column last_sample_ok boolean,
  add column last_sample_detail text;
