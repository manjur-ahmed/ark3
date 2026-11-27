import { ArrowRight, Ban, CheckCircle2, GitBranch, KeyRound, Layers, ShieldCheck, Waypoints } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Code } from '../components/ui'
import { DASHBOARD_ENABLED } from '../lib/api'

const REQUEST = `curl -X POST https://api.ark3.io/usr_123/instagram-apis/get_post \\
  -H "Authorization: Bearer $ARK3_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"shortcode":"example123"}'`

const RESPONSE = `{
  "data": {
    "shortcode": "example123",
    "caption": "Example caption",
    "like_count": 42,
    "comment_count": null,
    "published_at": null,
    "author": { "username": "example" }
  },
  "meta": {
    "request_id": "req_demo",
    "schema_version": "1.0",
    "provider": "provider_b",
    "attempts": 2,
    "cached": false
  }
}`

function FailoverDiagram() {
  // Illustrative only: shows the routing path, not measured traffic.
  const row = (name: string, state: 'fail' | 'ok' | 'idle', note: string) => (
    <div className="flex items-center gap-3 rounded-md border border-line bg-surface px-3 py-2">
      <span
        aria-hidden
        className={`grid size-6 place-items-center rounded-full text-xs font-semibold ${state === 'fail' ? 'bg-bad/15 text-bad' : state === 'ok' ? 'bg-good/15 text-good' : 'bg-surface-2 text-ink-3'}`}
      >
        {state === 'fail' ? '✕' : state === 'ok' ? '✓' : '·'}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{name}</p>
        <p className="truncate text-xs text-ink-3">{note}</p>
      </div>
    </div>
  )
  return (
    <figure className="rounded-xl border border-line bg-surface-2 p-4" aria-label="Illustration of one request falling back from provider A to provider B">
      <div className="mb-3 flex items-center justify-between text-xs text-ink-3">
        <span className="font-mono">POST /instagram-apis/get_post</span>
        <span>illustration</span>
      </div>
      <div className="space-y-2">
        {row('Provider A · your RapidAPI subscription', 'fail', 'HTTP 200, but like_count was "lots": rejected')}
        {row('Provider B · your direct account', 'ok', 'valid response, identity matched, returned')}
        {row('Provider C · not tried', 'idle', 'kept in reserve within the attempt budget')}
      </div>
      <figcaption className="mt-3 text-xs text-ink-3">Every attempt is logged with its outcome and possible upstream cost.</figcaption>
    </figure>
  )
}

const STEPS = [
  {
    icon: KeyRound,
    title: 'Connect the accounts you already have',
    body: 'Add your own RapidAPI or direct-provider credentials. We import only the endpoints you already subscribe to: there is no catalogue to browse and nothing to buy.',
  },
  {
    icon: Layers,
    title: 'Group equivalent endpoints',
    body: 'Create a group like instagram-apis, select its sources, and review the proposed functions, canonical schemas and deterministic mappings before you publish.',
  },
  {
    icon: Waypoints,
    title: 'Call one stable URL',
    body: 'Your app calls the group function. We pick a healthy, eligible source, validate what comes back, and fall back within a strict attempt and time budget.',
  },
]

const PRINCIPLES = [
  { icon: CheckCircle2, title: 'Valid, not just 200', body: 'Responses are checked against the contract: identity match, required fields, strict types. An empty or malformed 200 is a failure.' },
  { icon: GitBranch, title: 'Failure domains, not logos', body: 'The same supplier resold on two marketplaces counts once. You see how much real redundancy each function has.' },
  { icon: ShieldCheck, title: 'Bounded by design', body: 'Sequential attempts, overall deadlines, circuit breakers, spend caps. No blind retries, no evading upstream rate limits.' },
  { icon: Ban, title: 'Routing only', body: 'We own zero upstream accounts and never resell access. Upstream charges stay between you and your provider.' },
]

export function Landing() {
  return (
    <>
      <section className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-16 md:grid-cols-[1.1fr_1fr] md:py-24">
        <div>
          <p className="mb-4 inline-flex rounded-full border border-line px-3 py-1 text-xs text-ink-2">Private beta · bring your own keys</p>
          <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">Failover routing for the data APIs you already pay for.</h1>
          <p className="mt-5 max-w-xl text-lg text-ink-2">
            ark3 sits between your app and the interchangeable third-party APIs behind it. When one provider slows down, rate-limits you or returns
            garbage, the request moves to another provider you’re already subscribed to, and your app gets the same response shape either way.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              to={DASHBOARD_ENABLED ? '/signup' : '/signin'}
              className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2.5 text-sm font-medium text-accent-ink hover:opacity-90"
            >
              {DASHBOARD_ENABLED ? 'Create a workspace' : 'Request beta access'} <ArrowRight className="size-4" aria-hidden />
            </Link>
            <Link to="/docs" className="inline-flex items-center rounded-md border border-line px-4 py-2.5 text-sm font-medium hover:bg-surface-2">
              Read the docs
            </Link>
          </div>
        </div>
        <FailoverDiagram />
      </section>

      <section className="border-y border-line bg-surface">
        <div className="mx-auto max-w-6xl px-4 py-16">
          <h2 className="text-2xl font-semibold tracking-tight">How it works</h2>
          <ol className="mt-8 grid gap-6 md:grid-cols-3">
            {STEPS.map((s, i) => (
              <li key={s.title} className="rounded-lg border border-line bg-bg p-5">
                <div className="flex items-center gap-3">
                  <span className="grid size-8 place-items-center rounded-md bg-accent-soft text-accent">
                    <s.icon className="size-4" aria-hidden />
                  </span>
                  <span className="text-xs font-medium text-ink-3">Step {i + 1}</span>
                </div>
                <h3 className="mt-4 font-semibold">{s.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-ink-2">{s.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="mx-auto grid max-w-6xl gap-8 px-4 py-16 md:grid-cols-2">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">One request shape, whichever provider answers</h2>
          <p className="mt-3 text-ink-2">
            Each group function has a versioned canonical schema. Optional fields a provider doesn’t return stay <code className="text-sm">null</code>,
            never a guessed zero. Breaking changes ship as a new version; existing URLs don’t silently change.
          </p>
          <ul className="mt-6 space-y-2 text-sm text-ink-2">
            <li>• Group default policy: balanced, reliability, speed, cost or pinned priority</li>
            <li>• Default 3 attempts, 8 s overall deadline, 2.5 s per attempt (configurable)</li>
            <li>• 429s respected, with a switch only to another provider you’re entitled to</li>
            <li>• Hard spend caps exclude providers whose cost is unknown</li>
          </ul>
        </div>
        <div className="min-w-0 space-y-3">
          <Code>{REQUEST}</Code>
          <Code>{RESPONSE}</Code>
          <p className="text-xs text-ink-3">Synthetic example. Provider names can be hidden from responses per group.</p>
        </div>
      </section>

      <section className="border-t border-line bg-surface">
        <div className="mx-auto max-w-6xl px-4 py-16">
          <h2 className="text-2xl font-semibold tracking-tight">Principles we hold ourselves to</h2>
          <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {PRINCIPLES.map((p) => (
              <div key={p.title}>
                <p.icon className="size-5 text-accent" aria-hidden />
                <h3 className="mt-3 font-semibold">{p.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-ink-2">{p.body}</p>
              </div>
            ))}
          </div>
          <div className="mt-12 rounded-lg border border-line bg-bg p-5 text-sm text-ink-2">
            <p className="font-medium text-ink">What ark3 is not</p>
            <p className="mt-2">
              Not an API marketplace, not a reseller, not a scraper. We don’t buy subscriptions on your behalf, recommend providers you haven’t
              connected, bypass authentication or anti-bot measures, or promise perfect uptime. If a function has only one usable provider, we tell
              you instead of pretending it’s redundant.
            </p>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-16 text-center">
        <h2 className="text-2xl font-semibold tracking-tight">Starting with public social-content lookups</h2>
        <p className="mx-auto mt-3 max-w-2xl text-ink-2">
          The first canonical functions cover permitted public Instagram posts and profiles, and public TikTok videos. More read-only data categories
          follow as they’re validated.
        </p>
        <Link
          to={DASHBOARD_ENABLED ? '/signup' : '/signin'}
          className="mt-8 inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2.5 text-sm font-medium text-accent-ink hover:opacity-90"
        >
          {DASHBOARD_ENABLED ? 'Get started' : 'Request beta access'} <ArrowRight className="size-4" aria-hidden />
        </Link>
      </section>
    </>
  )
}
