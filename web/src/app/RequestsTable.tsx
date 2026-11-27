import { ChevronDown, ChevronRight } from 'lucide-react'
import { Fragment, useState } from 'react'
import { Badge, Button, Empty, Loading } from '../components/ui'
import { api, type AttemptRow, type TraceRow } from '../lib/api'
import { formatMicros, formatMs, timeAgo, useApi } from '../lib/hooks'

function Attempts({ requestId }: { requestId: string }) {
  const { data, loading } = useApi<{ attempts: AttemptRow[] }>(`/control/requests/${requestId}`)
  if (loading && !data) return <Loading />
  if (!data?.attempts.length) return <p className="text-sm text-ink-3">No upstream attempts were made for this request.</p>
  return (
    <ol className="space-y-1">
      {data.attempts.map((a) => (
        <li key={a.seq} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <span className="w-5 text-ink-3 tabular-nums">#{a.seq}</span>
          <Badge tone={a.outcome === 'valid' ? 'good' : 'bad'}>{a.outcome === 'valid' ? '✓' : '✕'} {a.classification}</Badge>
          <span className="font-medium">{a.supplier ?? 'removed endpoint'}</span>
          <span className="text-ink-3">{a.endpoint_name}</span>
          <span className="text-ink-3 tabular-nums">{a.http_status ? `HTTP ${a.http_status}` : 'no response'}</span>
          <span className="text-ink-3 tabular-nums">{formatMs(a.duration_ms)}</span>
          <span className="text-ink-3">cost {formatMicros(a.cost_micros)}</span>
          {a.detail && <span className="text-ink-3">· {a.detail}</span>}
        </li>
      ))}
    </ol>
  )
}

export function RequestsTable({ query, showGroup = false }: { query: string; showGroup?: boolean }) {
  const [open, setOpen] = useState<string | null>(null)
  const [extra, setExtra] = useState<TraceRow[]>([])
  const [cursor, setCursor] = useState<string | null | undefined>(undefined)
  const { data, loading, reload } = useApi<{ requests: TraceRow[]; nextCursor: string | null }>(`/control/requests?${query}`)
  const rows = [...(data?.requests ?? []), ...extra]
  const next = cursor === undefined ? data?.nextCursor : cursor

  if (loading && !data) return <Loading />
  if (!rows.length) return <Empty title="No requests yet" />
  return (
    <div className="space-y-3">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-ink-3">
            <tr>
              <th className="w-6" />
              <th className="py-2 pr-3 font-medium">Status</th>
              {showGroup && <th className="py-2 pr-3 font-medium">Group</th>}
              <th className="py-2 pr-3 font-medium">Function</th>
              <th className="py-2 pr-3 font-medium">Served by</th>
              <th className="py-2 pr-3 text-right font-medium">Attempts</th>
              <th className="py-2 pr-3 text-right font-medium">Duration</th>
              <th className="py-2 text-right font-medium">When</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <Fragment key={r.id}>
                <tr className="cursor-pointer border-t border-line hover:bg-surface-2" onClick={() => setOpen(open === r.request_id ? null : r.request_id)}>
                  <td className="py-2">
                    <button aria-label={open === r.request_id ? 'Hide attempts' : 'Show attempts'} aria-expanded={open === r.request_id}>
                      {open === r.request_id ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                    </button>
                  </td>
                  <td className="py-2 pr-3">
                    <Badge tone={r.outcome === 'success' ? (r.recovered ? 'warn' : 'good') : 'bad'}>
                      {r.http_status} {r.outcome === 'success' ? (r.recovered ? 'recovered' : 'ok') : r.error_code}
                    </Badge>
                  </td>
                  {showGroup && <td className="py-2 pr-3">{r.group_name}</td>}
                  <td className="py-2 pr-3">
                    <code className="text-xs">{r.function_slug}</code>
                  </td>
                  <td className="py-2 pr-3 text-ink-2">{r.served_by ?? '—'}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{r.attempt_count}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{formatMs(r.duration_ms)}</td>
                  <td className="py-2 text-right whitespace-nowrap text-ink-3">{timeAgo(r.created_at)}</td>
                </tr>
                {open === r.request_id && (
                  <tr className="bg-surface-2">
                    <td />
                    <td colSpan={showGroup ? 7 : 6} className="py-3 pr-3">
                      <p className="mb-2 text-xs text-ink-3">
                        <code>{r.request_id}</code>
                      </p>
                      <Attempts requestId={r.request_id} />
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex gap-2">
        {next && (
          <Button
            onClick={async () => {
              const page = await api.get<{ requests: TraceRow[]; nextCursor: string | null }>(`/control/requests?${query}&cursor=${next}`)
              setExtra((e) => [...e, ...page.requests])
              setCursor(page.nextCursor)
            }}
          >
            Load more
          </Button>
        )}
        <Button
          variant="ghost"
          onClick={() => {
            setExtra([])
            setCursor(undefined)
            void reload()
          }}
        >
          Refresh
        </Button>
      </div>
    </div>
  )
}
