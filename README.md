# ark3

Bring-your-own-key routing and failover for interchangeable data APIs. Customers connect marketplace accounts they already own (RapidAPI today), group equivalent endpoints, and call one stable URL:

```
POST https://api.ark3.io/{user_id}/{group_slug}/{function_name}
```

The gateway picks a healthy, eligible source **from that group only**, validates the response against a canonical contract, and falls back within a bounded attempt and time budget. ark3 owns no upstream accounts and never sells API access.

- Architecture decisions: [docs/adr/0001-architecture.md](docs/adr/0001-architecture.md)
- Gateway contract: [docs/openapi.yaml](docs/openapi.yaml)
- Open work: [TODO.md](TODO.md)

## Layout

```
api/            NestJS (Fastify) control API + gateway, SQL migrations, mock upstreams, tests
  src/core        candidate loading, execution, trace persistence, health
  src/routing     router, policy, circuit breaker, metrics (pure, unit-tested)
  src/adapters    mapping DSL, output validation, internal templates (mock only)
  src/connectors  mock / RapidAPI; Zyla and APILayer shown as unavailable; no direct HTTPS connections (by design)
  src/control     dashboard API (auth, keys, connections, groups, functions, analytics)
  src/gateway     public data-plane endpoint
  mock/           synthetic upstreams (no real providers)
web/            React + Vite + Tailwind: public site and dashboard
infra/          Terraform: Route53 zone, ACM, S3 + CloudFront for the website, GitHub OIDC deploy role
```

## Run it locally (mock mode)

Needs Node 22 and Docker.

```bash
docker compose up -d                  # Postgres :5434, Redis :6380
cd api
cp .env.example .env                  # then fill ARK3_SESSION_SECRET and ARK3_DEV_SECRETS_KEY (commands are in the file)
npm install
npm run migrate
npm run build
npm run mock                          # terminal 1: synthetic upstreams on :4010
npm run start:control                 # terminal 2: control API on :3000
npm run start:gateway                 # terminal 3: gateway on :3001
cd ../web && npm install && npm run dev   # terminal 4: http://localhost:5173
```

Then create a workspace. Sign-up drops you into the onboarding wizard (`/onboarding`): **Connect platform** (RapidAPI key) → **API group** (name, generated endpoint and scoped key) → **API links** (one RapidAPI listing link per line; ark3 reads each public listing's endpoints, params and documented examples) → **Functions** (AI designs up to 5 functions your APIs have in common and maps each API against its documented examples; needs `OPENAI_API_KEY`) → **Code snippet** (cURL / JavaScript / Python) → **Test & publish** (live calls need `ARK3_LIVE_UPSTREAMS=true` and use your real quota) → dashboard.

The mock marketplace path below is still available from the dashboard's Connected platforms page:

1. **Connect platforms**: connect the **Mock marketplace** with any key (the literal key `invalid` is rejected); its synthetic APIs are imported automatically. RapidAPI keys can be connected too, but live calls are off unless `ARK3_LIVE_UPSTREAMS=true`.
2. **Your account**, then **Create group**: name it and tick the APIs it should contain, or add one from an example URL in the marketplace's docs.
3. **Normalise**: tick consent for one test request per API (or paste a sample response). With `OPENAI_API_KEY` set, an OpenAI model drafts each mapping; without it, only APIs with a built-in mapping work. Every draft goes through the same DSL validation and fixture tests, and low-confidence AI drafts are blocked. Edit the example payloads.
4. **API key**: a key scoped to just this group, shown once.
5. **Test & publish**: run each function against its drafts, then publish. Break a provider to watch fallback:

```bash
curl -X POST localhost:4010/__control -H 'content-type: application/json' -d '{"provider":"a","mode":"invalid_200"}'
# modes: ok invalid_200 wrong_identity empty_200 timeout error_500 rate_limit_429 auth_401 not_found_404 drift
```

### Mock vs live

| | Mock mode | Live mode |
|---|---|---|
| Env | `ARK3_MOCK_UPSTREAM_URL=http://localhost:4010` | `ARK3_LIVE_UPSTREAMS=true` |
| Upstreams | synthetic, `api/mock/server.mjs` | the customer's own RapidAPI credentials |
| Production | refused at boot | allowed only with KMS secrets (not built yet) |

Live mode is off by default. With it off, RapidAPI endpoints can be imported but are never called (shown as "live calls off", excluded from routing).

## Tests

```bash
cd api
npm test          # unit: router fallback/deadline/circuit/429/budget/404 corroboration, mapping DSL, SSRF, crypto
npm run e2e       # acceptance run against the running local stack (67 checks: onboarding, isolation, auth, revocation, rollback, secrets)
npm run typecheck && npm run lint
cd ../web && npm run typecheck && npm run build
```

## Deploy (website only, for now)

The public site is live as a holding page with the dashboard switched off (`VITE_DASHBOARD=off`). The API is **not** deployed: it refuses to run in production until KMS envelope encryption exists (see TODO.md).

First-time infra (two-step, because ACM validation waits for DNS):

```bash
cd infra
eval "$(aws configure export-credentials --format env)"   # the aws "login" broker isn't understood by Terraform
terraform init
terraform apply -target=aws_route53_zone.main
terraform output name_servers        # set these as custom nameservers for ark3.io at GoDaddy
terraform apply                      # waits for ACM validation once DNS has moved
```

Web deploys run from `.github/workflows/deploy-web.yml` on pushes to `main`, once these repo variables are set from the Terraform outputs: `ARK3_GITHUB_DEPLOY_ROLE_ARN`, `ARK3_AWS_REGION`, `ARK3_S3_BUCKET`, `ARK3_CLOUDFRONT_DISTRIBUTION_ID`.
