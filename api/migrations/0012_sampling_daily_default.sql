-- Sampling runs once a day at most often: once a day (default), every 2 or
-- 3 days, or once a week. Existing groups on a shorter interval move to daily.
alter table groups alter column sampling_interval_minutes set default 1440;
update groups set sampling_interval_minutes = 1440 where sampling_interval_minutes not in (1440, 2880, 4320, 10080);
alter table groups drop constraint if exists groups_sampling_interval_minutes_check;
alter table groups add constraint groups_sampling_interval_minutes_check check (sampling_interval_minutes in (1440, 2880, 4320, 10080));
