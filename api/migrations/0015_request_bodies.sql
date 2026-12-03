-- Logs: what the caller sent and what ark3 answered, so developers can see
-- the responses their app gets. Bodies over 16 KB are stored as a truncated
-- preview ({"truncated": true, "preview": "..."}).
alter table request_traces add column request_body jsonb, add column response_body jsonb;
