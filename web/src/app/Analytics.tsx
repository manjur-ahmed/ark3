import { useState } from 'react'
import { Link } from 'react-router-dom'
import { BarChart } from '../components/BarChart'
import { Card, Empty, ErrorText, Loading, PageHeader, Select, Stat } from '../components/ui'
import type { GroupSummary } from '../lib/api'
import { formatMicros, formatMs, formatPct, useApi } from '../lib/hooks'
import { useCrumbs } from '../lib/chrome'

interface AnalyticsData {
  bucket: 'hour' | 'day'
  summary: {
    logical_requests: number
    valid_successes: number
    valid_success_rate: number | null
    recovered: number
    upstream_attempts: number
    p95_ms: number | null
    estimated_cost_micros: string | null
    unknown_cost_requests: number
  }
  series: Array<{ bucket: string; requests: number; successes: number; recovered: number; attempts: number; p95_ms: number | null }>
  groups: Array<{ id: string; display_name: string; slug: string; requests: number; success_rate: number | null; recovered: number; p95_ms: number | null }>
  errors: Array<{ error_code: string; n: number }>
  attemptClasses: Array<{ classification: string; n: number }>
}

/** Fill empty buckets so the time axis is continuous. */
function fill(series: AnalyticsData['series'], bucket: 'hour' | 'day', range: string) {
  const count = range === '24h' ? 24 : range === '7d' ? 7 : 30
  const stepMs = bucket === 'hour' ? 3_600_000 : 86_400_000
  const now = new Date()
  const end = bucket === 'hour' ? new Date(Math.floor(now.getTime() / stepMs) * stepMs) : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  const byKey = new Map(series.map((s) => [new Date(s.bucket).getTime(), s]))
  return Array.from({ length: count }, (_, i) => {
    const t = end.getTime() - (count - 1 - i) * stepMs
    const d = new Date(t)
    return {
      t,
      label: bucket === 'hour' ? `${String(d.getHours()).padStart(2, '0')}:00` : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }),
      row: byKey.get(t),
    }
  })
}

export function Analytics() {
  useCrumbs([{ label: 'Analytics' }])
  const [range, setRange] = useState<'24h' | '7d' | '30d'>('24h')
  const [groupId, setGroupId] = useState('')
  const groups = useApi<{ groups: GroupSummary[] }>('/control/groups')
  const q = new URLSearchParams({ range, ...(groupId ? { groupId } : {}) })
  const { data, error, loading } = useApi<AnalyticsData>(`/control/analytics?${q}`)

  const buckets = data ? fill(data.series, data.bucket, range) : []
  const s = data?.summary

  return (
    <>
      <PageHeader title="Analytics" description="Logical requests are calls to your group functions; upstream attempts are what those calls cost at your providers." />
      <div className="mb-6 flex flex-wrap gap-3">
        <div className="w-full sm:w-48">
          <Select aria-label="Time range" value={range} onChange={(e) => setRange(e.target.value as typeof range)}>
            <option value="24h">Last 24 hours</option>
            <option value="7d">Last 7 days</option>
            <option value="30d">Last 30 days</option>
          </Select>
        </div>
        <div className="w-full sm:w-64">
        <Select aria-label="Group" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
          <option value="">All groups</option>
          {groups.data?.groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.display_name}
            </option>
          ))}
        </Select>
        </div>
      </div>
      <ErrorText>{error}</ErrorText>
      {loading && !data ? (
        <Loading />
      ) : s && s.logical_requests === 0 ? (
        <Empty title="No requests in this period">
          Publish a function in a <Link className="text-accent underline" to="/app/groups">group</Link> and call it, or use its Test button.
        </Empty>
      ) : s ? (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Stat label="Logical requests" value={s.logical_requests.toLocaleString()} />
            <Stat label="Valid success rate" value={formatPct(s.valid_success_rate)} sub="contract-valid responses" />
            <Stat label="p95 latency" value={formatMs(s.p95_ms)} sub="end-to-end, incl. fallback" />
            <Stat label="Recovered" value={s.recovered.toLocaleString()} sub="succeeded after a failed attempt" />
            <Stat
              label="Upstream attempts"
              value={s.upstream_attempts.toLocaleString()}
              sub={`est. upstream ${formatMicros(s.estimated_cost_micros)}${s.unknown_cost_requests ? ` (+${s.unknown_cost_requests} unknown)` : ''}`}
            />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Logical requests">
              <BarChart
                ariaLabel="Logical requests over time"
                data={buckets.map((b) => ({
                  label: b.label,
                  value: b.row?.requests ?? 0,
                  detail: b.row ? `${b.row.successes} valid · ${b.row.recovered} recovered · ${b.row.attempts} attempts` : undefined,
                }))}
              />
            </Card>
            <Card title="p95 latency">
              <BarChart ariaLabel="p95 latency over time" format={(v) => formatMs(v)} data={buckets.map((b) => ({ label: b.label, value: b.row?.p95_ms ?? null }))} />
            </Card>
          </div>
          <Card title="By group">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-ink-3">
                  <tr>
                    <th className="py-2 pr-4 font-medium">Group</th>
                    <th className="py-2 pr-4 text-right font-medium">Requests</th>
                    <th className="py-2 pr-4 text-right font-medium">Valid success</th>
                    <th className="py-2 pr-4 text-right font-medium">Recovered</th>
                    <th className="py-2 text-right font-medium">p95</th>
                  </tr>
                </thead>
                <tbody>
                  {data!.groups.map((g) => (
                    <tr key={g.id} className="border-t border-line">
                      <td className="py-2 pr-4">
                        <Link to={`/app/groups/${g.id}`} className="font-medium hover:underline">
                          {g.display_name}
                        </Link>
                      </td>
                      <td className="py-2 pr-4 text-right tabular-nums">{g.requests}</td>
                      <td className="py-2 pr-4 text-right tabular-nums">{formatPct(g.success_rate)}</td>
                      <td className="py-2 pr-4 text-right tabular-nums">{g.recovered}</td>
                      <td className="py-2 text-right tabular-nums">{formatMs(g.p95_ms)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          <div className="grid gap-4 md:grid-cols-2">
            <Card title="Errors returned to your app">
              {data!.errors.length === 0 ? (
                <p className="text-sm text-ink-3">None in this period.</p>
              ) : (
                <ul className="space-y-1 text-sm">
                  {data!.errors.map((e) => (
                    <li key={e.error_code} className="flex justify-between">
                      <code>{e.error_code}</code>
                      <span className="tabular-nums">{e.n}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card title="Upstream attempt outcomes">
              <ul className="space-y-1 text-sm">
                {data!.attemptClasses.map((e) => (
                  <li key={e.classification} className="flex justify-between">
                    <code>{e.classification}</code>
                    <span className="tabular-nums">{e.n}</span>
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        </div>
      ) : null}
    </>
  )
}
