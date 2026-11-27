import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { useCrumbs } from '../lib/chrome'
import { Badge, Button, Card, Code, ErrorText, Field, Loading, PageHeader, ReadinessBadge, Tabs, Textarea } from '../components/ui'
import { api, type FunctionHealth, type Policy } from '../lib/api'
import { formatMicros, formatMs, timeAgo, useAction, useApi } from '../lib/hooks'
import { RequestsTable } from './RequestsTable'

interface FnDetail {
  function: { id: string; slug: string; status: string; config_version: number; policy_override: Partial<Policy> | null; policy_effective: Policy; url: string }
  operation: { slug: string; version: string; title: string; capabilities: Record<string, boolean>; input: any; output: any }
  candidates: Array<{
    id: string
    priority: number
    enabled: boolean
    source_enabled: boolean
    endpoint_name: string
    cost_micros: string | null
    supplier: string
    failure_domain: string
    connection_status: string
    adapter_version: number
    adapter_status: string
    mapping: unknown
    test_results: Array<{ name: string; passed: boolean; detail?: string }>
    provenance: { kind: string }
  }>
  history: Array<{ config_version: number; created_at: string }>
  health: FunctionHealth | null
  curl: string
}

interface TestResult {
  status: number
  body: unknown
  attempts: Array<{ seq: number; provider: string; classification: string; httpStatus: number | null; durationMs: number; detail?: string }>
  excluded: Array<{ endpointId: string; reason: string }>
}

export function FunctionDetail() {
  const { groupId, functionId } = useParams<{ groupId: string; functionId: string }>()
  const base = `/control/groups/${groupId}/functions/${functionId}`
  const { data, error, loading, setData } = useApi<FnDetail>(base)
  const [tab, setTab] = useState<'test' | 'sources' | 'schema' | 'requests' | 'settings'>('test')
  const groupSlug = data?.function.url.split('/').slice(-2, -1)[0] ?? 'Group'
  useCrumbs([{ label: 'Groups', to: '/app/groups' }, { label: groupSlug, to: `/app/groups/${groupId}?tab=functions` }, { label: data?.function.slug ?? '…' }])

  if (loading && !data) return <Loading />
  if (error) return <ErrorText>{error}</ErrorText>
  if (!data) return null
  const fn = data.function

  return (
    <>
      <PageHeader
        title={<code>{fn.slug}</code>}
        description={`${data.operation.title} · ${data.operation.slug} v${data.operation.version} · config v${fn.config_version}`}
        actions={
          <>
            <Badge tone={fn.status === 'published' ? 'good' : 'neutral'}>{fn.status}</Badge>
            {data.health && <ReadinessBadge value={data.health.readiness} />}
          </>
        }
      />
      <div className="mb-6">
        <Code copy>{data.curl}</Code>
      </div>
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { id: 'test', label: 'Test' },
          { id: 'sources', label: `Source mappings (${data.candidates.length})` },
          { id: 'schema', label: 'Schema' },
          { id: 'requests', label: 'Requests' },
          { id: 'settings', label: 'Settings' },
        ]}
      />
      <div className="mt-6">
        {tab === 'test' && <TestPanel base={base} detail={data} />}
        {tab === 'sources' && <Candidates base={base} detail={data} onChange={setData} />}
        {tab === 'schema' && (
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Input">
              <Code>{JSON.stringify(data.operation.input, null, 2)}</Code>
            </Card>
            <Card title="Output (data)">
              <Code>{JSON.stringify(data.operation.output, null, 2)}</Code>
            </Card>
            <Card title="Capabilities">
              <div className="flex flex-wrap gap-2">
                {Object.entries(data.operation.capabilities).map(([k, v]) => (
                  <Badge key={k} tone={v ? 'accent' : 'neutral'}>
                    {v ? '✓' : '✕'} {k}
                  </Badge>
                ))}
              </div>
            </Card>
          </div>
        )}
        {tab === 'requests' && (
          <Card>
            <RequestsTable query={`functionId=${fn.id}&limit=20`} />
          </Card>
        )}
        {tab === 'settings' && <FunctionSettings base={base} detail={data} onChange={setData} />}
      </div>
    </>
  )
}

function TestPanel({ base, detail }: { base: string; detail: FnDetail }) {
  const example = Object.fromEntries(Object.entries<any>(detail.operation.input.properties).map(([k, v]) => [k, v.examples?.[0] ?? '']))
  const [input, setInput] = useState(JSON.stringify(example, null, 2))
  const [result, setResult] = useState<TestResult | null>(null)
  const action = useAction()
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Request body">
        <p className="mb-3 text-xs text-ink-3">Runs a real routed request through this group’s approved sources. It counts as a request and may use upstream quota.</p>
        <Textarea rows={6} value={input} onChange={(e) => setInput(e.target.value)} aria-label="Request body JSON" />
        <ErrorText>{action.error}</ErrorText>
        <Button
          variant="primary"
          className="mt-3"
          pending={action.pending}
          disabled={detail.function.status !== 'published'}
          onClick={() =>
            action.run(async () => {
              let parsed: unknown
              try {
                parsed = JSON.parse(input)
              } catch {
                throw new Error('Request body is not valid JSON')
              }
              setResult(await api.post<TestResult>(`${base}/test`, { input: parsed }))
            })
          }
        >
          Send test request
        </Button>
      </Card>
      <Card title={result ? `Response · HTTP ${result.status}` : 'Response'}>
        {!result ? (
          <p className="text-sm text-ink-3">Send a request to see the canonical response and each upstream attempt.</p>
        ) : (
          <div className="space-y-3">
            <ol className="space-y-1 text-xs">
              {result.attempts.map((a) => (
                <li key={a.seq} className="flex flex-wrap items-center gap-2">
                  <span className="text-ink-3">#{a.seq}</span>
                  <Badge tone={a.classification === 'ok' ? 'good' : 'bad'}>{a.classification}</Badge>
                  <span className="font-medium">{a.provider}</span>
                  <span className="text-ink-3">{a.httpStatus ? `HTTP ${a.httpStatus}` : 'no response'} · {formatMs(a.durationMs)}</span>
                  {a.detail && <span className="text-ink-3">· {a.detail}</span>}
                </li>
              ))}
              {result.excluded.map((x, i) => (
                <li key={`x${i}`} className="text-ink-3">
                  skipped: {x.reason}
                </li>
              ))}
            </ol>
            <Code>{JSON.stringify(result.body, null, 2)}</Code>
          </div>
        )}
      </Card>
    </div>
  )
}

function Candidates({ base, detail, onChange }: { base: string; detail: FnDetail; onChange: (d: FnDetail) => void }) {
  const [show, setShow] = useState<string | null>(null)
  const action = useAction()
  const update = (id: string, patch: { enabled?: boolean; priority?: number }) =>
    action.run(async () => onChange(await api.patch<FnDetail>(base, { candidates: [{ id, ...patch }] })))
  return (
    <div className="space-y-3">
      <p className="text-sm text-ink-2">
        Only these sources can ever serve <code>{detail.function.slug}</code>. Lower priority numbers go first in priority mode and break ties otherwise.
      </p>
      <ErrorText>{action.error}</ErrorText>
      {detail.candidates.map((c) => (
        <Card key={c.id}>
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-0 flex-1 basis-60">
              <p className="font-medium">{c.endpoint_name}</p>
              <p className="text-xs text-ink-3">
                {c.supplier} · failure domain <code>{c.failure_domain}</code> · adapter v{c.adapter_version} ({c.adapter_status}) · cost/call {formatMicros(c.cost_micros)}
              </p>
            </div>
            {!c.source_enabled && <Badge tone="warn">removed from group</Badge>}
            {c.connection_status !== 'active' && <Badge tone={c.connection_status === 'invalid' || c.connection_status === 'revoked' ? 'bad' : 'neutral'}>connection {c.connection_status}</Badge>}
            <label className="flex items-center gap-2 text-sm">
              Priority
              <input
                type="number"
                className="w-20 rounded-md border border-line bg-surface px-2 py-1 text-sm"
                defaultValue={c.priority}
                min={0}
                max={1000}
                onBlur={(e) => Number(e.target.value) !== c.priority && update(c.id, { priority: Number(e.target.value) })}
              />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4" checked={c.enabled} disabled={c.adapter_status !== 'approved'} onChange={(e) => update(c.id, { enabled: e.target.checked })} />
              Enabled
            </label>
            <Button variant="ghost" className="text-xs" onClick={() => setShow(show === c.id ? null : c.id)}>
              {show === c.id ? 'Hide mapping' : 'View mapping'}
            </Button>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {c.test_results.map((t) => (
              <Badge key={t.name} tone={t.passed ? 'good' : 'bad'}>
                {t.passed ? '✓' : '✕'} {t.name}
              </Badge>
            ))}
          </div>
          {show === c.id && (
            <div className="mt-3">
              <Code>{JSON.stringify(c.mapping, null, 2)}</Code>
            </div>
          )}
        </Card>
      ))}
    </div>
  )
}

function FunctionSettings({ base, detail, onChange }: { base: string; detail: FnDetail; onChange: (d: FnDetail) => void }) {
  const [override, setOverride] = useState(detail.function.policy_override ? JSON.stringify(detail.function.policy_override, null, 2) : '')
  const save = useAction()
  const rollback = useAction()
  return (
    <div className="space-y-6">
      <Card title="Policy override">
        <p className="mb-3 text-sm text-ink-2">
          Leave blank to use the group policy. Any fields given here override it for this function only, e.g. <code>{'{"mode":"speed","maxAttempts":2}'}</code>.
        </p>
        <Field label="Override (JSON)">
          <Textarea rows={5} value={override} onChange={(e) => setOverride(e.target.value)} />
        </Field>
        <ErrorText>{save.error}</ErrorText>
        <Button
          className="mt-3"
          variant="primary"
          pending={save.pending}
          onClick={() =>
            save.run(async () => {
              let value: unknown = null
              if (override.trim()) {
                try {
                  value = JSON.parse(override)
                } catch {
                  throw new Error('Override is not valid JSON')
                }
              }
              onChange(await api.patch<FnDetail>(base, { policyOverride: value }))
            })
          }
        >
          Save override
        </Button>
        <div className="mt-4">
          <p className="mb-1 text-xs font-medium text-ink-3">Effective policy</p>
          <Code>{JSON.stringify(detail.function.policy_effective, null, 2)}</Code>
        </div>
      </Card>
      <Card title="Config history">
        <ErrorText>{rollback.error}</ErrorText>
        <ul className="divide-y divide-line text-sm">
          {detail.history.map((h) => (
            <li key={h.config_version} className="flex items-center justify-between gap-3 py-2">
              <span>
                v{h.config_version} <span className="text-ink-3">· {timeAgo(h.created_at)}</span>
                {h.config_version === detail.function.config_version && <Badge tone="accent">current</Badge>}
              </span>
              {h.config_version !== detail.function.config_version && (
                <Button
                  pending={rollback.pending}
                  onClick={() => rollback.run(async () => onChange(await api.post<FnDetail>(`${base}/rollback`, { configVersion: h.config_version })))}
                >
                  Roll back to v{h.config_version}
                </Button>
              )}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  )
}
