import { Link } from 'react-router-dom'
import { Code, InlineCode } from '../components/ui'
import { CONTACT_EMAIL } from '../lib/site'
import { Prose } from './SiteLayout'

const PLANS = [
  { name: 'Developer', price: '$0', requests: '1,000', note: 'For building and testing' },
  { name: 'Starter', price: '$19', requests: '25,000', note: 'Small production apps' },
  { name: 'Pro', price: '$79', requests: '250,000', note: 'Growing products' },
  { name: 'Team', price: '$249', requests: '1,000,000', note: 'Multiple apps and teammates' },
]

export function Pricing() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      <h1 className="text-3xl font-semibold tracking-tight">Pricing</h1>
      <p className="mt-3 max-w-2xl text-ink-2">
        ark3 charges for orchestration: logical requests to your group functions. Upstream charges stay with your own provider subscriptions and are
        billed by them, not us. The beta is free; the plans below are our current plan, not final prices.
      </p>
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {PLANS.map((p) => (
          <div key={p.name} className="rounded-lg border border-line bg-surface p-5">
            <p className="font-semibold">{p.name}</p>
            <p className="mt-3 text-3xl font-semibold">
              {p.price}
              <span className="text-sm font-normal text-ink-3">/month</span>
            </p>
            <p className="mt-2 text-sm text-ink-2">{p.requests} logical requests</p>
            <p className="mt-1 text-xs text-ink-3">{p.note}</p>
          </div>
        ))}
      </div>
      <div className="mt-10 grid gap-6 text-sm text-ink-2 md:grid-cols-2">
        <div>
          <h2 className="font-semibold text-ink">What counts as a request</h2>
          <p className="mt-2">
            One call to a group function is one logical request, however many upstream attempts it takes. Every attempt can still cost you money with
            the upstream provider, so the dashboard shows attempts and estimated upstream cost separately.
          </p>
        </div>
        <div>
          <h2 className="font-semibold text-ink">What we never charge for</h2>
          <p className="mt-2">
            Upstream API access. We don’t sell, resell or bundle subscriptions, and we don’t advertise savings we can’t evidence. Included quotas are
            enforced; opt-in overage comes later.
          </p>
        </div>
      </div>
    </div>
  )
}

export function Docs() {
  return (
    <Prose>
      <h1>Documentation</h1>
      <p>A short guide to calling ark3. The full OpenAPI 3.1 description is in the repository and will be published with the beta.</p>

      <h2>Concepts</h2>
      <ul>
        <li>
          <strong>Connected platform</strong>: your own account at a marketplace or provider (RapidAPI, a direct HTTP provider). The only way to add
          upstream access.
        </li>
        <li>
          <strong>Imported API</strong>: an endpoint you already subscribe to, imported through supported discovery or manually.
        </li>
        <li>
          <strong>Group</strong>: a named set of imported APIs with a stable URL slug, e.g. <InlineCode>instagram-apis</InlineCode>. An API can be in
          several groups.
        </li>
        <li>
          <strong>Function</strong>: a published canonical operation in a group, e.g. <InlineCode>get_post</InlineCode>, served only by the group’s
          sources that support it.
        </li>
      </ul>

      <h2>Calling a function</h2>
      <Code>{`POST https://api.ark3.io/{user_id}/{group_slug}/{function_name}
Authorization: Bearer <gateway_key>
Content-Type: application/json`}</Code>
      <p>
        The user ID is a public namespace, not a credential. Your gateway key must belong to that namespace and be scoped to the group, or the request
        is refused before anything is looked up or dispatched.
      </p>

      <h2>Canonical functions (v1.0)</h2>
      <h3>instagram.get_post</h3>
      <p>
        Input: exactly <InlineCode>{'{"shortcode": "..."}'}</InlineCode>. Output: <InlineCode>id</InlineCode>, <InlineCode>shortcode</InlineCode>{' '}
        (must match the input), <InlineCode>caption</InlineCode>, <InlineCode>like_count</InlineCode>, <InlineCode>comment_count</InlineCode>,{' '}
        <InlineCode>published_at</InlineCode> (UTC ISO 8601), <InlineCode>author.username</InlineCode> (required).
      </p>
      <h3>instagram.get_profile</h3>
      <p>
        Input: <InlineCode>{'{"username": "..."}'}</InlineCode>. Output: username (must match), display_name, bio, follower_count, following_count,
        post_count, public_profile_url, is_private.
      </p>
      <h3>tiktok.get_video</h3>
      <p>Input: {'{"video_id": "..."}'}. Output: id (must match), description, play_count, like_count, published_at, author.username.</p>
      <p>Optional fields a provider doesn’t supply are null. Counts are nonnegative integers; nothing is estimated or invented.</p>

      <h2>Errors</h2>
      <Code>{`{"error": {"code": "...", "message": "...", "request_id": "req_...", "retryable": true}}

400 invalid_input           your input doesn't match the contract (no upstream call made)
401 invalid_gateway_key     missing, malformed, unknown or revoked key
403 namespace_forbidden     key doesn't belong to that user ID
403 group_forbidden         key isn't scoped to that group
404 group_not_found         after authentication only
404 not_found               independent providers agree the item doesn't exist
429 rate_limited            gateway rate limit
429 quota_exceeded          monthly logical-request quota
502 upstream_failed         no provider returned a valid response
503 no_eligible_provider    nothing healthy and eligible to try
504 deadline_exceeded       the overall deadline expired`}</Code>

      <h2>Routing policy</h2>
      <p>
        Set on the group, optionally overridden per function. Modes: <InlineCode>balanced</InlineCode> (0.40 valid success + 0.25 quality + 0.20
        latency + 0.15 affordability), <InlineCode>reliability</InlineCode>, <InlineCode>speed</InlineCode>, <InlineCode>cost</InlineCode>, and{' '}
        <InlineCode>priority</InlineCode> (pinned order, with optional fallback). Defaults: 3 sequential attempts, 8 s overall deadline, 2.5 s per
        attempt. No automatic same-provider retries.
      </p>

      <h2>What is retried on another provider</h2>
      <ul>
        <li>Timeouts, network errors, 5xx, and malformed, empty or wrong-entity 200s</li>
        <li>429 from one provider (its Retry-After is respected; we never evade upstream limits)</li>
        <li>401/403: that connection is marked invalid and you’re alerted; another approved connection may serve</li>
        <li>Never: invalid input, global policy denials, or write operations</li>
      </ul>
      <p>
        Ready to try it? <Link to="/signin">Sign in</Link>.
      </p>
    </Prose>
  )
}

export function Security() {
  return (
    <Prose>
      <h1>Security</h1>
      <p>
        ark3 handles credentials for accounts you own, so we keep the design small and explicit. This page says what is in place for the private beta
        and what has to be in place before general availability.
      </p>
      <h2>Your credentials</h2>
      <ul>
        <li>Upstream keys are encrypted at rest per credential and are only ever shown masked.</li>
        <li>Before general availability, encryption moves to managed KMS envelope encryption. The service refuses to run in production without it.</li>
        <li>Keys are injected into the upstream request after mapping and are never logged, sent to an LLM, or returned in responses or traces.</li>
        <li>Revoking a connection disables its sources in every group immediately.</li>
      </ul>
      <h2>Gateway keys</h2>
      <ul>
        <li>High-entropy keys, shown once, stored only as a hash, scoped to all or specific groups, revocable at any time.</li>
        <li>Dashboard sessions use httpOnly, SameSite cookies with CSRF protection; no credential is kept in browser storage.</li>
      </ul>
      <h2>Outbound requests</h2>
      <ul>
        <li>HTTPS-only, allowlisted hosts; private, loopback, link-local and metadata addresses are rejected, including through DNS.</li>
        <li>No redirects, capped response size and JSON depth, hard timeouts, bounded concurrency.</li>
        <li>Mappings are declarative and validated. No generated code, no eval, no client-selected target URLs.</li>
      </ul>
      <h2>Data</h2>
      <ul>
        <li>Raw upstream payloads are not retained by default; request metadata is kept for analytics (proposed 30 days, configurable).</li>
        <li>Public content is not automatically unrestricted. We support permitted public-content use cases only: no private profiles, no bypassing restrictions.</li>
        <li>Tenant isolation is enforced on every query and tested: no request can reach another workspace’s credentials or another group’s sources.</li>
      </ul>
      <p>
        Found a vulnerability? Please email <a className="text-accent underline" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>
    </Prose>
  )
}

export function Status() {
  return (
    <Prose>
      <h1>Status</h1>
      <p>
        ark3 is in private beta. We don’t publish a live status feed yet, and we won’t show numbers we don’t measure. A status page backed by real
        gateway health checks will be available before general availability.
      </p>
      <p>
        Inside the dashboard, each group shows live readiness for every function: redundant, single provider, degraded or unavailable, based on your
        own connected providers.
      </p>
      <h2>Known limitations</h2>
      <ul>
        <li>The gateway runs in a single region at first; multi-region is planned.</li>
        <li>Redundancy depends on the independent providers you connect. ark3 can’t create a backup you don’t have.</li>
      </ul>
    </Prose>
  )
}

export function NotFound() {
  return (
    <Prose>
      <h1>Page not found</h1>
      <p>
        That page doesn’t exist. <Link to="/">Go home</Link>.
      </p>
    </Prose>
  )
}
