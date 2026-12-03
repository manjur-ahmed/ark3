-- How many functions the background build planned, so onboarding can show
-- "N functions being built" before they are all saved.
alter table groups add column build_total int;
