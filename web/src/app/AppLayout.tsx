import { BarChart3, Boxes, ChevronDown, Menu, Plug, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Loading } from '../components/ui'
import { DASHBOARD_ENABLED } from '../lib/api'
import { useSession } from '../lib/session'
import { Logo } from '../site/SiteLayout'

// Exactly three primary destinations. Everything else (keys, usage,
// settings) is reached from the account menu or nested inside a group.
const NAV = [
  { to: '/app/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/app/groups', label: 'Groups', icon: Boxes },
  { to: '/app/platforms', label: 'Connected platforms', icon: Plug },
]

function AccountMenu() {
  const { me, signOut } = useSession()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])
  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="flex max-w-56 items-center gap-2 rounded-md px-2 py-1.5 text-sm text-ink-2 hover:bg-surface-2 hover:text-ink"
      >
        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent-soft text-xs font-semibold text-accent">
          {me?.user.email[0]?.toUpperCase()}
        </span>
        <span className="truncate">{me?.user.email}</span>
        <ChevronDown className="size-4 shrink-0" aria-hidden />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-40 mt-1 w-56 rounded-md border border-line bg-surface py-1 shadow-lg">
          <Link role="menuitem" to="/app/account" onClick={() => setOpen(false)} className="block px-3 py-2 text-sm hover:bg-surface-2">
            Gateway keys & usage
          </Link>
          <Link role="menuitem" to="/app/account#settings" onClick={() => setOpen(false)} className="block px-3 py-2 text-sm hover:bg-surface-2">
            Account settings
          </Link>
          <Link role="menuitem" to="/docs" className="block px-3 py-2 text-sm hover:bg-surface-2">
            Docs
          </Link>
          <button
            role="menuitem"
            className="block w-full px-3 py-2 text-left text-sm hover:bg-surface-2"
            onClick={async () => {
              await signOut()
              navigate('/')
            }}
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  )
}

export function AppLayout() {
  const { me, loading } = useSession()
  const [mobileNav, setMobileNav] = useState(false)
  const location = useLocation()
  useEffect(() => setMobileNav(false), [location.pathname])

  if (!DASHBOARD_ENABLED) return <Navigate to="/signin" replace />
  if (loading) return <Loading />
  if (!me) return <Navigate to="/signin" replace />

  const nav = (
    <nav aria-label="Dashboard" className="space-y-1">
      {NAV.map((n) => (
        <NavLink
          key={n.to}
          to={n.to}
          className={({ isActive }) =>
            `flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium ${isActive ? 'bg-surface-2 text-ink' : 'text-ink-2 hover:bg-surface-2 hover:text-ink'}`
          }
        >
          <n.icon className="size-4" aria-hidden />
          {n.label}
        </NavLink>
      ))}
    </nav>
  )

  return (
    <div className="flex min-h-screen">
      <aside className="hidden w-60 shrink-0 border-r border-line bg-surface md:block">
        <div className="sticky top-0 flex h-screen flex-col gap-6 p-4">
          <Logo />
          {nav}
          <p className="mt-auto text-xs break-all text-ink-3">
            Namespace <code>{me.user.publicId}</code>
          </p>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between gap-2 border-b border-line bg-surface px-4">
          <div className="flex items-center gap-2 md:hidden">
            <button className="rounded-md p-2" onClick={() => setMobileNav(!mobileNav)} aria-label="Toggle navigation" aria-expanded={mobileNav}>
              {mobileNav ? <X className="size-5" /> : <Menu className="size-5" />}
            </button>
            <Logo />
          </div>
          <span className="hidden text-sm text-ink-3 md:block">{me.workspace.name}</span>
          <AccountMenu />
        </header>
        {mobileNav && <div className="border-b border-line bg-surface p-4 md:hidden">{nav}</div>}
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 md:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
