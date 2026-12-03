import { AlertTriangle, Info, Loader2 } from 'lucide-react'
import { useEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import type { BuildStatus, GroupSummary } from '../lib/api'
import { useApi } from '../lib/hooks'

// After onboarding, a group's functions may still be in the making: ark3
// keeps reading the API pages and mapping them in the background. These
// notices say so on the dashboard and on the group's own page.

const POLL_MS = 8000

/** Re-fetch every few seconds while `active`, so functions appear as they're built. */
export function usePollWhile(active: boolean, reload: () => Promise<void>) {
  useEffect(() => {
    if (!active) return
    const t = setInterval(() => void reload(), POLL_MS)
    return () => clearInterval(t)
  }, [active, reload])
}

function Notice({ status, children }: { status: BuildStatus | 'note'; children: React.ReactNode }) {
  const failed = status === 'failed'
  return (
    <div
      role="status"
      className={`mb-6 flex items-start gap-3 rounded-xl border px-4 py-3 text-sm ${failed ? 'border-bad/40 bg-bad/5' : 'border-accent/40 bg-accent-soft'}`}
    >
      {failed ? (
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-bad" aria-hidden />
      ) : status === 'note' ? (
        <Info className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
      ) : (
        <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-accent" aria-hidden />
      )}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}

/** Dashboard-wide: one line per group whose functions are still being created (not shown on that group's own page). */
export function DashboardBuildNotice() {
  const { pathname } = useLocation()
  const { data, reload } = useApi<{ groups: GroupSummary[] }>('/control/groups')
  const building = (data?.groups ?? []).filter((g) => g.build_status === 'building' && !pathname.includes(g.id))
  usePollWhile(building.length > 0, reload)
  if (!building.length) return null
  return (
    <Notice status="building">
      {building.map((g) => (
        <p key={g.id}>
          <strong className="font-medium">Your functions for {g.display_name} are being created.</strong>{' '}
          <span className="text-ink-2">This can take a few minutes; they’ll appear in the group as they’re ready.</span>{' '}
          <Link to={`/app/groups/${g.id}`} className="font-medium text-accent hover:underline">
            View group
          </Link>
        </p>
      ))}
    </Notice>
  )
}

/** On a group's page: its own build status. */
export function GroupBuildNotice({
  status,
  error,
  notes = [],
  functionCount,
}: {
  status: BuildStatus | undefined
  error?: string | null
  notes?: string[]
  functionCount: number
}) {
  if (status === 'building')
    return (
      <Notice status="building">
        <strong className="font-medium">Your functions are being created.</strong>{' '}
        <span className="text-ink-2">
          ark3 is reading your API pages and mapping them in the background.{' '}
          {functionCount ? `${functionCount} ready so far; more will appear here.` : 'They’ll appear here as they’re ready.'}
        </span>
      </Notice>
    )
  if (status === 'failed' && !functionCount)
    return (
      <Notice status="failed">
        <strong className="font-medium">We couldn’t create your functions.</strong>{' '}
        <span className="text-ink-2">{error ?? 'Something went wrong.'} Check your APIs in this group’s Settings, then build again.</span>
        <BuildNotes notes={notes} />
      </Notice>
    )
  if (status === 'ready' && notes.length)
    return (
      <Notice status="note">
        <strong className="font-medium">From the last build</strong>
        <BuildNotes notes={notes} />
      </Notice>
    )
  return null
}

function BuildNotes({ notes }: { notes: string[] }) {
  if (!notes.length) return null
  return (
    <ul className="mt-1.5 list-disc space-y-1 pl-4 text-ink-2">
      {notes.map((n) => (
        <li key={n} className="break-words">
          {n}
        </li>
      ))}
    </ul>
  )
}
