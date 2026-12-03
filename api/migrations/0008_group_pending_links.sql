-- Onboarding hands the pasted API links to a background job (crawl each API
-- page, retrying quietly, then build functions). The links are kept on the
-- group so the job can resume if the server restarts mid-way.
alter table groups add column pending_links text[];
