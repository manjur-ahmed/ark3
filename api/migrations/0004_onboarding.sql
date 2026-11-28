-- Onboarding: each imported API keeps the example request the customer gave
-- (query/body values from the marketplace docs), and each group function
-- keeps an editable example payload used for testing and docs.
alter table endpoints add column if not exists sample_request jsonb;
alter table group_functions add column if not exists example_input jsonb;
