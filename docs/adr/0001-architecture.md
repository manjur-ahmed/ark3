# ADR 0001: Architecture for the first vertical slice

Date: 2026-11-27 · Status: accepted

## Context

The product spec (v0.3, "group-first") suggests a pnpm monorepo with Next.js, Fastify, Prisma, Redis and BullMQ. The owner already runs a live product (mcplibrary) on NestJS-Fastify + React/Vite + Postgres + Terraform on AWS, and knows that stack. The spec says to adapt to an existing stack rather than replace it.

## Decisions

1. **Mirror mcplibrary's stack.** NestJS on Fastify for the API, React + Vite + Tailwind for the web, Postgres, Terraform in the shared tonberry AWS account and state bucket (key `ark3/terraform.tfstate`). Redis is added for short-lived routing state.
2. **Two entry points, one codebase.** `main-control.ts` (dashboard/control API, :3000) and `main-gateway.ts` (data plane, :3001) share `src/core`. The control plane is never on the request path, and the gateway can be deployed and scaled separately. Separate processes also stop `/{user}/{group}/{fn}` colliding with `/control/*`.
3. **Plain SQL migrations with `pg`, no ORM.** About 15 tables, all tenant-scoped. Explicit SQL makes the `workspace_id` predicates visible in review, which is what the isolation guarantees rest on. `scripts/migrate.mjs` applies `migrations/*.sql` in order.
4. **Canonical operations live in code** (`src/operations/registry.ts`), versioned and immutable. Group functions reference `(operation, operation_version)`. A published contract is never edited; a breaking change is a new version.
5. **Declarative adapter DSL** (`src/adapters/mapping.ts`): JSON Pointer reads, an allowlist of strict transforms, request values always encoded. No eval, no generated code, no mapping-supplied regex or URLs. Adapter versions are immutable rows; publishing approves a version, and history snapshots allow rollback.
6. **Candidates are read from Postgres on every request.** Removing a source or revoking a connection takes effect on the next dispatch, with no cache invalidation to get wrong. Revisit with a versioned cache if the p95 overhead target needs it.
7. **The router is pure and dependency-injected** (`src/routing/router.ts`). It gets candidates, a policy, a state store and a `send` function, so every acceptance behaviour (fallback, deadlines, circuit breaker, 429 cooldown, budget reservation, corroborated 404) is unit-tested without a network or a database.
8. **Credentials:** AES-256-GCM under a development-only key (`ARK3_SECRETS_MODE=dev-local`). The API refuses to boot with that mode in production; `kms` mode is a stub that also refuses to boot. So **the API cannot be deployed to production until KMS envelope encryption is implemented**, as the spec requires.
9. **Mock upstreams** (`api/mock/server.mjs`) are a dependency-free Node server with five synthetic providers, switchable failure modes and call counters. The mock marketplace is the only connector with discovery, and it can only be enabled by an operator env var that is refused in production.
10. **AI mapping is not in this slice.** Proposals come from internal templates (mock upstreams only) and from customer-supplied mappings at manual import. Both go through the same static validation and fixture tests an AI-drafted mapping will. `src/control/proposer.ts` is where the AI mapper plugs in, as a source of drafts only.
11. **Sessions** are HMAC-signed httpOnly SameSite=Strict cookies plus a required `X-Ark3-Csrf` header on writes. No credential is kept in browser storage.

## Consequences

- Single-region, single-process gateway for now; multi-region is future work.
- Metrics are tenant-local EWMAs in Redis; latency uses the EWMA as a p95 proxy for ranking. Analytics computes true p95 from traces.
- Circuit-breaker transitions are not fully atomic: the half-open probe is (SET NX), while open/close writes can race harmlessly.
- Redis being down makes the gateway fail closed (503) for rate limits and quotas.
