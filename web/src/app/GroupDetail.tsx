import { FlaskConical, Plus, RefreshCw, Settings2, SlidersHorizontal, Sparkles, Waypoints } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Badge, Button, Card, CopyButton, Empty, ErrorText, Field, Input, Loading, PageHeader, ReadinessBadge, Select, Tabs } from '../components/ui'
import { api, type Connection, type GroupDetail as Detail, type Policy, type TraceRow } from '../lib/api'
import { TopbarActions, useCrumbs } from '../lib/chrome'
import { formatMs, useAction, useApi } from '../lib/hooks'
import { ProposalReview } from './ProposalReview'

type Tab = 'overview' | 'sources' | 'functions' | 'settings'

export function GroupDetail() {
  const { id } = useParams<{ id: string }>()
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as Tab) ?? 'overview'
  const { data, error, loading, reload } = useApi<Detail>(`/control/groups/${id}`)

  useCrumbs([{ label: 'Groups', to: '/app/groups' }, { label: data?.group.display_name ?? '…' }])

  if (loading && !data) return <Loading />
  if (error) return <ErrorText>{error}</ErrorText>
  if (!data) return null
  const { group } = data

  return (
    <>
      <TopbarActions>
        <ReadinessBadge value={data.health.readiness} />
        <CopyButton text={group.base_url} label="Copy base URL" />
      </TopbarActions>
      <PageHeader title={group.display_name} description={<code className="text-xs break-all text-ink-3">{group.base_url}</code>} />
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
        {tab === 'overview' && <Overview data={data} goTo={(t) => setParams({ tab: t })} />}
        {tab === 'sources' && <Sources data={data} reload={reload} />}
        {tab === 'functions' && <Functions data={data} reload={reload} />}
        {tab === 'settings' && <Settings data={data} reload={reload} />}
      </div>
    </>
  )
}

const READINESS_WORDS: Record<string, string> = {
  redundant: 'redundant',
  single: 'served by a single provider',
  untested: 'untested so far',
  degraded: 'degraded',
  unavailable: 'unavailable',
}

function Overview({ data, goTo }: { data: Detail; goTo: (t: Tab) => void }) {
  const published = data.functions.filter((f) => f.status === 'published')
  const activeSources = data.sources.filter((s) => s.enabled)
  const domains = new Set(activeSources.map((s) => s.failure_domain)).size
  const atRisk = data.health.functions.filter((f) => f.redundancyWarning || f.readiness === 'degraded' || f.readiness === 'unavailable')

  return (
    <div className="space-y-10">
      {/* Lead summary */}
      <div className="space-y-4">
        <p className="text-xl leading-relaxed font-semibold text-balance">
          {published.length === 0 ? (
            <>
              This group has {activeSources.length} source{activeSources.length === 1 ? '' : 's'} from {domains} independent provider{domains === 1 ? '' : 's'}, and no
              published functions yet.
            </>
          ) : (
            <>
              Routing {published.length} function{published.length === 1 ? '' : 's'} across {domains} independent provider{domains === 1 ? '' : 's'}.{' '}
              {atRisk.length === 0 ? 'Every function has a working fallback.' : `${atRisk.length} need${atRisk.length === 1 ? 's' : ''} attention:`}
            </>
          )}
        </p>
        {published.length > 0 && (
          <ol className="list-decimal space-y-2 pl-6 text-ink-2">
            {data.health.functions.map((f) => (
              <li key={f.id}>
                <Link to={`/app/groups/${data.group.id}/functions/${f.id}`} className="font-mono text-ink hover:text-accent">
                  {f.slug}
                </Link>{' '}
                is {READINESS_WORDS[f.readiness] ?? f.readiness}, {f.usableFailureDomains} of {f.totalFailureDomains} providers usable
                {f.issues.length > 0 && <span className="text-ink-3"> ({f.issues.map((i) => `${i.provider}: ${i.reason}`).join('; ')})</span>}
              </li>
            ))}
          </ol>
        )}
        <div className={`rounded-r-lg border-l-2 bg-surface-2 px-4 py-3 font-mono text-[13px] leading-relaxed text-ink-2 ${atRisk.length ? 'border-warn' : 'border-accent'}`}>
          {published.length === 0
            ? 'Propose functions from this group’s sources, review the mappings and tests, then publish to get a stable URL.'
            : atRisk.length
              ? 'A function without two independent providers has no real fallback. Connect another subscription you already hold, or arrange one independently. ark3 never acquires one for you.'
              : 'Requests fall back only between this group’s own approved sources, within the attempt and deadline budget in Settings.'}
        </div>
      </div>

      {/* Actions */}
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => goTo('sources')}>
          <Plus className="size-4" aria-hidden /> Add a source
        </Button>
        <Button onClick={() => goTo('functions')}>
          <Sparkles className="size-4" aria-hidden /> Propose functions
        </Button>
        {published[0] && (
          <Link
            to={`/app/groups/${data.group.id}/functions/${published[0].id}`}
            className="inline-flex min-h-9 items-center gap-2 rounded-md border border-line bg-surface px-3 text-sm font-medium hover:bg-surface-2"
          >
            <FlaskConical className="size-4" aria-hidden /> Test a function
          </Link>
        )}
        <Button onClick={() => goTo('settings')}>
          <SlidersHorizontal className="size-4" aria-hidden /> Routing policy
        </Button>
      </div>

      <hr className="border-line" />
      <Activity data={data} />
    </div>
  )
}

interface AuditEvent {
  action: string
  target: string | null
  detail: Record<string, unknown>
  created_at: string
  actor: string | null
}

const ACTION_TEXT: Record<string, string> = {
  'group.created': 'Group created',
  'group.updated': 'Group settings updated',
  'group.source_added': 'Source added',
  'group.source_removed': 'Source removed',
  'function.drafted': 'Function drafted from sources',
  'function.published': 'Function published',
  'function.updated': 'Function settings updated',
  'function.rolled_back': 'Function rolled back',
  'function.unpublished': 'Function unpublished',
}

function Activity({ data }: { data: Detail }) {
  const [filter, setFilter] = useState<'highlights' | 'all'>('highlights')
  const targets = [data.group.id, ...data.functions.map((f) => f.id)].join(',')
  const audit = useApi<{ events: AuditEvent[] }>(`/control/audit?targets=${targets}`)
  const requests = useApi<{ requests: TraceRow[] }>(`/control/requests?groupId=${data.group.id}&limit=50`)

  type Item = { at: string; kind: 'audit' | 'request'; node: React.ReactNode; tone: 'accent' | 'good' | 'warn' | 'bad' | 'neutral' }
  const items: Item[] = [
    ...(audit.data?.events ?? []).map((e) => ({
      at: e.created_at,
      kind: 'audit' as const,
      tone: (e.action.includes('removed') || e.action.includes('unpublished') ? 'warn' : 'accent') as Item['tone'],
      node: (
        <>
          <p className="font-medium">{ACTION_TEXT[e.action] ?? e.action}</p>
          {e.actor && <p className="text-xs text-ink-3">by {e.actor}</p>}
        </>
      ),
    })),
    ...(requests.data?.requests ?? [])
      .filter((r) => filter === 'all' || r.recovered || r.outcome === 'error')
      .map((r) => ({
        at: r.created_at,
        kind: 'request' as const,
        tone: (r.outcome === 'error' ? 'bad' : r.recovered ? 'warn' : 'good') as Item['tone'],
        node: (
          <>
            <p className="font-medium">
              <code className="text-[13px]">{r.function_slug}</code>{' '}
              {r.outcome === 'error' ? `failed: ${r.error_code}` : r.recovered ? `recovered via ${r.served_by}` : `served by ${r.served_by}`}
            </p>
            <p className="text-xs text-ink-3">
              {r.attempt_count} attempt{r.attempt_count === 1 ? '' : 's'} · {formatMs(r.duration_ms)} · <code>{r.request_id}</code>
            </p>
          </>
        ),
      })),
  ].sort((a, b) => b.at.localeCompare(a.at))

  const byDay = new Map<string, Item[]>()
  for (const it of items) {
    const day = new Date(it.at).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    byDay.set(day, [...(byDay.get(day) ?? []), it])
  }
  const dot = { accent: 'bg-accent-soft text-accent', good: 'bg-good/15 text-good', warn: 'bg-warn/15 text-warn', bad: 'bg-bad/15 text-bad', neutral: 'bg-surface-2 text-ink-3' }

  return (
    <section>
      <div className="mb-6 flex flex-wrap items-center gap-2">
        <h2 className="mr-auto font-semibold">Activity</h2>
        <div className="w-40">
        <Select aria-label="Activity filter" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} className="py-1.5">
          <option value="highlights">Highlights</option>
          <option value="all">Everything</option>
        </Select>
        </div>
        <Button
          onClick={() => {
            void audit.reload()
            void requests.reload()
          }}
        >
          <RefreshCw className="size-4" aria-hidden /> Refresh
        </Button>
      </div>
      {audit.loading && !audit.data ? (
        <Loading />
      ) : items.length === 0 ? (
        <p className="text-sm text-ink-3">Nothing to show yet.</p>
      ) : (
        <div className="space-y-8">
          {[...byDay.entries()].map(([day, list]) => (
            <div key={day}>
              <p className="mb-4 text-sm text-ink-3">{day}</p>
              <ol className="relative space-y-5 before:absolute before:top-2 before:bottom-2 before:left-[5.1rem] before:w-px before:bg-line">
                {list.map((it, i) => (
                  <li key={i} className="relative grid grid-cols-[3.5rem_1.75rem_1fr] items-start gap-3 text-sm">
                    <time className="pt-0.5 text-right text-ink-3 tabular-nums">
                      {new Date(it.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
                    </time>
                    <span className={`relative z-10 grid size-7 place-items-center rounded-md ${dot[it.tone]}`} aria-hidden>
                      {it.kind === 'audit' ? <Settings2 className="size-3.5" /> : <Waypoints className="size-3.5" />}
                    </span>
                    <div className="min-w-0 pt-0.5">{it.node}</div>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      )}
      <p className="mt-8 text-xs text-ink-3">
        Successful first-try requests are hidden in Highlights. The full request log with attempt details is under each function’s Requests tab.
      </p>
    </section>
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
