import {
  AlertTriangle,
  ArrowRight,
  Ban,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  GitBranch,
  KeyRound,
  Layers,
  ShieldCheck,
  Waypoints,
  XCircle,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { DASHBOARD_ENABLED } from '../lib/api'

const primaryHref = DASHBOARD_ENABLED ? '/signup' : '/signin'
const primaryLabel = DASHBOARD_ENABLED ? 'Get started' : 'Request beta access'

const SLIDES = [
  { id: 'hero', label: 'Home' },
  { id: 'how', label: 'How it works' },
  { id: 'about', label: 'About' },
  { id: 'start', label: 'Get started' },
] as const

/* ------------------------------------------------------------------ */
/* Shared illustration pieces                                           */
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

function Pill({ tone, children }: { tone: 'good' | 'warn' | 'bad' | 'accent' | 'muted'; children: ReactNode }) {
  const tones = {
    good: 'border-good/40 text-good',
    warn: 'border-warn/50 text-warn',
    bad: 'border-bad/40 text-bad',
    accent: 'border-accent/50 text-accent',
    muted: 'border-line text-ink-3',
  }
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${tones[tone]}`}>{children}</span>
}

function Slide({ id, children, className = '' }: { id: string; children: ReactNode; className?: string }) {
  return (
    <section id={id} data-slide className={`relative flex min-h-[calc(100svh-4rem)] snap-start items-center px-4 py-16 ${className}`}>
      {children}
    </section>
  )
}

/* ------------------------------------------------------------------ */
/* 1. Hero                                                              */
/* ------------------------------------------------------------------ */

function Hero() {
  return (
    <Slide id="hero" className="overflow-hidden">
      <div className="specks pointer-events-none absolute inset-0 opacity-60" aria-hidden />
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 h-2/3 bg-[radial-gradient(60%_70%_at_50%_100%,rgb(29_95_214/0.45),transparent_70%)]"
        aria-hidden
      />
      <div className="relative mx-auto grid w-full max-w-6xl items-center gap-12 lg:grid-cols-[1.05fr_1fr]">
        <div className="text-center lg:text-left">
          <p className="mx-auto inline-flex items-center gap-2 rounded-full border border-line bg-surface/70 px-3 py-1 text-xs text-ink-2 lg:mx-0">
            <span className="pulse-dot size-1.5 rounded-full bg-accent" aria-hidden /> Private beta · bring your own keys
          </p>
          <h1 className="font-display mt-6 text-5xl leading-[1.02] text-balance sm:text-6xl lg:text-7xl">
            When your data APIs fail, <span className="text-accent">your product doesn’t.</span>
          </h1>
          <p className="mx-auto mt-6 max-w-xl text-lg text-ink-2 lg:mx-0">
            One stable endpoint in front of the data API subscriptions you already pay for. ark3 validates every response and fails over before
            your users notice.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3 lg:justify-start">
            <Link to={primaryHref} className="inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-medium text-accent-ink hover:brightness-110">
              {primaryLabel} <ArrowRight className="size-4" aria-hidden />
            </Link>
            <a href="#how" className="inline-flex items-center rounded-full border border-line bg-surface px-5 py-2.5 text-sm font-medium hover:border-accent/60">
              See how it works
            </a>
          </div>
        </div>

        <figure className="relative mx-auto w-full max-w-md lg:max-w-none" aria-label="Illustration: a request that fell back from Provider A to Provider B">
          <WindowChrome title="POST /usr_123/instagram-apis/get_post">
            <div className="space-y-3 p-4 text-sm">
              <div className="flex items-start gap-3 rounded-lg border border-white/5 bg-white/[0.02] p-3">
                <XCircle className="mt-0.5 size-4 shrink-0 text-bad" aria-hidden />
                <div className="min-w-0">
                  <p className="font-medium">Provider A · HTTP 200</p>
                  <p className="text-xs text-ink-3">like_count was "lots": rejected by the contract</p>
                </div>
                <span className="ml-auto font-mono text-[11px] text-ink-3">412 ms</span>
              </div>
              <div className="flex items-start gap-3 rounded-lg border border-accent/30 bg-accent/[0.06] p-3">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-good" aria-hidden />
                <div className="min-w-0">
                  <p className="font-medium">Provider B · valid</p>
                  <p className="text-xs text-ink-3">identity matched, returned to your app</p>
                </div>
                <span className="ml-auto font-mono text-[11px] text-ink-3">212 ms</span>
              </div>
              <pre className="overflow-x-auto rounded-lg bg-black/30 p-3 font-mono text-[11px] leading-relaxed text-ink-2">
                {`{
  "data": { "shortcode": "example123", "like_count": 42, "comment_count": null },
  "meta": { "provider": "provider_b", "attempts": 2 }
}`}
              </pre>
            </div>
          </WindowChrome>
          <figcaption className="mt-3 text-center text-xs text-ink-3 lg:text-left">Illustration, not live data.</figcaption>
        </figure>
      </div>
    </Slide>
  )
}

/* ------------------------------------------------------------------ */
/* 2. Explainer slideshow                                               */
/* ------------------------------------------------------------------ */

interface Step {
  kicker: string
  title: string
  body: string
  visual: ReactNode
}

const STEPS: Step[] = [
  {
    kicker: 'The problem',
    title: 'Data APIs fail in ways a status code won’t tell you',
    body: 'A provider returns HTTP 200 with garbage, another rate-limits you, a third changes its schema overnight. Your app breaks and your engineers write yet another one-off adapter.',
    visual: (
      <div className="space-y-2">
        {[
          { icon: <XCircle className="size-4 text-bad" />, label: 'Provider A', text: '200 OK, like_count: "lots"' },
          { icon: <AlertTriangle className="size-4 text-warn" />, label: 'Provider C', text: '429 Too Many Requests' },
          { icon: <AlertTriangle className="size-4 text-warn" />, label: 'Provider D', text: 'field "likes" renamed overnight' },
          { icon: <span className="text-sm">💬</span>, label: 'Support ticket', text: '"Our dashboard is blank"' },
        ].map((c) => (
          <div key={c.label} className="flex items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-surface-2">{c.icon}</span>
            <div className="min-w-0">
              <p className="text-[11px] text-ink-3">{c.label}</p>
              <p className="truncate text-sm">{c.text}</p>
            </div>
          </div>
        ))}
      </div>
    ),
  },
  {
    kicker: 'Step 1 · Connect',
    title: 'Bring the accounts you already have',
    body: 'Add your own RapidAPI or direct-provider credentials. ark3 imports only endpoints you already subscribe to. There is no catalogue to browse and nothing to buy.',
    visual: (
      <WindowChrome title="Connected platforms">
        <ul className="divide-y divide-white/5 text-sm">
          {[
            { name: 'RapidAPI', note: 'Key ••••3a9c · 3 APIs imported', pill: <Pill tone="good">active</Pill> },
            { name: 'Direct HTTPS provider', note: 'Bearer token · 1 API imported', pill: <Pill tone="good">active</Pill> },
            { name: 'Zyla API Hub', note: 'Terms and auth still being verified', pill: <Pill tone="muted">soon</Pill> },
          ].map((p) => (
            <li key={p.name} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="font-medium">{p.name}</p>
                <p className="truncate text-xs text-ink-3">{p.note}</p>
              </div>
              {p.pill}
            </li>
          ))}
        </ul>
      </WindowChrome>
    ),
  },
  {
    kicker: 'Step 2 · Group',
    title: 'Group equivalent endpoints, review, publish',
    body: 'Create a group like instagram-apis and pick its sources. ark3 proposes functions with canonical schemas and deterministic mappings, each tested against fixtures before you approve.',
    visual: (
      <WindowChrome title="Create group · Review functions">
        <div className="space-y-3 p-4 text-sm">
          {[
            { fn: 'get_post', sources: 'Provider A, Provider B', domains: 2 },
            { fn: 'get_profile', sources: 'Provider A, Provider C', domains: 2 },
          ].map((f) => (
            <div key={f.fn} className="rounded-lg border border-white/5 bg-white/[0.02] p-3">
              <div className="flex items-center justify-between gap-2">
                <code>{f.fn}</code>
                <Pill tone="accent">{f.domains} independent providers</Pill>
              </div>
              <p className="mt-1 text-xs text-ink-3">{f.sources}</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <Pill tone="good">✓ mapping valid</Pill>
                <Pill tone="good">✓ fixture passes</Pill>
                <Pill tone="good">✓ empty 200 rejected</Pill>
              </div>
            </div>
          ))}
          <div className="rounded-lg bg-accent py-2 text-center text-sm font-medium text-accent-ink">Approve and publish</div>
        </div>
      </WindowChrome>
    ),
  },
  {
    kicker: 'Step 3 · Route',
    title: 'One stable URL. Valid responses only.',
    body: 'Each call picks a healthy, eligible source from that group, checks the response is the right entity with the required fields, and falls back within a strict attempt and time budget.',
    visual: (
      <WindowChrome title="req_8m77 · trace">
        <ol className="space-y-2.5 p-4 font-mono text-xs">
          {[
            { t: '0 ms', tone: 'text-ink-2', text: 'input validated · shortcode' },
            { t: '3 ms', tone: 'text-ink-2', text: 'rank A (0.81), B (0.78)' },
            { t: '412 ms', tone: 'text-bad', text: 'A → 200 · invalid_response' },
            { t: '626 ms', tone: 'text-good', text: 'B → 200 · identity match · valid' },
            { t: '628 ms', tone: 'text-good', text: 'returned · attempts 2 · recovered' },
          ].map((r) => (
            <li key={r.t} className="flex gap-3">
              <span className="w-14 shrink-0 text-right text-ink-3">{r.t}</span>
              <span className={r.tone}>{r.text}</span>
            </li>
          ))}
        </ol>
      </WindowChrome>
    ),
  },
  {
    kicker: 'Step 4 · Watch',
    title: 'See your real redundancy',
    body: 'Every function shows how many independent providers can serve it right now. When a function is down to one, ark3 tells you, instead of pretending a reseller of the same supplier is a backup.',
    visual: (
      <WindowChrome title="instagram-apis · readiness">
        <ul className="space-y-2 p-4 text-sm">
          {[
            { fn: 'get_post', note: '2 of 2 providers usable', pill: <Pill tone="good">● Redundant</Pill> },
            { fn: 'get_profile', note: '1 of 2 usable · circuit open on C', pill: <Pill tone="warn">▲ Degraded</Pill> },
            { fn: 'get_video', note: 'only 1 provider connected', pill: <Pill tone="warn">◐ Single</Pill> },
          ].map((f) => (
            <li key={f.fn} className="flex items-center justify-between gap-3 rounded-lg border border-white/5 bg-white/[0.02] px-3 py-2.5">
              <div className="min-w-0">
                <code>{f.fn}</code>
                <p className="truncate text-xs text-ink-3">{f.note}</p>
              </div>
              {f.pill}
            </li>
          ))}
        </ul>
      </WindowChrome>
    ),
  },
]

const AUTO_MS = 7000

function Explainer() {
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const reduceMotion = useRef(typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const go = useCallback((i: number) => setIndex((i + STEPS.length) % STEPS.length), [])

  useEffect(() => {
    if (paused || reduceMotion.current) return
    const t = setTimeout(() => go(index + 1), AUTO_MS)
    return () => clearTimeout(t)
  }, [index, paused, go])

  const step = STEPS[index]
  return (
    <Slide id="how" className="border-y border-line bg-surface/40">
      <div
        className="mx-auto w-full max-w-6xl"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocus={() => setPaused(true)}
        onBlur={() => setPaused(false)}
      >
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-accent">How it works</p>
            <h2 className="font-display mt-2 text-4xl sm:text-5xl">From flaky to failover in four steps</h2>
          </div>
          <div className="flex gap-2">
            <button onClick={() => go(index - 1)} className="grid size-10 place-items-center rounded-full border border-line hover:border-accent/60" aria-label="Previous step">
              <ChevronLeft className="size-5" />
            </button>
            <button onClick={() => go(index + 1)} className="grid size-10 place-items-center rounded-full border border-line hover:border-accent/60" aria-label="Next step">
              <ChevronRight className="size-5" />
            </button>
          </div>
        </div>

        <div
          role="region"
          aria-roledescription="carousel"
          aria-label="How ark3 works"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') go(index + 1)
            if (e.key === 'ArrowLeft') go(index - 1)
          }}
          className="mt-10 grid items-center gap-10 rounded-3xl border border-line bg-bg/60 p-6 outline-none sm:p-10 lg:grid-cols-2"
        >
          <div key={`t${index}`} className="animate-[fade_400ms_ease-out]" aria-live="polite">
            <p className="text-sm text-ink-3">{step.kicker}</p>
            <h3 className="font-display mt-3 text-3xl leading-tight sm:text-4xl">{step.title}</h3>
            <p className="mt-4 leading-relaxed text-ink-2">{step.body}</p>
          </div>
          <div key={`v${index}`} className="animate-[fade_400ms_ease-out]">
            {step.visual}
          </div>
        </div>

        <div className="mt-6 grid grid-cols-5 gap-2" role="tablist" aria-label="Steps">
          {STEPS.map((s, i) => (
            <button key={s.kicker} role="tab" aria-selected={i === index} onClick={() => go(i)} className="group text-left">
              <span className="block h-1 overflow-hidden rounded-full bg-line">
                <span
                  className={`block h-full rounded-full bg-accent ${i === index && !paused && !reduceMotion.current ? 'animate-[progress_7000ms_linear]' : ''}`}
                  style={{ width: i < index ? '100%' : i === index ? (paused || reduceMotion.current ? '100%' : undefined) : '0%' }}
                />
              </span>
              <span className={`mt-2 hidden text-xs sm:block ${i === index ? 'text-ink' : 'text-ink-3 group-hover:text-ink-2'}`}>{s.kicker}</span>
            </button>
          ))}
        </div>
      </div>
    </Slide>
  )
}

/* ------------------------------------------------------------------ */
/* 3. About us                                                          */
/* ------------------------------------------------------------------ */

const PRINCIPLES = [
  { icon: CheckCircle2, title: 'Valid, not just 200', body: 'Identity match, required fields, strict types. Missing optional fields stay null, never a guessed zero.' },
  { icon: GitBranch, title: 'Failure domains, not logos', body: 'The same supplier resold on two marketplaces counts once. You always see your real redundancy.' },
  { icon: ShieldCheck, title: 'Bounded by design', body: 'Sequential attempts, deadlines, circuit breakers and hard spend caps. We never evade upstream limits.' },
  { icon: Eye, title: 'Transparent costs', body: 'Every upstream attempt and its possible cost is logged. No savings claims we can’t evidence.' },
]

function About() {
  return (
    <Slide id="about">
      <div className="mx-auto grid w-full max-w-6xl gap-12 lg:grid-cols-[1fr_1.15fr] lg:items-center">
        <div>
          <p className="text-sm font-medium text-accent">About us</p>
          <h2 className="font-display mt-2 text-4xl leading-tight sm:text-5xl">We route. We never resell.</h2>
          <p className="mt-5 leading-relaxed text-ink-2">
            ark3 exists because teams building on third-party data keep paying for two or three interchangeable providers, then hand-wiring
            fallbacks between them. We think that reliability layer should be one stable endpoint you control.
          </p>
          <p className="mt-4 leading-relaxed text-ink-2">
            So we built a gateway that works only with your keys and your existing subscriptions. We own zero upstream accounts, run no API
            marketplace, and charge only for orchestration. Upstream bills stay between you and your provider.
          </p>
          <div className="mt-8 rounded-2xl border border-line bg-surface p-5">
            <p className="flex items-center gap-2 font-medium">
              <Ban className="size-4 text-accent" aria-hidden /> What we won’t do
            </p>
            <p className="mt-2 text-sm leading-relaxed text-ink-2">
              Buy subscriptions on your behalf, recommend providers you haven’t connected, scrape, bypass authentication or anti-bot measures, or
              promise perfect uptime.
            </p>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {PRINCIPLES.map((p) => (
            <div key={p.title} className="rounded-2xl border border-line bg-surface p-6">
              <span className="grid size-10 place-items-center rounded-xl bg-accent-soft text-accent">
                <p.icon className="size-5" aria-hidden />
              </span>
              <h3 className="mt-5 font-semibold">{p.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-2">{p.body}</p>
            </div>
          ))}
        </div>
      </div>
    </Slide>
  )
}

/* ------------------------------------------------------------------ */
/* 4. CTA banner                                                        */
/* ------------------------------------------------------------------ */

function Cta() {
  return (
    <Slide id="start">
      <div className="relative mx-auto w-full max-w-6xl overflow-hidden rounded-[2rem] border border-line bg-[radial-gradient(90%_120%_at_50%_120%,#2a6ff0_0%,#123a8a_35%,#0b1630_70%,#080d1a_100%)] px-6 py-20 text-center sm:px-12 sm:py-28">
        <div className="specks pointer-events-none absolute inset-0 opacity-70" aria-hidden />
        <div className="relative">
          <div className="mx-auto mb-8 flex w-fit items-center gap-1.5 rounded-2xl border border-white/10 bg-black/30 p-1.5" aria-hidden>
            {[KeyRound, Layers, Waypoints, GitBranch, ShieldCheck].map((Icon, i) => (
              <span key={i} className={`grid size-9 place-items-center rounded-xl ${i === 2 ? 'bg-accent text-accent-ink' : 'bg-white/5 text-ink-2'}`}>
                <Icon className="size-4" />
              </span>
            ))}
          </div>
          <h2 className="font-display mx-auto max-w-3xl text-4xl leading-[1.05] text-balance sm:text-6xl">Stop writing one&#8209;off adapters.</h2>
          <p className="mx-auto mt-5 max-w-xl text-lg text-ink-2">
            Starting with permitted public Instagram and TikTok lookups, with more read-only data categories as they’re validated.
          </p>
          <div className="mt-10 flex flex-wrap justify-center gap-3">
            <Link to={primaryHref} className="inline-flex items-center gap-2 rounded-full bg-white px-6 py-3 text-sm font-semibold text-[#06101d] hover:bg-white/90">
              {primaryLabel} <ArrowRight className="size-4" aria-hidden />
            </Link>
            <Link to="/docs" className="inline-flex items-center rounded-full border border-white/20 bg-white/5 px-6 py-3 text-sm font-medium hover:bg-white/10">
              Read the docs
            </Link>
          </div>
          <p className="mt-6 text-xs text-ink-3">Free during the beta · your keys, your subscriptions · no card needed</p>
        </div>
      </div>
    </Slide>
  )
}

/* ------------------------------------------------------------------ */
/* Page: four snap-scrolling slides with a dot navigator                */
/* ------------------------------------------------------------------ */

function SlideDots() {
  const [active, setActive] = useState<string>(SLIDES[0].id)
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => entries.forEach((e) => e.isIntersecting && setActive(e.target.id)),
      { threshold: 0.55 },
    )
    document.querySelectorAll('[data-slide]').forEach((el) => observer.observe(el))
    return () => observer.disconnect()
  }, [])
  return (
    <nav aria-label="Slides" className="fixed top-1/2 right-4 z-20 hidden -translate-y-1/2 flex-col gap-3 lg:flex">
      {SLIDES.map((s) => (
        <a key={s.id} href={`#${s.id}`} aria-label={s.label} aria-current={active === s.id ? 'true' : undefined} className="group flex items-center justify-end gap-3">
          <span className={`text-xs transition ${active === s.id ? 'text-ink opacity-100' : 'text-ink-3 opacity-0 group-hover:opacity-100'}`}>{s.label}</span>
          <span className={`block rounded-full transition-all ${active === s.id ? 'h-6 w-1.5 bg-accent' : 'size-1.5 bg-ink-3 group-hover:bg-ink-2'}`} />
        </a>
      ))}
    </nav>
  )
}

export function Landing() {
  // Slide feel: snap each section into place (only on this page).
  useEffect(() => {
    // Hard snapping on large screens; on phones the slides are taller than the
    // viewport, so only snap when close to a slide edge.
    const html = document.documentElement
    html.style.scrollSnapType = window.matchMedia('(min-width: 1024px) and (min-height: 700px)').matches ? 'y mandatory' : 'y proximity'
    html.style.scrollPaddingTop = '4rem'
    html.style.scrollBehavior = 'smooth'
    return () => {
      html.style.scrollSnapType = ''
      html.style.scrollPaddingTop = ''
      html.style.scrollBehavior = ''
    }
  }, [])

  return (
    <>
      <SlideDots />
      <Hero />
      <Explainer />
      <About />
      <Cta />
    </>
  )
}
