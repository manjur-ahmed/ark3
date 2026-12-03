import { ChevronRight, FlaskConical, KeyRound, Plug, Plus, RefreshCw, Search, Settings, Settings2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Dialog, DialogSections } from '../components/Dialog'
import { Badge, Button, CopyButton, Empty, ErrorText, Field, Input, Loading, PageHeader, Select } from '../components/ui'
import { api, type Connection, type GroupDetail as Detail, type Policy } from '../lib/api'
import { TopbarActions, useCrumbs } from '../lib/chrome'
import { formatMs, timeAgo, useAction, useApi } from '../lib/hooks'
import { AddApisDialog } from './AddApis'
import { GroupBuildNotice, usePollWhile } from './BuildNotice'
import { GroupKeys } from './GroupKeys'

// A group: its functions (each with sources, stats and sample results, linking to the function's
// page) and a settings dialog for limits, sampling, connected APIs, keys and the group itself.

type Section = 'general' | 'sampling' | 'apis' | 'keys'

export function GroupDetail() {
  const { id } = useParams<{ id: string }>()
  const { data, error, loading, reload } = useApi<Detail>(`/control/groups/${id}`)
  const [settings, setSettings] = useState<Section | null>(null)
  const [adding, setAdding] = useState(false)
  const [view, setView] = useState<ListView>({
    q: '',
    status: 'all',
    shared: false,
    sort: 'name',
  })
  useCrumbs([{ label: 'Groups', to: '/app/groups' }, { label: data?.group.display_name ?? '…' }])
  usePollWhile(data?.group.build_status === 'building', reload)

  if (loading && !data) return <Loading />
  if (error) return <ErrorText>{error}</ErrorText>
  if (!data) return null
  const { group, functions } = data

  return (
    <>
      <TopbarActions>
        <CopyButton text={group.base_url} label="Copy endpoint" />
      </TopbarActions>
      <PageHeader
        title={group.display_name}
        description={<code className="text-xs break-all text-ink-3">{group.base_url}</code>}
        actions={
          <>
            <Button onClick={() => setAdding(true)} disabled={group.build_status === 'building'}>
              <Plus className="size-4" aria-hidden /> Add API
            </Button>
            <Button onClick={() => setSettings('general')} aria-label="Group settings">
              <Settings className="size-4" aria-hidden /> Settings
            </Button>
          </>
        }
      />
      <GroupBuildNotice status={group.build_status} error={group.build_error} notes={group.build_notes} functionCount={functions.length} />

      {functions.length === 0 ? (
        <Empty title="No functions yet">They’ll appear here once ark3 has built them from your APIs.</Empty>
      ) : (
        <>
          <FunctionFilters view={view} setView={setView} />
          {(() => {
            const shown = applyView(functions, view)
            return shown.length ? (
              <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
                {shown.map((f) => (
                  <li key={f.id}>
                    <FunctionRow groupId={group.id} fn={f} />
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="No matching functions">
                <button
                  type="button"
                  className="text-accent underline"
                  onClick={() =>
                    setView({
                      q: '',
                      status: 'all',
                      shared: false,
                      sort: view.sort,
                    })
                  }
                >
                  Clear the filters
                </button>
              </Empty>
            )
          })()}
          <p className="mt-2 text-xs text-ink-3">
            Showing {applyView(functions, view).length} of {functions.length} functions
          </p>
        </>
      )}
      <AddApisDialog groupId={group.id} open={adding} onClose={() => setAdding(false)} onStarted={() => void reload()} />

      <Dialog open={settings !== null} onClose={() => setSettings(null)} title={`${group.display_name} settings`}>
        {settings && <GroupSettings data={data} reload={reload} section={settings} setSection={setSettings} />}
      </Dialog>
    </>
  )
}

/* ---------------------------------------------------------------- */
/* Function list                                                      */
/* ---------------------------------------------------------------- */

type Fn = Detail['functions'][number]
interface ListView {
  q: string
  status: 'all' | 'published' | 'draft'
  shared: boolean
  sort: 'name' | 'requests' | 'success' | 'recent'
}

const successRate = (f: Fn) => (f.requests_7d ? f.successes_7d / f.requests_7d : null)

function applyView(fns: Fn[], v: ListView): Fn[] {
  const q = v.q.trim().toLowerCase()
  const shown = fns.filter(
    (f) =>
      (!q || f.slug.toLowerCase().includes(q) || f.title.toLowerCase().includes(q)) &&
      (v.status === 'all' || (v.status === 'published' ? f.status === 'published' : f.status !== 'published')) &&
      (!v.shared || f.provider_count >= 2),
  )
  const by: Record<ListView['sort'], (a: Fn, b: Fn) => number> = {
    name: (a, b) => a.slug.localeCompare(b.slug),
    requests: (a, b) => b.requests_7d - a.requests_7d,
    // Lowest first, so the ones needing attention come up; no traffic goes last.
    success: (a, b) => (successRate(a) ?? 2) - (successRate(b) ?? 2),
    recent: (a, b) => (b.last_request_at ?? '').localeCompare(a.last_request_at ?? ''),
  }
  return [...shown].sort((a, b) => by[v.sort](a, b) || a.slug.localeCompare(b.slug))
}

function FunctionFilters({ view, setView }: { view: ListView; setView: (v: ListView) => void }) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <div className="relative min-w-0 flex-1 basis-56">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
        <Input
          aria-label="Filter functions"
          placeholder="Filter functions"
          value={view.q}
          onChange={(e) => setView({ ...view, q: e.target.value })}
          className="pl-9"
        />
      </div>
      <div className="w-36 shrink-0">
        <Select aria-label="Status" value={view.status} onChange={(e) => setView({ ...view, status: e.target.value as ListView['status'] })}>
          <option value="all">All statuses</option>
          <option value="published">Published</option>
          <option value="draft">Drafts</option>
        </Select>
      </div>
      <label className="flex shrink-0 items-center gap-2 rounded-md border border-line px-3 py-2 text-sm whitespace-nowrap text-ink-2">
        <input
          type="checkbox"
          className="size-4 accent-[var(--accent)]"
          checked={view.shared}
          onChange={(e) => setView({ ...view, shared: e.target.checked })}
        />
        Shared only
      </label>
      <div className="w-56 shrink-0">
        <Select aria-label="Sort by" value={view.sort} onChange={(e) => setView({ ...view, sort: e.target.value as ListView['sort'] })}>
          <option value="name">Sort: Name</option>
          <option value="requests">Sort: Most requests</option>
          <option value="success">Sort: Lowest success rate</option>
          <option value="recent">Sort: Recently called</option>
        </Select>
      </div>
    </div>
  )
}

function FunctionRow({ groupId, fn: f }: { groupId: string; fn: Detail['functions'][number] }) {
  const rate = f.requests_7d ? f.successes_7d / f.requests_7d : null
  return (
    <Link to={`/app/groups/${groupId}/functions/${f.id}`} className="group flex items-center gap-4 px-4 py-3.5 transition hover:bg-surface-2">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2">
          <code className="font-mono text-[15px] font-medium">{f.slug}</code>
          {f.status !== 'published' && <Badge>{f.status}</Badge>}
          {f.provider_count >= 2 && <Badge tone="good">shared</Badge>}
        </p>
        <p className="mt-0.5 truncate text-sm text-ink-2">
          {f.title}
          {f.inputs.length > 0 && <span className="text-ink-3"> · takes {f.inputs.join(', ')}</span>}
        </p>
      </div>
      <dl className="hidden shrink-0 grid-cols-4 gap-6 text-right text-sm md:grid">
        <Metric label="Sources" value={String(f.provider_count)} />
        <Metric label="Requests (7d)" value={f.requests_7d.toLocaleString()} />
        <Metric label="Success" value={rate === null ? '—' : `${Math.round(rate * 100)}%`} tone={rate !== null && rate < 0.95 ? 'warn' : undefined} />
        <Metric label="Median" value={formatMs(f.p50_ms_7d)} />
      </dl>
      <div className="hidden w-28 shrink-0 text-right text-xs lg:block">
        {f.samples_run ? (
          <span className={f.samples_passed === f.samples_run ? 'text-good' : 'text-warn'}>
            {f.samples_passed}/{f.samples_run} sources sampled OK
          </span>
        ) : (
          <span className="text-ink-3">Not sampled</span>
        )}
        <span className="block text-ink-3">{f.last_request_at ? `Last call ${timeAgo(f.last_request_at)}` : 'No calls yet'}</span>
      </div>
      <ChevronRight className="size-4 shrink-0 text-ink-3 transition group-hover:translate-x-0.5 group-hover:text-ink" aria-hidden />
    </Link>
  )
}

function Metric({ label, value, tone }: { label: string; value: string; tone?: 'warn' }) {
  return (
    <div>
      <dt className="text-xs text-ink-3">{label}</dt>
      <dd className={`font-medium tabular-nums ${tone === 'warn' ? 'text-warn' : ''}`}>{value}</dd>
    </div>
  )
}

/* ---------------------------------------------------------------- */
/* Settings dialog                                                    */
/* ---------------------------------------------------------------- */

function GroupSettings({
  data,
  reload,
  section,
  setSection,
}: {
  data: Detail
  reload: () => Promise<void>
  section: Section
  setSection: (s: Section) => void
}) {
  return (
    <DialogSections
      value={section}
      onChange={setSection}
      items={[
        {
          id: 'general',
          label: 'General',
          icon: <Settings2 className="size-4" aria-hidden />,
        },
        {
          id: 'sampling',
          label: 'Sampling',
          icon: <FlaskConical className="size-4" aria-hidden />,
        },
        {
          id: 'apis',
          label: 'APIs',
          icon: <Plug className="size-4" aria-hidden />,
        },
        {
          id: 'keys',
          label: 'API keys',
          icon: <KeyRound className="size-4" aria-hidden />,
        },
      ]}
    >
      {section === 'sampling' && <SamplingSection data={data} reload={reload} />}
      {section === 'apis' && <ApisSection data={data} reload={reload} />}
      {section === 'keys' && <GroupKeys groupId={data.group.id} groupName={data.group.display_name} />}
      {section === 'general' && <GeneralSection data={data} reload={reload} />}
    </DialogSections>
  )
}

function SectionHeader({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="mb-5">
      <h3 className="text-lg font-semibold">{title}</h3>
      {children && <p className="mt-1 text-sm text-ink-2">{children}</p>}
    </div>
  )
}

function SaveRow({ action, saved, onSave }: { action: ReturnType<typeof useAction>; saved: boolean; onSave: () => void }) {
  return (
    <div className="mt-6 flex items-center gap-3">
      <Button variant="primary" pending={action.pending} onClick={onSave}>
        Save
      </Button>
      {saved && <span className="text-sm text-good">Saved</span>}
      <ErrorText>{action.error}</ErrorText>
    </div>
  )
}

const INTERVALS: Array<[number, string]> = [
  [1440, 'Once a day'],
  [2880, 'Every 2 days'],
  [4320, 'Every 3 days'],
  [10080, 'Once a week'],
]

function SamplingSection({ data, reload }: { data: Detail; reload: () => Promise<void> }) {
  const g = data.group
  const save = useAction()
  // Shown straight away; put back if saving fails.
  const [enabled, setEnabled] = useState(g.sampling_enabled)
  const [all, setAll] = useState(g.sampling_all_functions)
  const [interval, setIntervalMinutes] = useState(g.sampling_interval_minutes)
  // Default: one function per API per interval. "Every function": each API behind each published function.
  // Only published functions are sampled.
  const published = data.functions.filter((f) => f.status === 'published')
  const apiCount = new Set(published.flatMap((f) => f.suppliers)).size
  const everyFunction = published.reduce((n, f) => n + f.candidate_count, 0)
  const perWeek = Math.round(((all ? everyFunction : apiCount) * 10080) / interval)
  const set = (patch: { samplingEnabled?: boolean; samplingAllFunctions?: boolean; samplingIntervalMinutes?: number }) => {
    if (patch.samplingEnabled !== undefined) setEnabled(patch.samplingEnabled)
    if (patch.samplingAllFunctions !== undefined) setAll(patch.samplingAllFunctions)
    if (patch.samplingIntervalMinutes !== undefined) setIntervalMinutes(patch.samplingIntervalMinutes)
    void save.run(async () => {
      try {
        await api.patch(`/control/groups/${g.id}`, patch)
      } catch (e) {
        setEnabled(g.sampling_enabled)
        setAll(g.sampling_all_functions)
        setIntervalMinutes(g.sampling_interval_minutes)
        throw e
      }
      await reload()
    })
  }

  return (
    <>
      <SectionHeader title="Sampling">ark3 test-calls your APIs with an example input, so you know a backup works before you need it.</SectionHeader>
      <div className="divide-y divide-line rounded-lg border border-line">
        <label className="flex items-center justify-between gap-4 px-4 py-3">
          <span>
            <span className="block text-sm font-medium">Sample test my APIs</span>
            <span className="block text-xs text-ink-3">One function per API each time. Results show on each function’s page.</span>
          </span>
          <input
            type="checkbox"
            role="switch"
            className="size-5 accent-[var(--accent)]"
            checked={enabled}
            onChange={(e) => set({ samplingEnabled: e.target.checked })}
          />
        </label>
        <label className={`flex items-center justify-between gap-4 px-4 py-3 ${enabled ? '' : 'opacity-50'}`}>
          <span>
            <span className="block text-sm font-medium">Sample every function on every API</span>
            <span className="block text-xs text-ink-3">More thorough, but uses more of your API quota.</span>
          </span>
          <input
            type="checkbox"
            role="switch"
            className="size-5 accent-[var(--accent)]"
            checked={all}
            disabled={!enabled}
            onChange={(e) => set({ samplingAllFunctions: e.target.checked })}
          />
        </label>
      </div>
      <div className="mt-4 max-w-xs">
        <Field label="How often">
          <Select value={interval} disabled={!enabled} onChange={(e) => set({ samplingIntervalMinutes: Number(e.target.value) })}>
            {INTERVALS.map(([m, label]) => (
              <option key={m} value={m}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {enabled && (
        <p className="mt-4 rounded-lg bg-surface-2 px-3 py-2.5 text-sm text-ink-2">
          {published.length ? (
            <>
              Each sample is a real call on your own plan, so that’s about{' '}
              <strong className="text-ink">{perWeek.toLocaleString()} calls a week</strong>.
            </>
          ) : (
            'Only published functions are sampled, so nothing is sampled yet.'
          )}
        </p>
      )}
      <ErrorText>{save.error}</ErrorText>
    </>
  )
}

function ApisSection({ data, reload }: { data: Detail; reload: () => Promise<void> }) {
  const conns = useApi<{ connections: Connection[] }>('/control/connections')
  const action = useAction()
  const [built, setBuilt] = useState(false)
  const [adding, setAdding] = useState(false)
  const [confirmRebuild, setConfirmRebuild] = useState(false)
  const imported = (conns.data?.connections ?? []).flatMap((c) =>
    c.endpoints.map((e) => ({
      ...e,
      marketplace: c.platform?.label ?? c.marketplace,
    })),
  )
  const apis = [...new Set(imported.map((e) => e.supplier))].sort().map((supplier) => {
    const endpoints = imported.filter((e) => e.supplier === supplier)
    const inGroup = data.sources.filter((s) => s.supplier === supplier && s.enabled)
    return {
      supplier,
      marketplace: endpoints[0]?.marketplace ?? '',
      endpoints,
      inGroup,
    }
  })

  const toggle = (a: (typeof apis)[number]) =>
    void action.run(async () => {
      if (a.inGroup.length) {
        if (!window.confirm(`Disconnect ${a.supplier}? ark3 stops sending this group’s requests to it straight away.`)) return
        for (const s of a.inGroup) await api.del(`/control/groups/${data.group.id}/sources/${s.id}`)
      } else {
        for (const e of a.endpoints)
          await api.post(`/control/groups/${data.group.id}/sources`, {
            endpointId: e.id,
          })
        setBuilt(false)
      }
      await reload()
    })

  return (
    <>
      <SectionHeader title="APIs">The APIs this group can send requests to. Disconnecting one takes effect on the next request.</SectionHeader>
      {conns.loading && !conns.data ? (
        <Loading />
      ) : (
        <ul className="divide-y divide-line rounded-lg border border-line">
          {apis.map((a) => (
            <li key={a.supplier} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{a.supplier}</p>
                <p className="text-xs text-ink-3">
                  {a.marketplace} · {a.endpoints.length} endpoint
                  {a.endpoints.length === 1 ? '' : 's'}
                </p>
              </div>
              <Badge tone={a.inGroup.length ? 'good' : 'neutral'}>{a.inGroup.length ? 'connected' : 'not connected'}</Badge>
              <Button variant={a.inGroup.length ? 'danger' : 'secondary'} disabled={action.pending} onClick={() => toggle(a)}>
                {a.inGroup.length ? 'Disconnect' : 'Connect'}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button variant="primary" onClick={() => setAdding(true)} disabled={data.group.build_status === 'building'}>
          <Plus className="size-4" aria-hidden /> Add new APIs
        </Button>
        <Button pending={action.pending} disabled={data.group.build_status === 'building'} onClick={() => setConfirmRebuild(true)}>
          <RefreshCw className="size-4" aria-hidden /> Rebuild functions
        </Button>
      </div>
      <p className="mt-2 text-xs text-ink-3">
        {data.group.build_status === 'building'
          ? 'Building now. New functions appear on the group page as they’re built.'
          : built
            ? 'Started. New functions appear on the group page as they’re built.'
            : 'Rebuilding keeps your existing functions and adds any new ones from connected APIs.'}
      </p>
      <AddApisDialog groupId={data.group.id} open={adding} onClose={() => setAdding(false)} onStarted={() => void reload()} />
      <Dialog open={confirmRebuild} onClose={() => setConfirmRebuild(false)} title="Rebuild functions?" size="sm">
        <div className="space-y-4 p-5 text-sm text-ink-2">
          <p>
            ark3 looks through the APIs connected to this group for endpoints that no function uses yet, and builds functions from them in the
            background. It reads their docs only, so no calls are made to your APIs. It takes a few minutes.
          </p>
          <div>
            <p className="font-medium text-ink">What stays the same</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              <li>Your existing functions: their names, inputs, outputs and sources.</li>
              <li>Your endpoint, API keys and the code in your app.</li>
              <li>Published functions keep serving requests throughout.</li>
            </ul>
          </div>
          <div>
            <p className="font-medium text-ink">What can change</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              <li>New functions may be added, as drafts until you publish them.</li>
              <li>
                An existing function may gain a new source from a newly connected API. It starts switched off until you publish that function again.
              </li>
            </ul>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={() => setConfirmRebuild(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              pending={action.pending}
              onClick={() =>
                void action.run(async () => {
                  await api.post('/control/quickstart/build', {
                    groupId: data.group.id,
                  })
                  setBuilt(true)
                  setConfirmRebuild(false)
                  await reload()
                })
              }
            >
              Rebuild functions
            </Button>
          </div>
        </div>
      </Dialog>
      <ErrorText>{action.error}</ErrorText>
    </>
  )
}

/** Reliability always ranks first; this only decides between APIs that are equally reliable. */
const PREFERENCES: Array<[Policy['mode'], string, string]> = [
  ['speed', 'Speed', 'Of the most reliable APIs, ark3 tries the fastest first.'],
  ['cost', 'Cost', 'Of the most reliable APIs, ark3 tries the cheapest first.'],
]

function GeneralSection({ data, reload }: { data: Detail; reload: () => Promise<void> }) {
  const navigate = useNavigate()
  const [name, setName] = useState(data.group.display_name)
  // Older modes (balanced, reliability, fixed order) show as Speed until saved.
  const [mode, setMode] = useState<Policy['mode']>(data.group.policy.mode === 'cost' ? 'cost' : 'speed')
  const [confirming, setConfirming] = useState(false)
  const save = useAction()
  const remove = useAction()
  const [saved, setSaved] = useState(false)
  useEffect(() => setSaved(false), [name, mode])
  return (
    <>
      <SectionHeader title="General" />
      <div className="max-w-sm space-y-4">
        <Field label="Group name" hint="Only changes the name shown here. Your endpoint URL stays the same.">
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
        </Field>
        <div>
          <p className="text-sm font-medium">Choosing APIs</p>
          <p className="mt-1 text-sm text-ink-2">
            ark3 always tries the most reliable APIs first: the ones that return complete, valid responses most often. Then:
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Then prefer">
            {PREFERENCES.map(([m, label]) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={mode === m}
                onClick={() => setMode(m)}
                className={`rounded-lg border px-3 py-2.5 text-left text-sm transition ${mode === m ? 'border-accent bg-accent-soft font-medium text-ink' : 'border-line text-ink-2 hover:border-ink-3'}`}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-ink-3">{PREFERENCES.find(([m]) => m === mode)?.[2]}</p>
        </div>
      </div>
      <SaveRow
        action={save}
        saved={saved}
        onSave={() =>
          void save.run(async () => {
            await api.patch(`/control/groups/${data.group.id}`, {
              displayName: name,
              policy: { ...data.group.policy, mode },
            })
            await reload()
            setSaved(true)
          })
        }
      />
      <button type="button" onClick={() => setConfirming(true)} className="mt-8 text-sm font-medium text-bad hover:underline">
        Delete this group
      </button>
      <Dialog open={confirming} onClose={() => setConfirming(false)} title="Delete this group?" size="sm">
        <div className="p-5">
          <p className="text-sm text-ink-2">
            <strong className="text-ink">{data.group.display_name}</strong>’s endpoint stops working immediately, so apps calling it will start
            getting errors. Your connected platforms and keys aren’t affected.
          </p>
          <ErrorText>{remove.error}</ErrorText>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              pending={remove.pending}
              onClick={() =>
                void remove.run(async () => {
                  await api.del(`/control/groups/${data.group.id}`)
                  navigate('/app/groups')
                })
              }
            >
              Delete group
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  )
}
