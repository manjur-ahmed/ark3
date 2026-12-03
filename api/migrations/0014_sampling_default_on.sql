-- Sampling is on by default. By default ark3 samples one function per API
-- (source) per interval, rotating through that API's functions; sampling
-- every function on every API is an opt-in because it costs more calls.
alter table groups alter column sampling_enabled set default true;
update groups set sampling_enabled = true;
alter table groups add column sampling_all_functions boolean not null default false;
