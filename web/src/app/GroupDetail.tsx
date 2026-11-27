import { AlertTriangle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Badge, Button, Card, CopyButton, Empty, ErrorText, Field, Input, Loading, PageHeader, ReadinessBadge, Select, Tabs } from '../components/ui'
import { api, type Connection, type GroupDetail as Detail, type Policy } from '../lib/api'
import { useAction, useApi } from '../lib/hooks'
import { ProposalReview } from './ProposalReview'
import { RequestsTable } from './RequestsTable'

type Tab = 'overview' | 'sources' | 'functions' | 'settings'

export function GroupDetail() {
  const { id } = useParams<{ id: string }>()
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as Tab) ?? 'overview'
  const { data, error, loading, reload } = useApi<Detail>(`/control/groups/${id}`)

  if (loading && !data) return <Loading />
  if (error) return <ErrorText>{error}</ErrorText>
  if (!data) return null
  const { group } = data

  return (
    <>
      <PageHeader
        title={group.display_name}
        description={
          <span className="flex min-w-0 flex-wrap items-center gap-1">
            <code className="text-xs break-all">{group.base_url}</code>
            <CopyButton text={group.base_url} label="Copy base URL" />
          </span>
        }
        actions={<ReadinessBadge value={data.health.readiness} />}
      />
      <Tabs
        value={tab}
        onChange={(t) => setParams({ tab: t })}
        items={[
          { id: 'overview', label: 'Overview' },
          { id: 'sources', label: `Sources (${data.sources.filter((s) => s.enabled).length})` },
          { id: 'functions', label: `Functions (${data.functions.filter((f) => f.status === 'published').length})` },
          { id: 'settings', label: 'Settings' },
        ]}
      />
      <div className="mt-6">
        {tab === 'overview' && <Overview data={data} />}
        {tab === 'sources' && <Sources data={data} reload={reload} />}
        {tab === 'functions' && <Functions data={data} reload={reload} />}
        {tab === 'settings' && <Settings data={data} reload={reload} />}
      </div>
    </>
  )
}

function Overview({ data }: { data: Detail }) {
  const published = data.functions.filter((f) => f.status === 'published')
  return (
    <div className="space-y-6">
      {published.length === 0 ? (
        <Empty title="No published functions">Open the Functions tab to review proposals from this group’s sources.</Empty>
      ) : (
        <Card title="Function readiness">
          <ul className="divide-y divide-line">
            {data.health.functions.map((f) => (
              <li key={f.id} className="py-3 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-3">
                  <Link to={`/app/groups/${data.group.id}/functions/${f.id}`} className="font-medium hover:underline">
                    <code>{f.slug}</code>
                  </Link>
                  <ReadinessBadge value={f.readiness} />
                  <span className="text-sm text-ink-2">
                    {f.usableFailureDomains} of {f.totalFailureDomains} independent providers usable
                  </span>
                </div>
                {f.redundancyWarning && (
                  <p className="mt-2 flex items-start gap-2 text-sm text-warn">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                    {f.usableFailureDomains === 0
                      ? 'No provider can currently serve this function.'
                      : 'Only one independent provider can serve this function, so there’s no fallback. Connect another subscription you already hold, or arrange one independently.'}
                  </p>
                )}
                {f.issues.length > 0 && (
                  <ul className="mt-2 space-y-0.5 text-xs text-ink-3">
                    {f.issues.map((i) => (
                      <li key={i.endpointId}>
                        {i.provider}: {i.reason}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card title="Recent requests">
        <RequestsTable query={`groupId=${data.group.id}&limit=10`} />
      </Card>
    </div>
  )
}

function Sources({ data, reload }: { data: Detail; reload: () => Promise<void> }) {
  const conns = useApi<{ connections: Connection[] }>('/control/connections')
  const [adding, setAdding] = useState('')
  const action = useAction()
  const active = data.sources.filter((s) => s.enabled)
  const inGroup = new Set(active.map((s) => s.endpoint_id))
  const available = (conns.data?.connections ?? []).flatMap((c) => c.endpoints.filter((e) => !inGroup.has(e.id)).map((e) => ({ ...e, conn: c.label })))

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-2">
        Removing a source stops new dispatches to it from this group immediately. Adding one doesn’t change published functions until you review and
        publish a new proposal.
      </p>
      <ErrorText>{action.error}</ErrorText>
      {active.length === 0 ? (
        <Empty title="No sources" />
      ) : (
        <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
          {active.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1 basis-60">
                <p className="font-medium">{s.name}</p>
                <p className="truncate text-xs text-ink-3">
                  {s.supplier} · failure domain <code>{s.failure_domain}</code> · via {s.connection_label}
                </p>
              </div>
              {s.connection_status !== 'active' && <Badge tone={s.connection_status === 'invalid' ? 'bad' : 'neutral'}>connection {s.connection_status}</Badge>}
              <Button
                variant="danger"
                pending={action.pending}
                onClick={() =>
                  action.run(async () => {
                    await api.del(`/control/groups/${data.group.id}/sources/${s.id}`)
                    await reload()
                  })
                }
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Card title="Add a source">
        {available.length === 0 ? (
          <p className="text-sm text-ink-3">
            Every imported API is already in this group. Import more in <Link className="text-accent underline" to="/app/platforms">Connected platforms</Link>.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Select value={adding} onChange={(e) => setAdding(e.target.value)} className="max-w-md" aria-label="Imported API">
              <option value="">Choose an imported API…</option>
              {available.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name} ({e.conn})
                </option>
              ))}
            </Select>
            <Button
              variant="primary"
              disabled={!adding}
              pending={action.pending}
              onClick={() =>
                action.run(async () => {
                  await api.post(`/control/groups/${data.group.id}/sources`, { endpointId: adding })
                  setAdding('')
                  await reload()
                })
              }
            >
              Add
            </Button>
          </div>
        )}
      </Card>
    </div>
  )
}

function Functions({ data, reload }: { data: Detail; reload: () => Promise<void> }) {
  const [proposing, setProposing] = useState(false)
  const published = data.functions.filter((f) => f.status === 'published')
  return (
    <div className="space-y-4">
      {data.functions.length > 0 && (
        <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
          {data.functions.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <Link to={`/app/groups/${data.group.id}/functions/${f.id}`} className="min-w-0 flex-1 basis-60 hover:underline">
                <code className="font-medium">{f.slug}</code>
                <span className="ml-2 text-xs text-ink-3">
                  {f.operation} v{f.operation_version}
                </span>
              </Link>
              <span className="text-sm text-ink-2">{f.candidate_count} candidates</span>
              <span className="text-xs text-ink-3">config v{f.config_version}</span>
              <Badge tone={f.status === 'published' ? 'good' : 'neutral'}>{f.status}</Badge>
            </li>
          ))}
        </ul>
      )}
      {proposing ? (
        <ProposalReview
          groupId={data.group.id}
          publishedSlugs={published.map((f) => f.slug)}
          onPublished={async () => {
            setProposing(false)
            await reload()
          }}
        />
      ) : (
        <Button variant="primary" onClick={() => setProposing(true)}>
          Propose functions from sources
        </Button>
      )}
    </div>
  )
}

function Settings({ data, reload }: { data: Detail; reload: () => Promise<void> }) {
  const navigate = useNavigate()
  const [name, setName] = useState(data.group.display_name)
  const [policy, setPolicy] = useState<Policy>(data.group.policy)
  const save = useAction()
  const remove = useAction()
  const [saved, setSaved] = useState(false)
  useEffect(() => setSaved(false), [name, policy])
  const num = (k: keyof Policy) => (e: React.ChangeEvent<HTMLInputElement>) => setPolicy({ ...policy, [k]: Number(e.target.value) })
  const money = (k: 'maxCostMicrosPerRequest' | 'monthlyBudgetMicros') => (e: React.ChangeEvent<HTMLInputElement>) =>
    setPolicy({ ...policy, [k]: e.target.value === '' ? null : Math.round(Number(e.target.value) * 1_000_000) })

  return (
    <div className="space-y-6">
      <Card title="General">
        <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
          <Field label="Display name">
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
          </Field>
          <Field label="URL slug" hint="Published URLs stay stable. Slug changes need an alias/migration flow, which isn’t available yet.">
            <Input value={data.group.slug} readOnly disabled />
          </Field>
        </div>
      </Card>
      <Card title="Routing policy">
        <p className="mb-4 text-sm text-ink-2">The default for every function in this group. Functions can override it in their own settings.</p>
        <div className="grid max-w-3xl gap-4 sm:grid-cols-3">
          <Field label="Mode">
            <Select value={policy.mode} onChange={(e) => setPolicy({ ...policy, mode: e.target.value as Policy['mode'] })}>
              <option value="balanced">Balanced</option>
              <option value="reliability">Reliability</option>
              <option value="speed">Speed</option>
              <option value="cost">Cost</option>
              <option value="priority">Priority (pinned order)</option>
            </Select>
          </Field>
          <Field label="Max attempts">
            <Input type="number" min={1} max={5} value={policy.maxAttempts} onChange={num('maxAttempts')} />
          </Field>
          <Field label="Overall deadline (ms)">
            <Input type="number" min={500} max={30000} step={100} value={policy.deadlineMs} onChange={num('deadlineMs')} />
          </Field>
          <Field label="Per-attempt timeout (ms)">
            <Input type="number" min={200} max={15000} step={100} value={policy.attemptTimeoutMs} onChange={num('attemptTimeoutMs')} />
          </Field>
          <Field label="Latency target (ms)">
            <Input type="number" min={50} max={30000} step={50} value={policy.latencyTargetMs} onChange={num('latencyTargetMs')} />
          </Field>
          {policy.mode === 'priority' && (
            <label className="flex items-center gap-2 self-end pb-2 text-sm">
              <input type="checkbox" className="size-4" checked={policy.priorityFallback} onChange={(e) => setPolicy({ ...policy, priorityFallback: e.target.checked })} />
              Fall back past the first source
            </label>
          )}
        </div>
      </Card>
      <Card title="Budgets">
        <p className="mb-4 text-sm text-ink-2">
          Hard caps on estimated upstream spend. When a cap is set, sources with unknown cost are excluded rather than risked. Every attempt counts,
          including failed ones.
        </p>
        <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
          <Field label="Max per request (USD)" hint="Blank for no cap.">
            <Input type="number" min={0} step="0.0001" value={policy.maxCostMicrosPerRequest === null ? '' : policy.maxCostMicrosPerRequest / 1_000_000} onChange={money('maxCostMicrosPerRequest')} />
          </Field>
          <Field label="Monthly budget (USD)" hint="Reserved atomically before each attempt.">
            <Input type="number" min={0} step="0.01" value={policy.monthlyBudgetMicros === null ? '' : policy.monthlyBudgetMicros / 1_000_000} onChange={money('monthlyBudgetMicros')} />
          </Field>
        </div>
        <label className="mt-4 flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4" checked={policy.hideProvider} onChange={(e) => setPolicy({ ...policy, hideProvider: e.target.checked })} />
          Hide the provider name in response metadata (traces keep it)
        </label>
      </Card>
      <Card title="Key scope">
        <p className="text-sm text-ink-2">
          Keys can be limited to specific groups in <Link className="text-accent underline" to="/app/account">Gateway keys</Link>. A key scoped elsewhere gets 403 here, before any upstream call.
        </p>
      </Card>
      <ErrorText>{save.error}</ErrorText>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="primary"
          pending={save.pending}
          onClick={() =>
            save.run(async () => {
              await api.patch(`/control/groups/${data.group.id}`, { displayName: name, policy })
              await reload()
              setSaved(true)
            })
          }
        >
          Save settings
        </Button>
        {saved && <span className="text-sm text-good">Saved</span>}
      </div>
      <Card title="Delete group">
        <p className="mb-3 text-sm text-ink-2">Its URL stops working immediately and the slug becomes free. Connected platforms and imported APIs are not affected.</p>
        <ErrorText>{remove.error}</ErrorText>
        <Button
          variant="danger"
          pending={remove.pending}
          onClick={() => {
            if (!window.confirm(`Delete “${data.group.display_name}”? Calls to ${data.group.base_url} will fail.`)) return
            void remove.run(async () => {
              await api.del(`/control/groups/${data.group.id}`)
              navigate('/app/groups')
            })
          }}
        >
          Delete group
        </Button>
      </Card>
    </div>
  )
}
