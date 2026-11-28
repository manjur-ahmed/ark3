import { Menu, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { DASHBOARD_ENABLED } from '../lib/api'
import { useSession } from '../lib/session'

export function Logo() {
  return (
    <Link to="/" className="flex items-center gap-2 font-semibold tracking-tight" aria-label="ark3 home">
      <svg viewBox="0 0 32 32" className="size-7" aria-hidden>
        <rect width="32" height="32" rx="7" fill="var(--ink)" />
        <path d="M8 22 16 8l8 14" fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M11.5 17h9" stroke="var(--bg)" strokeWidth="3" strokeLinecap="round" />
      </svg>
      <span className="text-lg">ark3</span>
    </Link>
  )
}

// Header: Home, Features, Resources (blog), plus Docs and sign-in buttons.
// Footer: every page, grouped.
const FOOTER_GROUPS = [
  {
    title: 'Product',
    links: [
      { to: '/#features', label: 'Features' },
      { to: '/pricing', label: 'Pricing' },
      { to: '/docs', label: 'Docs' },
    ],
  },
  {
    title: 'Company',
    links: [
      { to: '/resources', label: 'Resources' },
      { to: '/security', label: 'Security' },
      { to: '/status', label: 'Status' },
    ],
  },
]

const navLinkClass = (active: boolean) => `rounded-md px-3 py-2 text-sm ${active ? 'text-ink' : 'text-ink-2 hover:text-ink'}`

export function SiteLayout() {
  const { me } = useSession()
  const [open, setOpen] = useState(false)
  const location = useLocation()
  useEffect(() => {
    setOpen(false)
    // Hash links (/#features) are scrolled by the landing page itself.
    if (!location.hash) window.scrollTo(0, 0)
  }, [location.pathname, location.hash])

  const onHome = location.pathname === '/'
  const docsButton = (
    <Link to="/docs" className="rounded-full border border-line px-4 py-1.5 text-sm font-medium text-ink-2 hover:border-accent/60 hover:text-ink">
      Docs
    </Link>
  )
  const cta = me ? (
    <Link to="/app" className="rounded-full border border-line bg-surface-2 px-4 py-1.5 text-sm font-medium hover:border-accent/60">
      Dashboard
    </Link>
  ) : (
    <Link to="/signin" className="rounded-full border border-line bg-surface-2 px-4 py-1.5 text-sm font-medium hover:border-accent/60">
      {DASHBOARD_ENABLED ? 'Sign in' : 'Login'}
    </Link>
  )

  return (
    <div className="theme-brand flex min-h-screen flex-col">
      <div className="snap-start px-3 pt-3">
        <Link to="/docs" className="block rounded-lg border border-line bg-surface px-4 py-2 text-center text-xs text-ink-2 hover:text-ink sm:text-sm">
          <span className="pulse-dot mr-2 inline-block size-1.5 rounded-full bg-accent align-middle" aria-hidden />
          Private beta: route the data APIs you already subscribe to. <span className="text-accent">Read the docs →</span>
        </Link>
      </div>
      <header className="sticky top-0 z-30 bg-bg/85 backdrop-blur">
        <div className="mx-auto grid h-16 max-w-6xl grid-cols-[1fr_auto] items-center gap-4 px-4 md:grid-cols-[1fr_auto_1fr]">
          <Logo />
          <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
            <NavLink to="/" end className={({ isActive }) => navLinkClass(isActive && !location.hash)}>
              Home
            </NavLink>
            <Link to="/#features" className={navLinkClass(onHome && location.hash === '#features')}>
              Features
            </Link>
            <NavLink to="/resources" className={({ isActive }) => navLinkClass(isActive)}>
              Resources
            </NavLink>
          </nav>
          <div className="hidden items-center justify-end gap-2 md:flex">
            {docsButton}
            {cta}
          </div>
          <button className="justify-self-end rounded-md p-2 md:hidden" onClick={() => setOpen(!open)} aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open}>
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>
        {open && (
          <nav className="border-t border-line px-4 py-3 md:hidden" aria-label="Main">
            <Link to="/" className="block rounded-md px-2 py-2 text-sm text-ink-2">
              Home
            </Link>
            <Link to="/#features" onClick={() => setOpen(false)} className="block rounded-md px-2 py-2 text-sm text-ink-2">
              Features
            </Link>
            <Link to="/resources" className="block rounded-md px-2 py-2 text-sm text-ink-2">
              Resources
            </Link>
            <div className="mt-3 flex gap-2">
              {docsButton}
              {cta}
            </div>
          </nav>
        )}
      </header>
      <main className="flex-1">
        <Outlet />
      </main>
      <footer className="snap-end border-t border-line">
        <div className="mx-auto grid max-w-6xl gap-6 px-4 py-10 text-sm text-ink-2 sm:grid-cols-[1fr_auto]">
          <div className="space-y-2">
            <Logo />
            <p className="max-w-md text-ink-3">
              Routing and failover for the data APIs you already subscribe to. Your keys, your subscriptions, your upstream bill. We never sell or
              resell API access.
            </p>
          </div>
          <div className="flex flex-wrap gap-x-16 gap-y-8">
            {FOOTER_GROUPS.map((g) => (
              <div key={g.title}>
                <p className="text-xs font-medium tracking-wide text-ink-3 uppercase">{g.title}</p>
                <ul className="mt-3 space-y-2">
                  {g.links.map((l) => (
                    <li key={l.to}>
                      <Link to={l.to} className="hover:text-ink">
                        {l.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <p className="text-xs text-ink-3 sm:col-span-2">© {new Date().getFullYear()} ark3. Not affiliated with any API marketplace or data provider.</p>
        </div>
      </footer>
    </div>
  )
}

export function Prose({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-3xl px-4 py-12 [&_h1]:font-display [&_h1]:text-5xl [&_h2]:mt-10 [&_h2]:text-xl [&_h2]:font-semibold [&_h3]:mt-6 [&_h3]:font-semibold [&_li]:mt-1 [&_p]:mt-3 [&_p]:leading-relaxed [&_p]:text-ink-2 [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:text-ink-2">
      {children}
    </div>
  )
}
