import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { Badge, Button, Code, Empty, ErrorText, Loading, PageHeader, Select } from '../components/ui'
import type { AttemptRow, GroupSummary, TraceRow } from '../lib/api'
import { useCrumbs } from '../lib/chrome'
import { formatMs, timeAgo, useApi } from '../lib/hooks'

// Logs: every call your app made to an ark3 endpoint, newest first, and what came back: the request
// body, the response your app received, and each API ark3 tried on the way.

const PAGE_SIZE = 25

const statusTone = (status: number) => (status < 300 ? 'good' : status < 500 ? 'warn' : 'bad')

export function Logs() {
  useCrumbs([{ label: 'Logs' }])
  const groups = useApi<{ groups: GroupSummary[] }>('/control/groups')
  const [groupId, setGroupId] = useState('')
  const [outcome, setOutcome] = useState('')
  const [cursors, setCursors] = useState<string[]>([''])
  const [open, setOpen] = useState<string | null>(null)
  const page = cursors.length - 1
  const qs = new URLSearchParams({
    limit: String(PAGE_SIZE),
    ...(groupId ? { groupId } : {}),
    ...(outcome ? { outcome } : {}),
    ...(cursors[page] ? { cursor: cursors[page] } : {}),
  })
  const { data, error, loading } = useApi<{ requests: TraceRow[]; nextCursor: string | null }>(`/control/requests?${qs}`)
  const filter = (set: () => void) => {
    set()
    setCursors([''])
    setOpen(null)
  }

  return (
    <>
      <PageHeader title="Logs" description="Every call made to your ark3 endpoints, newest first, and the response that was sent back." />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="w-56">
          <Select aria-label="Group" value={groupId} onChange={(e) => filter(() => setGroupId(e.target.value))}>
            <option value="">All groups</option>
            {groups.data?.groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.display_name}
              </option>
            ))}
          </Select>
        </div>
        <div className="w-44">
          <Select aria-label="Result" value={outcome} onChange={(e) => filter(() => setOutcome(e.target.value))}>
            <option value="">All results</option>
            <option value="success">Successes</option>
            <option value="error">Errors</option>
          </Select>
        </div>
      </div>
      <ErrorText>{error}</ErrorText>
      {loading && !data ? (
        <Loading />
      ) : !data?.requests.length ? (
        <Empty title="No calls yet">Calls your app makes to your endpoints will show up here.</Empty>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
          {data.requests.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => setOpen(open === r.request_id ? null : r.request_id)}
                aria-expanded={open === r.request_id}
                className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-left transition hover:bg-surface-2"
              >
                {open === r.request_id ? <ChevronDown className="size-4 shrink-0 text-ink-3" aria-hidden /> : <ChevronRight className="size-4 shrink-0 text-ink-3" aria-hidden />}
                <Badge tone={statusTone(r.http_status)}>{r.http_status}</Badge>
                <code className="min-w-0 flex-1 basis-56 truncate font-mono text-sm">
                  <span className="text-ink-3">POST </span>/{r.group_slug ?? '…'}/{r.function_slug ?? '…'}
                </code>
                <span className="text-xs text-ink-3">{r.error_code ?? (r.served_by ? `served by ${r.served_by}` : '')}</span>
                <span className="text-xs text-ink-3 tabular-nums">
                  {r.attempt_count} attempt{r.attempt_count === 1 ? '' : 's'}
                  {r.recovered ? ' · recovered' : ''}
                </span>
                <span className="w-16 text-right text-xs text-ink-3 tabular-nums">{formatMs(r.duration_ms)}</span>
                <time dateTime={r.created_at} title={new Date(r.created_at).toLocaleString()} className="w-20 text-right text-xs text-ink-3 tabular-nums">
                  {timeAgo(r.created_at)}
                </time>
              </button>
              {open === r.request_id && <CallDetail requestId={r.request_id} />}
            </li>
          ))}
        </ul>
      )}
      {data && (page > 0 || data.nextCursor) && (
        <nav className="mt-4 flex items-center justify-between gap-3" aria-label="Pages">
          <Button disabled={page === 0 || loading} onClick={() => (setCursors(cursors.slice(0, -1)), setOpen(null))}>
            <ChevronLeft className="size-4" aria-hidden /> Newer
          </Button>
          <span className="text-sm text-ink-3">Page {page + 1}</span>
          <Button disabled={!data.nextCursor || loading} onClick={() => data.nextCursor && (setCursors([...cursors, data.nextCursor]), setOpen(null))}>
            Older <ChevronRight className="size-4" aria-hidden />
          </Button>
        </nav>
      )}
    </>
  )
}

const pretty = (v: unknown) => (v === null || v === undefined ? null : JSON.stringify(v, null, 2))

function CallDetail({ requestId }: { requestId: string }) {
  const { data, loading, error } = useApi<{ trace: { request_body: unknown; response_body: unknown }; attempts: AttemptRow[] }>(`/control/requests/${requestId}`)
  if (loading && !data) return <div className="px-4 pb-4">{<Loading />}</div>
  if (error) return <div className="px-4 pb-4">{<ErrorText>{error}</ErrorText>}</div>
  if (!data) return null
  const req = pretty(data.trace.request_body)
  const res = pretty(data.trace.response_body)
  return (
    <div className="space-y-4 border-t border-line bg-surface-2/40 px-4 py-4">
      <p className="font-mono text-xs text-ink-3">{requestId}</p>
      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <p className="mb-1.5 text-xs font-medium text-ink-2">Request body</p>
          {req ? <Code copy>{req}</Code> : <p className="text-sm text-ink-3">Not recorded (calls from before logs kept bodies).</p>}
        </div>
        <div>
          <p className="mb-1.5 text-xs font-medium text-ink-2">Response</p>
          {res ? <Code copy>{res}</Code> : <p className="text-sm text-ink-3">Not recorded (calls from before logs kept bodies).</p>}
        </div>
      </div>
      <div>
        <p className="mb-1.5 text-xs font-medium text-ink-2">APIs tried</p>
        {data.attempts.length === 0 ? (
          <p className="text-sm text-ink-3">None: the request was answered before any API was called.</p>
        ) : (
          <ol className="space-y-1">
            {data.attempts.map((a) => (
              <li key={a.seq} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                <span className="w-5 text-ink-3 tabular-nums">#{a.seq}</span>
                <Badge tone={a.outcome === 'valid' ? 'good' : 'bad'}>{a.outcome === 'valid' ? 'valid' : a.classification.replace(/_/g, ' ')}</Badge>
                <span className="font-medium">{a.supplier ?? 'removed API'}</span>
                <span className="text-ink-3">{a.endpoint_name}</span>
                <span className="text-ink-3 tabular-nums">{a.http_status ? `HTTP ${a.http_status}` : 'no response'}</span>
                <span className="text-ink-3 tabular-nums">{formatMs(a.duration_ms)}</span>
                {a.detail && <span className="text-ink-3">· {a.detail}</span>}
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  )
}
