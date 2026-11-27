import { AlertTriangle, ArrowRight, Ban, CheckCircle2, GitBranch, KeyRound, Layers, Play, ShieldCheck, Waypoints, XCircle } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { DASHBOARD_ENABLED } from '../lib/api'

const primaryHref = DASHBOARD_ENABLED ? '/signup' : '/signin'
const primaryLabel = DASHBOARD_ENABLED ? 'Get started' : 'Request beta access'

/* ------------------------------------------------------------------ */
/* Small building blocks for the product illustrations                 */
/* ------------------------------------------------------------------ */

function WindowChrome({ title, children, className = '' }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <div className={`overflow-hidden rounded-xl border border-white/10 bg-[#0b1322]/95 shadow-2xl shadow-black/50 ${className}`}>
      <div className="flex items-center gap-2 border-b border-white/5 px-3 py-2">
        <span className="size-2 rounded-full bg-[#ff6b6b]/80" />
        <span className="size-2 rounded-full bg-[#f5b84a]/80" />
        <span className="size-2 rounded-full bg-[#3ccf7a]/80" />
        {title && <span className="ml-2 truncate font-mono text-[10px] text-ink-3">{title}</span>}
      </div>
      {children}
    </div>
  )
}

function Pill({ tone, children }: { tone: 'good' | 'warn' | 'bad' | 'accent'; children: ReactNode }) {
  const tones = {
    good: 'border-good/40 text-good',
    warn: 'border-warn/50 text-warn',
    bad: 'border-bad/40 text-bad',
    accent: 'border-accent/50 text-accent',
  }
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium whitespace-nowrap ${tones[tone]}`}>{children}</span>
}

/* ------------------------------------------------------------------ */
/* Hero showcase: dashboard + trace + terminal on a blue glow panel     */
/* ------------------------------------------------------------------ */

function Showcase() {
  const bars = [6, 9, 7, 11, 10, 14, 12, 15, 13, 17, 16, 19, 18, 21]
  return (
    <figure
      aria-label="Illustration of the ark3 dashboard: a group's function readiness, a request that fell back from Provider A to Provider B, and the API call"
      className="relative mx-auto mt-16 max-w-6xl overflow-hidden rounded-3xl border border-line bg-[radial-gradient(120%_90%_at_50%_100%,#1d5fd6_0%,#0f2f73_35%,#0a1733_62%,#070b16_100%)] px-4 pt-10 pb-6 sm:px-10 sm:pt-14"
    >
      <div className="specks pointer-events-none absolute inset-0 opacity-70" aria-hidden />

      <div className="relative mx-auto max-w-4xl">
        {/* Main dashboard window */}
        <WindowChrome title="ark3 · Groups · instagram-apis">
          <div className="grid gap-4 p-4 sm:grid-cols-[150px_1fr] sm:p-5">
            <div className="hidden space-y-1 text-[11px] sm:block">
              {['Analytics', 'Groups', 'Connected platforms'].map((l, i) => (
                <div key={l} className={`rounded-md px-2 py-1.5 ${i === 1 ? 'bg-white/5 text-ink' : 'text-ink-3'}`}>
                  {l}
                </div>
              ))}
            </div>
            <div className="min-w-0 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold">Instagram APIs</p>
                  <p className="truncate font-mono text-[10px] text-ink-3">api.ark3.io/usr_123/instagram-apis</p>
                </div>
                <Pill tone="good">● Redundant</Pill>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {[
                  { fn: 'get_post', note: '2 of 2 providers usable', tone: 'good' as const, label: '● Redundant' },
                  { fn: 'get_profile', note: '1 of 2 usable · circuit open on C', tone: 'warn' as const, label: '▲ Degraded' },
                ].map((f) => (
                  <div key={f.fn} className="rounded-lg border border-white/5 bg-white/[0.02] p-3">
                    <div className="flex items-center justify-between gap-2">
                      <code className="text-xs">{f.fn}</code>
                      <Pill tone={f.tone}>{f.label}</Pill>
                    </div>
                    <p className="mt-1 text-[10px] text-ink-3">{f.note}</p>
                  </div>
                ))}
              </div>
              <div className="rounded-lg border border-white/5 bg-white/[0.02] p-3">
                <div className="mb-2 flex justify-between text-[10px] text-ink-3">
                  <span>Logical requests · illustrative</span>
                  <span>last 14h</span>
                </div>
                <div className="flex h-16 items-end gap-[3px]" aria-hidden>
                  {bars.map((h, i) => (
                    <div key={i} className="flex-1 rounded-t-[3px] bg-accent/80" style={{ height: `${(h / 21) * 100}%` }} />
                  ))}
                </div>
              </div>
            </div>
          </div>
        </WindowChrome>

        {/* Floating request trace */}
        <div className="relative z-10 mx-auto -mt-6 w-full max-w-sm sm:absolute sm:top-28 sm:-right-6 sm:mt-0 sm:w-80 lg:-right-16">
          <WindowChrome title="req_8m77 · get_post">
            <ol className="space-y-2 p-3 text-[11px]">
              <li className="flex items-start gap-2">
                <XCircle className="mt-0.5 size-3.5 shrink-0 text-bad" aria-hidden />
                <div className="min-w-0">
                  <p className="font-medium">Provider A · HTTP 200</p>
                  <p className="text-ink-3">like_count was "lots": rejected</p>
                </div>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-good" aria-hidden />
                <div className="min-w-0">
                  <p className="font-medium">Provider B · valid · 212 ms</p>
                  <p className="text-ink-3">identity matched, returned to your app</p>
                </div>
              </li>
              <li className="flex items-center justify-between border-t border-white/5 pt-2 text-ink-3">
                <span>2 attempts · recovered</span>
                <span>est. upstream $0.003</span>
              </li>
            </ol>
          </WindowChrome>
        </div>

        {/* Terminal */}
        <div className="relative z-10 mx-auto mt-4 hidden max-w-md sm:-mt-10 sm:mr-0 sm:ml-[-2rem] sm:block lg:ml-[-4rem]">
          <WindowChrome title="~/my-app">
            <pre className="overflow-x-auto p-3 font-mono text-[10.5px] leading-relaxed text-ink-2">
              <span className="text-accent">$</span> curl -X POST api.ark3.io/usr_123/instagram-apis/get_post \{'\n'}
              {'    '}-H "Authorization: Bearer $ARK3_KEY" -d '{'{'}"shortcode":"example123"{'}'}'{'\n'}
              <span className="text-good">{'{'}"data": {'{'}"shortcode": "example123", "like_count": 42, ...{'}'},{'\n'}
              {' '}"meta": {'{'}"provider": "provider_b", "attempts": 2{'}'}{'}'}</span>
            </pre>
          </WindowChrome>
        </div>
      </div>

      {/* Dock of connection types */}
      <div className="relative mx-auto mt-8 flex w-fit items-center gap-1.5 rounded-2xl border border-white/10 bg-black/40 p-1.5 backdrop-blur" aria-hidden>
        {[KeyRound, Layers, Waypoints, GitBranch, ShieldCheck].map((Icon, i) => (
          <span key={i} className={`grid size-8 place-items-center rounded-xl ${i === 2 ? 'bg-accent text-accent-ink' : 'bg-white/5 text-ink-2'}`}>
            <Icon className="size-4" />
          </span>
        ))}
      </div>
      <figcaption className="sr-only">Illustration only; not live data.</figcaption>
    </figure>
  )
}

/* ------------------------------------------------------------------ */
/* Problem / Solution diagram                                          */
/* ------------------------------------------------------------------ */

function Card({ className, label, title, icon }: { className: string; label: string; title: string; icon: ReactNode }) {
  return (
    <div className={`absolute flex w-56 items-center gap-3 rounded-xl border border-line bg-surface px-3 py-2.5 shadow-xl shadow-black/40 ${className}`}>
      <span className="grid size-7 shrink-0 place-items-center rounded-md bg-surface-2">{icon}</span>
      <div className="min-w-0">
        <p className="text-[10px] text-ink-3">{label}</p>
        <p className="truncate text-xs">{title}</p>
      </div>
    </div>
  )
}

function ProblemSolution() {
  const [mode, setMode] = useState<'problem' | 'solution'>('problem')
  const problem = mode === 'problem'
  return (
    <section className="border-y border-line bg-surface/60">
      <div className="mx-auto max-w-6xl px-4 py-20 text-center">
        <div role="tablist" aria-label="Problem or solution" className="mx-auto inline-flex rounded-full border border-line bg-bg p-1 text-sm">
          {(['problem', 'solution'] as const).map((m) => (
            <button
              key={m}
              role="tab"
              aria-selected={mode === m}
              onClick={() => setMode(m)}
              className={`rounded-full px-4 py-1.5 capitalize transition ${mode === m ? 'bg-surface-2 text-ink' : 'text-ink-3 hover:text-ink'}`}
            >
              {m}
            </button>
          ))}
        </div>
        <h2 className="font-display mt-6 text-4xl sm:text-5xl">{problem ? 'Flaky data APIs are slowing you down' : 'One URL, many providers, no drama'}</h2>
        <p className="mx-auto mt-4 max-w-2xl text-ink-2">
          {problem
            ? 'A provider returns HTTP 200 with garbage, another rate-limits you, a third changes its schema overnight. Your app breaks, your customers notice, and your engineers write yet another bespoke adapter.'
            : 'ark3 validates every response against your contract and falls back to another provider you already subscribe to, within a strict attempt and time budget. Your app sees one stable response shape.'}
        </p>

        {/* Diagram (desktop); a simple list on small screens */}
        <div className="relative mx-auto mt-14 hidden h-80 max-w-4xl md:block" aria-hidden>
          <svg className="absolute inset-0 h-full w-full" viewBox="0 0 900 320" preserveAspectRatio="none">
            {[
              'M180 60 H450 V160',
              'M720 70 H600 V160 H450',
              'M170 250 H330 V160 H450',
              'M720 260 H560 V160',
            ].map((d, i) => (
              <path key={i} d={d} fill="none" stroke={problem ? 'var(--line)' : 'rgb(77 148 255 / 0.55)'} strokeWidth="1.5" strokeDasharray={problem ? '0' : '4 4'} />
            ))}
          </svg>
          <Card className="top-6 left-6" label="now · Provider A" title='200 OK, like_count: "lots"' icon={<XCircle className="size-4 text-bad" />} />
          <Card className="top-10 right-4" label="Provider C" title="429 Too Many Requests" icon={<AlertTriangle className="size-4 text-warn" />} />
          <Card className="bottom-6 left-0" label="Support ticket" title={'"Our dashboard is blank"'} icon={<span className="text-xs">💬</span>} />
          {problem ? (
            <Card className="right-10 bottom-4" label="Provider B" title="Healthy, but not wired in" icon={<span className="size-2 rounded-full bg-ink-3" />} />
          ) : (
            <Card className="right-10 bottom-4" label="Provider B · your subscription" title="Valid response in 212 ms" icon={<CheckCircle2 className="size-4 text-good" />} />
          )}
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2">
            {problem ? (
              <span className="inline-flex items-center gap-2 rounded-full bg-bad px-4 py-2 text-sm font-medium text-white shadow-lg shadow-bad/30">
                <AlertTriangle className="size-4" /> Data feed broken
              </span>
            ) : (
              <span className="inline-flex items-center gap-2 rounded-full bg-accent px-4 py-2 text-sm font-medium text-accent-ink shadow-lg shadow-accent/40">
                <Waypoints className="size-4" /> ark3 · recovered via Provider B
              </span>
            )}
          </div>
        </div>
        <ul className="mx-auto mt-10 max-w-md space-y-2 text-left text-sm md:hidden">
          <li className="rounded-lg border border-line bg-surface px-3 py-2">Provider A: 200 OK, like_count "lots" {problem ? '→ shown to your users' : '→ rejected by ark3'}</li>
          <li className="rounded-lg border border-line bg-surface px-3 py-2">Provider C: 429 Too Many Requests {problem ? '→ errors' : '→ cooled down, Retry-After respected'}</li>
          <li className="rounded-lg border border-line bg-surface px-3 py-2">Provider B: healthy {problem ? 'but not wired in' : '→ serves the request in 212 ms'}</li>
        </ul>
      </div>
    </section>
  )
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

const STEPS = [
  {
    icon: KeyRound,
    title: 'Connect the accounts you already have',
    body: 'Add your own RapidAPI or direct-provider credentials. We import only endpoints you already subscribe to. There is no catalogue to browse and nothing to buy.',
  },
  {
    icon: Layers,
    title: 'Group equivalent endpoints',
    body: 'Create a group like instagram-apis, pick its sources, and review the proposed functions, canonical schemas and deterministic mappings before publishing.',
  },
  {
    icon: Waypoints,
    title: 'Call one stable URL',
    body: 'We pick a healthy, eligible source, validate what comes back, and fall back within a strict attempt and time budget. Only ever within that group.',
  },
]

const PRINCIPLES = [
  { icon: CheckCircle2, title: 'Valid, not just 200', body: 'Identity match, required fields, strict types. An empty or malformed 200 is a failure.' },
  { icon: GitBranch, title: 'Failure domains, not logos', body: 'The same supplier resold on two marketplaces counts once. You see your real redundancy.' },
  { icon: ShieldCheck, title: 'Bounded by design', body: 'Sequential attempts, deadlines, circuit breakers, spend caps. Never evades upstream limits.' },
  { icon: Ban, title: 'Routing only', body: 'We own zero upstream accounts and never resell access. Upstream bills stay yours.' },
]

export function Landing() {
  return (
    <>
      {/* Hero */}
      <section className="relative px-4 pt-16 sm:pt-24">
        <div className="specks pointer-events-none absolute inset-0 opacity-60" aria-hidden />
        <div className="relative mx-auto max-w-3xl text-center">
          <h1 className="font-display text-5xl leading-[1.02] text-balance sm:text-7xl">
            When your data APIs fail, <em className="text-accent not-italic sm:italic">your product doesn’t</em>
          </h1>
          <p className="mx-auto mt-6 max-w-xl text-lg text-ink-2">
            The bring-your-own-key gateway that validates every response and fails over between the data API subscriptions you already pay for.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link to={primaryHref} className="inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-medium text-accent-ink hover:opacity-90">
              {primaryLabel}
            </Link>
            <Link to="/docs" className="inline-flex items-center rounded-full border border-line bg-surface px-5 py-2.5 text-sm font-medium hover:border-accent/60">
              Read the docs
            </Link>
          </div>
        </div>
        <Showcase />
      </section>

      {/* Platforms strip (in place of a customer logo wall: we don't claim customers we don't have) */}
      <section className="mx-auto max-w-6xl px-4 py-16">
        <p className="text-center text-xs tracking-widest text-ink-3 uppercase">Connects to the accounts you already own</p>
        <div className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 text-center text-lg font-semibold text-ink-2 sm:grid-cols-4">
          <span>RapidAPI</span>
          <span>Direct HTTPS APIs</span>
          <span className="text-ink-3">
            Zyla <span className="text-xs font-normal">(soon)</span>
          </span>
          <span className="text-ink-3">
            Datalayer <span className="text-xs font-normal">(soon)</span>
          </span>
        </div>
      </section>

      {/* Story split: anatomy of a recovered request */}
      <section className="mx-auto grid max-w-6xl gap-10 border-t border-line px-4 py-20 md:grid-cols-2 md:items-center">
        <div>
          <p className="text-sm text-accent">Anatomy of a recovered request</p>
          <h2 className="font-display mt-3 text-4xl leading-tight sm:text-5xl">A bad 200 never reaches your users</h2>
          <p className="mt-4 text-ink-2">
            Most gateways retry on errors. ark3 also checks that the response is the right entity with the fields your contract requires, and treats
            anything else as a failure, with every attempt and its possible upstream cost logged.
          </p>
          <blockquote className="mt-8 border-l-2 border-accent pl-4 text-ink-2">
            “Optional fields a provider doesn’t return stay null. Never a guessed zero, never an invented value.”
            <footer className="mt-2 text-sm text-ink-3">From the ark3 contract rules</footer>
          </blockquote>
          <Link to="/docs" className="mt-8 inline-flex items-center gap-1 border-t border-line pt-4 text-sm font-medium hover:text-accent">
            How routing works <ArrowRight className="size-4" aria-hidden />
          </Link>
        </div>
        <div className="relative overflow-hidden rounded-2xl border border-line bg-[radial-gradient(100%_80%_at_80%_0%,#16336a_0%,#0b1322_55%)] p-6">
          <span className="absolute top-4 right-4 inline-flex items-center gap-1.5 rounded-full border border-line bg-bg/70 px-3 py-1 text-xs text-ink-2">
            <Play className="size-3" aria-hidden /> Illustrative trace
          </span>
          <ol className="mt-8 space-y-4 font-mono text-xs">
            {[
              { t: '0 ms', ok: null, text: 'POST /instagram-apis/get_post · input validated' },
              { t: '3 ms', ok: null, text: 'rank: A (0.81), B (0.78) · balanced mode' },
              { t: '412 ms', ok: false, text: 'A → 200 OK · like_count "lots" · invalid_response' },
              { t: '414 ms', ok: null, text: 'circuit A: 1 failure recorded · try next' },
              { t: '626 ms', ok: true, text: 'B → 200 OK · identity match · valid' },
              { t: '628 ms', ok: true, text: 'returned · attempts: 2 · recovered' },
            ].map((row, i) => (
              <li key={i} className="flex gap-3">
                <span className="w-14 shrink-0 text-right text-ink-3">{row.t}</span>
                <span className={row.ok === false ? 'text-bad' : row.ok ? 'text-good' : 'text-ink-2'}>{row.text}</span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <ProblemSolution />

      {/* Closing statement + how it works */}
      <section className="relative px-4 py-24">
        <div className="specks pointer-events-none absolute inset-0 opacity-50" aria-hidden />
        <h2 className="font-display relative mx-auto max-w-4xl text-center text-5xl leading-[1.05] text-balance sm:text-7xl">
          Meet the gateway keeping your data <span className="text-accent italic">flowing</span>
        </h2>
        <ol className="relative mx-auto mt-16 grid max-w-6xl gap-5 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title} className="rounded-2xl border border-line bg-surface p-6">
              <div className="flex items-center gap-3">
                <span className="grid size-9 place-items-center rounded-lg bg-accent-soft text-accent">
                  <s.icon className="size-4" aria-hidden />
                </span>
                <span className="text-xs text-ink-3">Step {i + 1}</span>
              </div>
              <h3 className="mt-5 font-semibold">{s.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-2">{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="border-t border-line">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-20 sm:grid-cols-2 lg:grid-cols-4">
          {PRINCIPLES.map((p) => (
            <div key={p.title}>
              <p.icon className="size-5 text-accent" aria-hidden />
              <h3 className="mt-3 font-semibold">{p.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-2">{p.body}</p>
            </div>
          ))}
        </div>
        <div className="mx-auto max-w-6xl px-4 pb-20">
          <div className="rounded-2xl border border-line bg-[radial-gradient(80%_120%_at_50%_120%,#1d5fd6_0%,#0c1220_60%)] px-6 py-14 text-center">
            <h2 className="font-display text-4xl sm:text-5xl">Stop writing one-off adapters</h2>
            <p className="mx-auto mt-3 max-w-xl text-ink-2">
              Starting with permitted public Instagram and TikTok lookups. More read-only data categories as they’re validated. No perfect-uptime
              promises: just honest redundancy you can see.
            </p>
            <Link to={primaryHref} className="mt-8 inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-medium text-accent-ink hover:opacity-90">
              {primaryLabel} <ArrowRight className="size-4" aria-hidden />
            </Link>
          </div>
        </div>
      </section>
    </>
  )
}
