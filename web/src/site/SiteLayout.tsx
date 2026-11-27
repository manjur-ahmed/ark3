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

const NAV = [
  { to: '/docs', label: 'Docs' },
  { to: '/pricing', label: 'Pricing' },
  { to: '/security', label: 'Security' },
  { to: '/status', label: 'Status' },
]

export function SiteLayout() {
  const { me } = useSession()
  const [open, setOpen] = useState(false)
  const location = useLocation()
  useEffect(() => {
    setOpen(false)
    window.scrollTo(0, 0)
  }, [location.pathname])

  const cta = me ? (
    <Link to="/app" className="rounded-md bg-accent px-3 py-2 text-sm font-medium text-accent-ink hover:opacity-90">
      Dashboard
    </Link>
  ) : (
    <>
      <Link to="/signin" className="rounded-md px-3 py-2 text-sm font-medium text-ink-2 hover:text-ink">
        Sign in
      </Link>
      <Link to={DASHBOARD_ENABLED ? '/signup' : '/signin'} className="rounded-md bg-accent px-3 py-2 text-sm font-medium text-accent-ink hover:opacity-90">
        {DASHBOARD_ENABLED ? 'Get started' : 'Join the beta'}
      </Link>
    </>
  )

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-line bg-bg/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4">
          <Logo />
          <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
            {NAV.map((n) => (
              <NavLink key={n.to} to={n.to} className={({ isActive }) => `rounded-md px-3 py-2 text-sm ${isActive ? 'text-ink' : 'text-ink-2 hover:text-ink'}`}>
                {n.label}
              </NavLink>
            ))}
          </nav>
          <div className="hidden items-center gap-1 md:flex">{cta}</div>
          <button className="rounded-md p-2 md:hidden" onClick={() => setOpen(!open)} aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open}>
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>
        {open && (
          <nav className="border-t border-line px-4 py-3 md:hidden" aria-label="Main">
            {NAV.map((n) => (
              <Link key={n.to} to={n.to} className="block rounded-md px-2 py-2 text-sm text-ink-2">
                {n.label}
              </Link>
            ))}
            <div className="mt-2 flex gap-2">{cta}</div>
          </nav>
        )}
      </header>
      <main className="flex-1">
        <Outlet />
      </main>
      <footer className="border-t border-line">
        <div className="mx-auto grid max-w-6xl gap-6 px-4 py-10 text-sm text-ink-2 sm:grid-cols-[1fr_auto]">
          <div className="space-y-2">
            <Logo />
            <p className="max-w-md text-ink-3">
              Routing and failover for the data APIs you already subscribe to. Your keys, your subscriptions, your upstream bill. We never sell or
              resell API access.
            </p>
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            {NAV.map((n) => (
              <Link key={n.to} to={n.to} className="hover:text-ink">
                {n.label}
              </Link>
            ))}
            <Link to="/signin" className="hover:text-ink">
              Sign in
            </Link>
          </div>
          <p className="text-xs text-ink-3 sm:col-span-2">© {new Date().getFullYear()} ark3. Not affiliated with any API marketplace or data provider.</p>
        </div>
      </footer>
    </div>
  )
}

export function Prose({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-3xl px-4 py-12 [&_h1]:text-3xl [&_h1]:font-semibold [&_h1]:tracking-tight [&_h2]:mt-10 [&_h2]:text-xl [&_h2]:font-semibold [&_h3]:mt-6 [&_h3]:font-semibold [&_li]:mt-1 [&_p]:mt-3 [&_p]:leading-relaxed [&_p]:text-ink-2 [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:text-ink-2">
      {children}
    </div>
  )
}
