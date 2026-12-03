import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, Empty, ErrorText, Loading, PageHeader, Select } from '../components/ui'
import { useCrumbs } from '../lib/chrome'
import { timeAgo, useApi } from '../lib/hooks'

// Account activity: changes made in the workspace (groups, functions, keys, builds), newest first,
// a page at a time. Calls to the endpoints themselves are on the Logs page.

interface AuditEvent {
  id: string
  action: string
  target: string | null
  target_name: string | null
  group_id: string | null
  detail: Record<string, unknown>
  created_at: string
  actor: string | null
}

const PAGE_SIZE = 25

const TYPES: Array<[string, string]> = [
  ['', 'All activity'],
  ['group', 'Groups'],
  ['function', 'Functions'],
  ['build', 'Builds'],
  ['key', 'API keys'],
  ['connection', 'Platform keys'],
]

/** What happened, in words. Unknown actions fall back to their code. */
const LABELS: Record<string, string> = {
  'group.created': 'Created group',
  'group.updated': 'Updated group settings',
  'group.deleted': 'Deleted group',
  'group.source_added': 'Connected an API to group',
  'group.source_removed': 'Disconnected an API from group',
  'function.published': 'Published function',
  'function.unpublished': 'Unpublished function',
  'function.updated': 'Updated function',
  'function.rolled_back': 'Rolled back function',
  'function.sampled': 'Sample-tested function',
  'key.created': 'Created API key',
  'key.revoked': 'Revoked API key',
  'connection.created': 'Added platform key',
  'connection.revoked': 'Removed platform key',
  'connection.refreshed': 'Refreshed platform key',
  'connection.invalidated': 'Platform rejected key',
  'endpoint.imported': 'Imported an API endpoint',
  'endpoint.removed': 'Removed an API endpoint',
  'endpoint.normalised': 'Mapped an API endpoint',
  'endpoint.sample_call': 'Made a sample call',
  'quickstart.imported': 'Read API pages',
  'quickstart.designed': 'Built functions',
}

/** A short summary of the event's details, for the ones where it helps. */
function summary(e: AuditEvent): string | null {
  const d = e.detail ?? {}
  if (e.action === 'function.sampled' && typeof d.total === 'number') return `${String(d.passed)} of ${d.total} sources working`
  if (e.action === 'quickstart.designed' && typeof d.functions === 'number') return `${d.functions} function${d.functions === 1 ? '' : 's'}`
  if (e.action === 'quickstart.imported' && typeof d.apis === 'number')
    return `${d.apis} API${d.apis === 1 ? '' : 's'} read${d.errors ? `, ${String(d.errors)} failed` : ''}`
  if (e.action === 'group.updated' && d.sampling !== undefined) return `Sampling ${d.sampling ? 'on' : 'off'}`
  return null
}

export function Activity() {
  useCrumbs([{ label: 'Activity' }])
  const [type, setType] = useState('')
  // cursors[i] opens page i (page 0 has none), so going back is just a step down the list.
  const [cursors, setCursors] = useState<string[]>([''])
  const page = cursors.length - 1
  const qs = new URLSearchParams({
    limit: String(PAGE_SIZE),
    ...(type ? { type } : {}),
    ...(cursors[page] ? { cursor: cursors[page] } : {}),
  })
  const { data, error, loading } = useApi<{
    events: AuditEvent[]
    nextCursor: string | null
  }>(`/control/audit?${qs}`)

  return (
    <>
      <PageHeader title="Activity" description="Changes made in your workspace, newest first. Calls to your endpoints are in Logs." />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="w-48">
          <Select
            aria-label="Activity type"
            value={type}
            onChange={(e) => {
              setType(e.target.value)
              setCursors([''])
            }}
          >
            {TYPES.map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </Select>
        </div>
      </div>
      <ErrorText>{error}</ErrorText>
      {loading && !data ? (
        <Loading />
      ) : !data?.events.length ? (
        <Empty title="No activity yet">Changes to your groups, functions and keys will show up here.</Empty>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
          {data.events.map((e) => {
            const what = LABELS[e.action] ?? e.action
            const name = e.target_name
            const link =
              e.action.startsWith('function.') && e.group_id && e.target
                ? `/app/groups/${e.group_id}/functions/${e.target}`
                : e.action.startsWith('group.') && e.group_id && e.action !== 'group.deleted'
                  ? `/app/groups/${e.group_id}`
                  : null
            const extra = summary(e)
            return (
              <li key={e.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-4 py-3">
                <div className="min-w-0 flex-1 basis-72 text-sm">
                  <span>{what}</span>
                  {name && (
                    <>
                      {' '}
                      {link ? (
                        <Link to={link} className="font-medium hover:underline">
                          {name}
                        </Link>
                      ) : (
                        <span className="font-medium">{name}</span>
                      )}
                    </>
                  )}
                  {extra && <span className="text-ink-3"> · {extra}</span>}
                </div>
                <span className="text-xs text-ink-3">{e.actor ?? 'ark3'}</span>
                <time
                  dateTime={e.created_at}
                  title={new Date(e.created_at).toLocaleString()}
                  className="w-24 text-right text-xs text-ink-3 tabular-nums"
                >
                  {timeAgo(e.created_at)}
                </time>
              </li>
            )
          })}
        </ul>
      )}
      {data && (page > 0 || data.nextCursor) && (
        <nav className="mt-4 flex items-center justify-between gap-3" aria-label="Pages">
          <Button disabled={page === 0 || loading} onClick={() => setCursors(cursors.slice(0, -1))}>
            <ChevronLeft className="size-4" aria-hidden /> Newer
          </Button>
          <span className="text-sm text-ink-3">Page {page + 1}</span>
          <Button disabled={!data.nextCursor || loading} onClick={() => data.nextCursor && setCursors([...cursors, data.nextCursor])}>
            Older <ChevronRight className="size-4" aria-hidden />
          </Button>
        </nav>
      )}
    </>
  )
}
