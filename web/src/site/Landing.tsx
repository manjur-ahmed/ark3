import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  GitBranch,
  KeyRound,
  Layers,
  ShieldCheck,
  Waypoints,
  XCircle,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { DASHBOARD_ENABLED } from '../lib/api'

const primaryHref = DASHBOARD_ENABLED ? '/signup' : '/signin'
const primaryLabel = DASHBOARD_ENABLED ? 'Get started' : 'Request beta access'

const SLIDES = [
  { id: 'hero', label: 'Home' },
  { id: 'features', label: 'Features' },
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

/** Hero illustration: one stable endpoint, routed to the best API across marketplaces. */
function RouterDiagram() {
  const markets = [
    {
      name: 'RapidAPI',
      soon: false,
      apis: [
        { name: 'API A', score: '0.81', best: false },
        { name: 'API B', score: '0.94', best: true },
      ],
    },
    { name: 'Datalayer', soon: true, apis: [{ name: 'API C', score: '0.77', best: false }] },
    { name: 'Zyla', soon: true, apis: [{ name: 'API D', score: '0.72', best: false }] },
  ]
  return (
    <figure
      className="relative mx-auto w-full max-w-md lg:max-w-none"
      aria-label="Illustration: your app calls one stable ark3 endpoint, which routes to the best-scoring API across RapidAPI, Datalayer and Zyla"
    >
      {/* Your app → stable endpoint (plain card, no window chrome) */}
      <div className="rounded-xl border border-line bg-[#0b1322]">
        <p className="px-4 pt-3 text-[11px] text-ink-3">Your app calls one stable endpoint</p>
        <div className="flex items-center gap-2 px-4 pt-1.5 pb-3 font-mono text-[11px] sm:text-xs">
          <span className="rounded bg-accent/15 px-1.5 py-0.5 font-semibold text-accent">POST</span>
          <span className="truncate text-ink-2">api.ark3.io/usr_123/instagram-apis/get_post</span>
        </div>
      </div>

      {/* ark3 router */}
      <div className="flex justify-center">
        <span className="h-6 w-px bg-accent/60" aria-hidden />
      </div>
      <div className="mx-auto flex w-fit items-center gap-2.5 rounded-full border border-accent/40 bg-accent/10 px-4 py-2 text-sm shadow-lg shadow-accent/20">
        <Waypoints className="size-4 text-accent" aria-hidden />
        <span className="font-medium">ark3 picks the best API right now</span>
      </div>

      {/* Branches to each marketplace */}
      <div className="relative mt-0 grid grid-cols-3 gap-2 sm:gap-3" aria-hidden>
        <span className="absolute top-0 left-1/2 h-4 w-px -translate-x-1/2 bg-accent/60" />
        <span className="absolute top-4 right-[16.66%] left-[16.66%] h-px bg-line" />
        <span className="absolute top-4 left-[16.66%] h-px w-[33.33%] bg-accent/60" />
        {markets.map((m, i) => (
          <div key={m.name} className="flex justify-center pt-4">
            <span className={`h-5 w-px ${i === 0 ? 'bg-accent/60' : 'bg-line'}`} />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        {markets.map((m) => (
          <div key={m.name} className={`rounded-xl border p-2.5 sm:p-3 ${m.apis.some((a) => a.best) ? 'border-accent/40 bg-[#0b1322]' : 'border-line bg-[#0b1322]/70'}`}>
            <div className="flex flex-wrap items-center justify-between gap-1">
              <p className="text-xs font-semibold sm:text-sm">{m.name}</p>
              {m.soon && <span className="text-[9px] tracking-wide text-ink-3 uppercase">soon</span>}
            </div>
            <ul className="mt-2 space-y-1.5">
              {m.apis.map((a) => (
                <li
                  key={a.name}
                  className={`flex items-center justify-between gap-1 rounded-md px-2 py-1.5 text-[10px] sm:text-[11px] ${a.best ? 'bg-accent text-accent-ink' : 'bg-white/[0.03] text-ink-2'}`}
                >
                  <span className="truncate">{a.name}</span>
                  <span className="font-mono tabular-nums">
                    {a.best && <span className="hidden sm:inline">✓ </span>}
                    {a.score}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      {/* Response */}
      <div className="mt-4 rounded-xl border border-line bg-black/30 px-4 py-3 font-mono text-[10.5px] leading-relaxed text-ink-2 sm:text-[11px]">
        <span className="text-good">200</span> {'{'} "data": {'{'} "shortcode": "example123", "like_count": 42 {'}'}, "meta": {'{'} "provider": "api_b" {'}'} {'}'}
      </div>
      <figcaption className="mt-3 text-center text-xs text-ink-3 lg:text-left">Illustration, not live data. Scores combine valid responses, speed and cost.</figcaption>
    </figure>
  )
}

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
          <h1 className="font-display mt-6 text-4xl leading-[1.04] text-balance sm:text-5xl lg:text-6xl">
            OpenRouter for <span className="text-accent">API marketplaces</span>
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-base text-ink-2 lg:mx-0">
            Create a stable endpoint and connect to the best API services available on RapidAPI, Datalayer and Zyla
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3 lg:justify-start">
            <Link to={primaryHref} className="inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-medium text-accent-ink hover:brightness-110">
              {primaryLabel} <ArrowRight className="size-4" aria-hidden />
            </Link>
            <a href="#features" className="inline-flex items-center rounded-full border border-line bg-surface px-5 py-2.5 text-sm font-medium hover:border-accent/60">
              Explore features
            </a>
          </div>
        </div>

        <RouterDiagram />
      </div>
    </Slide>
  )
}

/* ------------------------------------------------------------------ */
/* 2. Features slideshow                                                */
/* ------------------------------------------------------------------ */

interface Feature {
  title: string
  body: string
  visual: ReactNode
}

const FEATURES: Feature[] = [
  {
    title: 'Always be powered by the best API',
    body: 'On API marketplaces, the “best” API keeps changing: providers go into maintenance, slow down or change their responses. ark3 keeps ranking the APIs you subscribe to on valid responses, speed and cost, and sends every request to whichever is best right now.',
    visual: (
      <WindowChrome title="get_post · live ranking">
        <ul className="space-y-2 p-4 text-sm">
          {[
            { name: 'Provider B', note: 'valid 99.4% · 212 ms · $0.001', pill: <Pill tone="accent">#1 · serving</Pill> },
            { name: 'Provider C', note: 'valid 98.1% · 340 ms · $0.002', pill: <Pill tone="good">#2 · ready</Pill> },
            { name: 'Provider A', note: 'under maintenance · demoted', pill: <Pill tone="warn">paused</Pill> },
          ].map((p) => (
            <li key={p.name} className="flex items-center justify-between gap-3 rounded-lg border border-white/5 bg-white/[0.02] px-3 py-2.5">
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
    title: 'A fallback API ready for emergencies',
    body: 'ark3 sample-tests each of your APIs with its usual payload, so a verified backup is standing by. If your main API goes down, requests move to the backup automatically and your service keeps running. Sample tests are opt-in and stay within the limits you set.',
    visual: (
      <WindowChrome title="get_post · fallback">
        <div className="space-y-3 p-4 text-sm">
          <div className="flex items-center gap-3 rounded-lg border border-white/5 bg-white/[0.02] p-3">
            <XCircle className="size-4 shrink-0 text-bad" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="font-medium">Main API · Provider A</p>
              <p className="text-xs text-ink-3">503 Service Unavailable</p>
            </div>
          </div>
          <div className="flex items-center gap-3 rounded-lg border border-accent/30 bg-accent/[0.06] p-3">
            <CheckCircle2 className="size-4 shrink-0 text-good" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="font-medium">Backup · Provider B</p>
              <p className="text-xs text-ink-3">served the request in 212 ms</p>
            </div>
          </div>
          <p className="flex items-center gap-2 px-1 text-xs text-ink-3">
            <span className="pulse-dot size-1.5 rounded-full bg-good" aria-hidden /> Backup last sample-tested 4 min ago · passed
          </p>
        </div>
      </WindowChrome>
    ),
  },
  {
    title: 'Swap APIs without rewriting code',
    body: 'ark3 uses AI to map every API in a group to one standard request and response, which you review before it goes live. Your app calls a single ark3 endpoint, so swapping or adding an API never means rushing out new code. We handle the rest.',
    visual: (
      <div className="space-y-3">
        <WindowChrome title="your-app.ts">
          <pre className="overflow-x-auto p-4 font-mono text-[11px] leading-relaxed text-ink-2">
            {`await fetch('https://api.ark3.io/usr_123/instagram-apis/get_post', {
  method: 'POST',
  headers: { Authorization: \`Bearer \${ARK3_KEY}\` },
  body: JSON.stringify({ shortcode: 'example123' }),
})`}
          </pre>
        </WindowChrome>
        <div className="grid grid-cols-3 gap-2 text-center text-[11px]">
          {['Provider A', 'Provider B', 'Provider C'].map((p) => (
            <div key={p} className="rounded-lg border border-line bg-surface px-2 py-2">
              <p className="font-medium text-ink">{p}</p>
              <p className="text-ink-3">mapped ✓</p>
            </div>
          ))}
        </div>
      </div>
    ),
  },
  {
    title: 'Monitor performance and get alerts',
    body: 'See success rates, latency and fallbacks for every endpoint, and get an alert the moment something changes, like an API slowing down or an endpoint losing its backup.',
    visual: (
      <WindowChrome title="Analytics">
        <div className="space-y-3 p-4">
          <div className="grid grid-cols-3 gap-2 text-center">
            {[
              { k: 'Valid success', v: '99.6%' },
              { k: 'p95 latency', v: '318 ms' },
              { k: 'Recovered', v: '27' },
            ].map((m) => (
              <div key={m.k} className="rounded-lg border border-white/5 bg-white/[0.02] px-2 py-2">
                <p className="text-[10px] text-ink-3">{m.k}</p>
                <p className="text-base font-semibold tabular-nums">{m.v}</p>
              </div>
            ))}
          </div>
          <div className="flex items-start gap-3 rounded-lg border border-warn/40 bg-warn/[0.06] p-3 text-sm">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden />
            <div className="min-w-0">
              <p className="font-medium">get_profile lost its backup</p>
              <p className="text-xs text-ink-3">Provider C is failing sample tests · alert sent</p>
            </div>
          </div>
          <p className="text-[10px] text-ink-3">Illustrative figures.</p>
        </div>
      </WindowChrome>
    ),
  },
]

const AUTO_MS = 7000

function Features() {
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const reduceMotion = useRef(typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const go = useCallback((i: number) => setIndex((i + FEATURES.length) % FEATURES.length), [])
  const [inView, setInView] = useState(false)

  // Only auto-advance while the slide is actually on screen; leaving it
  // resets to the first feature so every visit starts at the beginning.
  useEffect(() => {
    const el = document.getElementById('features')
    if (!el) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        setInView(entry.isIntersecting)
        if (!entry.isIntersecting) setIndex(0)
      },
      { threshold: 0.5 },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!inView || paused || reduceMotion.current) return
    const t = setTimeout(() => go(index + 1), AUTO_MS)
    return () => clearTimeout(t)
  }, [index, paused, inView, go])

  const f = FEATURES[index]
  return (
    <Slide id="features" className="border-y border-line bg-surface/40">
      <div
        className="mx-auto w-full max-w-6xl"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocus={() => setPaused(true)}
        onBlur={() => setPaused(false)}
      >
        <h2 className="font-display text-center text-3xl sm:text-4xl">Features</h2>

        <div
          role="region"
          aria-roledescription="carousel"
          aria-label="Features"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') go(index + 1)
            if (e.key === 'ArrowLeft') go(index - 1)
          }}
          className="relative mt-10 grid items-center gap-10 rounded-3xl border border-line bg-bg/60 p-6 outline-none sm:p-10 lg:grid-cols-2"
        >
          <div key={`t${index}`} className="animate-[fade_400ms_ease-out]" aria-live="polite">
            <h3 className="font-display text-2xl leading-tight sm:text-3xl">{f.title}</h3>
            <p className="mt-4 text-[15px] leading-relaxed text-ink-2">{f.body}</p>
          </div>
          <div key={`v${index}`} className="animate-[fade_400ms_ease-out]">
            {f.visual}
          </div>
        </div>

        <div className="mt-6 flex items-center justify-center gap-4">
          <button onClick={() => go(index - 1)} className="grid size-10 place-items-center rounded-full border border-line hover:border-accent/60" aria-label="Previous feature">
            <ChevronLeft className="size-5" />
          </button>
          <div className="flex items-center gap-2" role="tablist" aria-label="Features">
            {FEATURES.map((x, i) => (
              <button
                key={x.title}
                role="tab"
                aria-selected={i === index}
                aria-label={x.title}
                onClick={() => go(i)}
                className={`h-2 rounded-full transition-all ${i === index ? 'w-8 bg-accent' : 'w-2 bg-ink-3 hover:bg-ink-2'}`}
              />
            ))}
          </div>
          <button onClick={() => go(index + 1)} className="grid size-10 place-items-center rounded-full border border-line hover:border-accent/60" aria-label="Next feature">
            <ChevronRight className="size-5" />
          </button>
        </div>
      </div>
    </Slide>
  )
}

/* ------------------------------------------------------------------ */
/* 3. About us                                                          */
/* ------------------------------------------------------------------ */

const PILLARS = [
  {
    title: 'Your key (BYOK)',
    body: 'Connect the marketplace accounts you already pay for. Every request runs on your own key and plan, and your billing stays with the provider. Your key is encrypted at rest, never logged or shared, and only ever shown masked.',
  },
  {
    title: 'Automate Incident Responses',
    body: 'When an API breaks, ark3 spots it, switches to a tested backup and logs what happened. Our AI maps any replacement API for you, so there’s no additional engineering required.',
  },
  {
    title: 'Multi-platform integration',
    body: 'Bring every marketplace account into one place and ark3 routes each request to the best API available across them. RapidAPI today, with Datalayer and Zyla on the way.',
  },
  {
    title: 'Stable endpoints',
    body: 'One URL per function that never changes, running on proven AWS infrastructure your team already knows and trusts, built to stay up when providers don’t.',
  },
]

function About() {
  return (
    <Slide id="about">
      <div className="mx-auto w-full max-w-6xl">
        <p className="text-sm font-medium text-accent">About us</p>
        <h2 className="font-display mt-5 max-w-4xl text-3xl leading-[1.08] tracking-[-0.04em] sm:text-4xl lg:text-5xl">
          We put one stable endpoint in front of the API marketplaces you already use.{' '}
          <span className="text-ink-3">Providers come and go. Your app stays up.</span>
        </h2>
        <div className="mt-12 grid gap-10 sm:grid-cols-2 lg:mt-16 lg:grid-cols-4 lg:gap-12">
          {PILLARS.map((p) => (
            <div key={p.title} className="border-t border-line pt-6">
              <h3 className="text-lg font-semibold tracking-tight">{p.title}</h3>
              <p className="mt-3 text-[15px] leading-relaxed text-ink-3">{p.body}</p>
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
          <h2 className="font-display mx-auto max-w-3xl text-3xl leading-[1.08] text-balance sm:text-5xl">One router to rule them all</h2>
          <p className="mx-auto mt-4 max-w-xl text-base text-ink-2">Starting from $10/month. Cancel anytime.</p>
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
  // Nav links like /#features: scroll to that slide on arrival or hash change.
  const { hash } = useLocation()
  useEffect(() => {
    if (!hash) return
    const el = document.getElementById(hash.slice(1))
    if (el) requestAnimationFrame(() => el.scrollIntoView({ behavior: 'smooth' }))
  }, [hash])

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
      <Features />
      <About />
      <Cta />
    </>
  )
}
