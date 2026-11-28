# TODO

## Open decisions (from the spec)
- [x] "Datalayer" is APILayer (confirmed by the owner 2026-11-28)
- [ ] APILayer: access, terms for gateway use, auth pattern (see https://docs.apilayer.com/)
- [ ] RapidAPI: permitted commercial gateway use, credential delegation, automated probes, caching, redistribution
- [ ] Zyla: access, terms and auth pattern
- [ ] Actual providers and entitlements for pilot customers
- [ ] Hosting region for the gateway (EU/UK options)
- [ ] Final pricing and quality weights
- [ ] Trademark check on "ark3"

## Before the API can go live
- [ ] KMS envelope encryption for customer credentials (`ARK3_SECRETS_MODE=kms`; currently a stub that refuses to boot)
- [ ] Managed Postgres (Neon, as mcplibrary) and Redis (e.g. Upstash or ElastiCache), with backups and a tested restore
- [ ] Deploy the gateway and the control API (e.g. Lambda behind API Gateway at api.ark3.io / app API), secrets in Secrets Manager
- [ ] Build the web with `VITE_API_URL` and without `VITE_DASHBOARD=off` once the API is live
- [ ] Cookie domain and CORS for the production web/API origins
- [ ] Load test: gateway overhead p95 < 100 ms (target)
- [ ] Rate-limit sign-up; email verification; MFA via an auth provider

## Product gaps in the slice
- [ ] AI-assisted mapping (spec section 10): structured drafts -> same validation/fixture gate -> human review
- [ ] Slug change with alias/migration (currently refused)
- [ ] OpenAPI/Postman/cURL import (manual form only today)
- [ ] Opt-in synthetic probes (BullMQ worker) with daily cost caps
- [ ] Alerts on loss of redundancy and on credential invalidation (currently audit events only)
- [ ] Raw-payload retention controls; metadata retention job (proposed 30 days); data export/deletion
- [ ] Teams: invites, roles beyond owner
- [ ] Stripe billing for gateway plans (later; never upstream billing)
- [ ] Prerender public pages for SEO (the site is a client-rendered SPA)

## Site
- [ ] Mailbox for hello@ark3.io (e.g. add ark3.io as a secondary domain on Google Workspace like mcplibrary.co, then replace the null MX/SPF in infra/dns.tf)
