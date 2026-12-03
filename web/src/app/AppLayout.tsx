import { BarChart3, Boxes, ChevronRight, ChevronsUpDown, History, KeyRound, LogOut, Menu, PanelLeft, Plug, ScrollText, Settings, X } from 'lucide-react'
import { Fragment, useEffect, useRef, useState } from 'react'
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Loading } from '../components/ui'
import { DashboardBuildNotice } from './BuildNotice'
import { DASHBOARD_ENABLED } from '../lib/api'
import { ChromeProvider, useChrome } from '../lib/chrome'
import { useSession } from '../lib/session'

// The primary destinations. Keys, usage and settings live in the workspace
// menu; everything else is nested inside a group.
const NAV = [
  { to: '/app/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/app/groups', label: 'Groups', icon: Boxes },
  { to: '/app/logs', label: 'Logs', icon: ScrollText },
  { to: '/app/platforms', label: 'Connected platforms', icon: Plug },
]

function WorkspaceMenu() {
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
    <div className="relative min-w-0 flex-1" ref={ref}>
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="flex w-full min-w-0 items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-white/5"
      >
        <svg viewBox="0 0 32 32" className="size-7 shrink-0" aria-hidden>
          <rect width="32" height="32" rx="8" fill="var(--accent)" />
          <path d="M8 22 16 8l8 14" fill="none" stroke="var(--accent-ink)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M11.5 17h9" stroke="var(--accent-ink)" strokeWidth="3" strokeLinecap="round" />
        </svg>
        <span className="min-w-0 flex-1 truncate text-sm font-semibold">{me?.workspace.name}</span>
        <ChevronsUpDown className="size-4 shrink-0 text-ink-3" aria-hidden />
      </button>
      {open && (
        <div role="menu" className="absolute left-0 z-40 mt-1 w-64 rounded-lg border border-line bg-surface p-1 shadow-xl shadow-black/40">
          <p className="truncate px-3 py-2 text-xs text-ink-3">{me?.user.email}</p>
          <Link role="menuitem" to="/app/account" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-surface-2">
            <KeyRound className="size-4 text-ink-3" aria-hidden /> Gateway keys & usage
          </Link>
          <Link role="menuitem" to="/app/account#settings" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-surface-2">
            <Settings className="size-4 text-ink-3" aria-hidden /> Account settings
          </Link>
          <Link role="menuitem" to="/app/activity" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-surface-2">
            <History className="size-4 text-ink-3" aria-hidden /> Activity
          </Link>
          <button
            role="menuitem"
            className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-surface-2"
            onClick={async () => {
              await signOut()
              navigate('/')
            }}
          >
            <LogOut className="size-4 text-ink-3" aria-hidden /> Sign out
          </button>
        </div>
      )}
    </div>
  )
}

/** The header icon for the current page: the sidebar section's icon, or the account menu's for Account. */
function pageIcon(pathname: string) {
  if (pathname.startsWith('/app/account')) return KeyRound
  if (pathname.startsWith('/app/activity')) return History
  return NAV.find((n) => pathname.startsWith(n.to))?.icon ?? Boxes
}

function Topbar({ onToggleNav, navOpen }: { onToggleNav: () => void; navOpen: boolean }) {
  const { crumbs, setActionsEl } = useChrome()
  const Icon = pageIcon(useLocation().pathname)
  return (
    <header className="flex min-h-14 items-center gap-3 border-b border-line px-4 py-2 md:px-5">
      <button className="rounded-md p-1.5 text-ink-2 hover:bg-surface-2 md:hidden" onClick={onToggleNav} aria-label="Toggle navigation" aria-expanded={navOpen}>
        {navOpen ? <X className="size-5" /> : <Menu className="size-5" />}
      </button>
      <span className="hidden size-7 shrink-0 place-items-center rounded-md bg-accent-soft text-accent sm:grid" aria-hidden>
        <Icon className="size-4" />
      </span>
      <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
        <ol className="flex min-w-0 items-center gap-1.5 text-sm">
          {crumbs.map((c, i) => (
            <Fragment key={i}>
              {i > 0 && <ChevronRight className="size-3.5 shrink-0 text-ink-3" aria-hidden />}
              <li className={`truncate ${i === crumbs.length - 1 ? 'text-ink' : 'text-ink-3'}`}>
                {c.to && i < crumbs.length - 1 ? (
                  <Link to={c.to} className="hover:text-ink">
                    {c.label}
                  </Link>
                ) : (
                  c.label
                )}
              </li>
            </Fragment>
          ))}
        </ol>
      </nav>
      <div ref={setActionsEl} className="flex shrink-0 items-center gap-2" />
    </header>
  )
}

export function AppLayout() {
  return (
    <ChromeProvider>
      <Shell />
    </ChromeProvider>
  )
}

function Shell() {
  const { me, loading } = useSession()
  const [mobileNav, setMobileNav] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const location = useLocation()
  useEffect(() => setMobileNav(false), [location.pathname])

  if (!DASHBOARD_ENABLED) return <Navigate to="/signin" replace />
  if (loading)
    return (
      <div className="theme-brand min-h-screen p-8">
        <Loading />
      </div>
    )
  if (!me) return <Navigate to="/signin" replace />

  const nav = (
    <nav aria-label="Dashboard" className="space-y-0.5">
      {NAV.map((n) => (
        <NavLink
          key={n.to}
          to={n.to}
          className={({ isActive }) =>
            `flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm ${isActive ? 'bg-white/[0.06] text-ink' : 'text-ink-2 hover:bg-white/[0.04] hover:text-ink'}`
          }
        >
          <n.icon className="size-4" aria-hidden />
          {n.label}
        </NavLink>
      ))}
    </nav>
  )

  return (
    <div className="theme-brand flex min-h-screen">
      {/* Sidebar sits directly on the app background */}
      {!collapsed && (
        <aside className="hidden w-60 shrink-0 md:block">
          <div className="sticky top-0 flex h-screen flex-col gap-5 p-3 pt-4">
            <div className="flex items-center gap-1">
              <WorkspaceMenu />
              <button className="rounded-md p-1.5 text-ink-3 hover:bg-white/5 hover:text-ink" onClick={() => setCollapsed(true)} aria-label="Collapse sidebar">
                <PanelLeft className="size-4" />
              </button>
            </div>
            {nav}
            <div className="mt-auto inline-flex w-fit max-w-full items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink-2">
              <span className="pulse-dot size-1.5 shrink-0 rounded-full bg-accent" aria-hidden />
              <span className="truncate">
                Namespace <code className="text-ink">{me.user.publicId}</code>
              </span>
            </div>
          </div>
        </aside>
      )}

      {/* Floating main panel */}
      <div className="flex min-w-0 flex-1 flex-col p-0 md:p-2 md:pl-0">
        <div className="flex min-h-screen flex-1 flex-col bg-surface md:min-h-0 md:rounded-xl md:border md:border-line">
          {collapsed && (
            <button className="m-2 mb-0 hidden w-fit items-center gap-2 rounded-md px-2 py-1 text-xs text-ink-3 hover:text-ink md:flex" onClick={() => setCollapsed(false)}>
              <PanelLeft className="size-4" /> Show sidebar
            </button>
          )}
          <Topbar onToggleNav={() => setMobileNav(!mobileNav)} navOpen={mobileNav} />
          {mobileNav && (
            <div className="space-y-3 border-b border-line p-3 md:hidden">
              <WorkspaceMenu />
              {nav}
            </div>
          )}
          <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 md:px-8 md:py-10">
            <DashboardBuildNotice />
            <Outlet />
          </main>
        </div>
      </div>
    </div>
  )
}
