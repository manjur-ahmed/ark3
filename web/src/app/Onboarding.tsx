import { ArrowLeft, ArrowRight, Check, CheckCircle2, Loader2, Plus, Sparkles, XCircle } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { Badge, Button, Code, CopyButton, ErrorText, Field, Input, Select, Textarea } from '../components/ui'
import { api, DASHBOARD_ENABLED, type Connection, type GroupDetail, type GroupSummary, type Platform, type ProposalResult } from '../lib/api'
import { useAction, useApi } from '../lib/hooks'
import { useSession } from '../lib/session'

// Register -> connect platforms -> account/groups -> create group -> AI
// normalise + example payloads -> group key -> test & publish.

const STEPS = [
  { id: 'register', label: 'Register' },
  { id: 'connect', label: 'Connect platforms' },
  { id: 'workspace', label: 'Your account' },
  { id: 'group', label: 'Create group' },
  { id: 'normalise', label: 'Normalise' },
  { id: 'key', label: 'API key' },
  { id: 'test', label: 'Test & publish' },
] as const
type StepId = (typeof STEPS)[number]['id']

interface NormaliseResult {
  operation: { slug: string; version: string; title: string; functionSlug: string } | null
  valid: boolean
  tests: Array<{ name: string; passed: boolean; detail?: string }>
  sampleInput?: Record<string, string>
  confidence?: number
  notes?: string
  provenance?: { kind: string; model?: string; sampleSource?: string }
}

export function Onboarding() {
  const { me, loading } = useSession()
  const [params, setParams] = useSearchParams()
  const step = (params.get('step') as StepId) || 'connect'
  const groupId = params.get('group')
  const go = (s: StepId, extra: Record<string, string> = {}) => {
    const next: Record<string, string> = { step: s, ...extra }
    if (groupId && !('group' in extra) && s !== 'connect' && s !== 'workspace' && s !== 'group') next.group = groupId
    setParams(next)
    window.scrollTo(0, 0)
  }

  if (!DASHBOARD_ENABLED) return <Navigate to="/signin" replace />
  if (loading) return null
  if (!me) return <Navigate to="/signin" replace />
  const index = STEPS.findIndex((s) => s.id === step)

  return (
    <div className="theme-brand min-h-screen">
      <header className="border-b border-line">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-4 px-4">
          <Link to="/app" className="flex items-center gap-2 font-semibold">
            <svg viewBox="0 0 32 32" className="size-7" aria-hidden>
              <rect width="32" height="32" rx="8" fill="var(--accent)" />
              <path d="M8 22 16 8l8 14" fill="none" stroke="var(--accent-ink)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M11.5 17h9" stroke="var(--accent-ink)" strokeWidth="3" strokeLinecap="round" />
            </svg>
            ark3
          </Link>
          <Link to="/app" className="text-sm text-ink-3 hover:text-ink">
            Skip to dashboard
          </Link>
        </div>
      </header>
      <div className="mx-auto max-w-5xl px-4 py-8">
        <ol className="flex gap-1.5 overflow-x-auto pb-2" aria-label="Onboarding progress">
          {STEPS.map((s, i) => (
            <li key={s.id} className="min-w-28 flex-1" aria-current={i === index ? 'step' : undefined}>
              <span className={`block h-1 rounded-full ${i <= index ? 'bg-accent' : 'bg-line'}`} />
              <span className={`mt-2 flex items-center gap-1 text-xs ${i === index ? 'text-ink' : 'text-ink-3'}`}>
                {i < index && <Check className="size-3 text-accent" aria-hidden />}
                {s.label}
              </span>
            </li>
          ))}
        </ol>
        <div className="mt-8">
          {step === 'connect' && <ConnectStep onNext={() => go('workspace')} />}
          {step === 'workspace' && <WorkspaceStep onCreate={() => go('group')} onBack={() => go('connect')} />}
          {step === 'group' && <GroupStep onBack={() => go('workspace')} onCreated={(id) => go('normalise', { group: id })} />}
          {step === 'normalise' && groupId && <NormaliseStep groupId={groupId} onNext={() => go('key')} />}
          {step === 'key' && groupId && <KeyStep groupId={groupId} onNext={() => go('test')} />}
          {step === 'test' && groupId && <TestStep groupId={groupId} />}
          {['normalise', 'key', 'test'].includes(step) && !groupId && <ErrorText>Choose or create a group first.</ErrorText>}
        </div>
      </div>
    </div>
  )
}

function StepHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-8">
      <h1 className="font-display text-3xl sm:text-4xl">{title}</h1>
      {children && <p className="mt-3 max-w-2xl text-ink-2">{children}</p>}
    </div>
  )
}

function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-line bg-surface p-5 sm:p-6 ${className}`}>{children}</div>
}

/* ---------------------------------------------------------------- */
/* Step 2: connect API platform keys                                  */
/* ---------------------------------------------------------------- */

function ConnectStep({ onNext }: { onNext: () => void }) {
  const platforms = useApi<{ platforms: Platform[] }>('/control/platforms')
  const conns = useApi<{ connections: Connection[] }>('/control/connections')
  const list = (platforms.data?.platforms ?? []).filter((p) => p.marketplace !== 'mock' || p.available)
  const connected = conns.data?.connections ?? []
  return (
    <>
      <StepHeader title="Connect your API platforms">
        Add the keys for the marketplace accounts you already pay for. ark3 calls APIs with your key, on your plan. Keys are encrypted at rest and
        only ever shown masked.
      </StepHeader>
      <div className="grid gap-4 md:grid-cols-2">
        {list.map((p) => (
          <PlatformConnect key={p.marketplace} platform={p} connections={connected.filter((c) => c.marketplace === p.marketplace)} onConnected={conns.reload} />
        ))}
      </div>
      <div className="mt-8 flex items-center gap-3">
        <Button variant="primary" disabled={connected.length === 0} onClick={onNext}>
          Continue <ArrowRight className="size-4" aria-hidden />
        </Button>
        {connected.length === 0 && <span className="text-sm text-ink-3">Connect at least one platform to continue.</span>}
      </div>
    </>
  )
}

function PlatformConnect({ platform, connections, onConnected }: { platform: Platform; connections: Connection[]; onConnected: () => Promise<void> }) {
  const [secret, setSecret] = useState('')
  const action = useAction()
  return (
    <Panel>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{platform.label}</h2>
        {!platform.available ? <Badge>coming soon</Badge> : connections.length ? <Badge tone="good">✓ connected</Badge> : null}
      </div>
      <p className="mt-2 text-sm text-ink-3">{platform.availabilityNote}</p>
      {connections.map((c) => (
        <p key={c.id} className="mt-3 text-sm text-ink-2">
          {c.label} · key <code>{c.secret}</code> · {c.endpoints.length} APIs imported
        </p>
      ))}
      {platform.available && connections.length === 0 && (
        <form
          className="mt-4 flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void action.run(async () => {
              const r = await api.post<{ connection: { id: string } }>('/control/connections', { marketplace: platform.marketplace, label: `My ${platform.label} account`, secret })
              if (platform.discovery === 'supported') await api.post(`/control/connections/${r.connection.id}/refresh`)
              setSecret('')
              await onConnected()
            })
          }}
        >
          <Input type="password" autoComplete="off" required placeholder={`${platform.label} API key`} value={secret} onChange={(e) => setSecret(e.target.value)} className="min-w-0 flex-1" />
          <Button type="submit" variant="primary" pending={action.pending}>
            Connect
          </Button>
        </form>
      )}
      <ErrorText>{action.error}</ErrorText>
    </Panel>
  )
}

/* ---------------------------------------------------------------- */
/* Step 3: account / groups                                           */
/* ---------------------------------------------------------------- */

function WorkspaceStep({ onCreate, onBack }: { onCreate: () => void; onBack: () => void }) {
  const { me } = useSession()
  const groups = useApi<{ groups: GroupSummary[] }>('/control/groups')
  const conns = useApi<{ connections: Connection[] }>('/control/connections')
  const apiCount = (conns.data?.connections ?? []).reduce((n, c) => n + c.endpoints.length, 0)
  return (
    <>
      <StepHeader title="Your account">Groups bundle equivalent APIs behind one stable endpoint. Requests only ever fall back within a group.</StepHeader>
      <div className="grid gap-4 md:grid-cols-3">
        <Panel>
          <p className="text-xs text-ink-3">Signed in as</p>
          <p className="mt-1 truncate font-medium">{me?.user.email}</p>
        </Panel>
        <Panel>
          <p className="text-xs text-ink-3">Namespace (used in your URLs)</p>
          <p className="mt-1 font-mono text-sm">{me?.user.publicId}</p>
        </Panel>
        <Panel>
          <p className="text-xs text-ink-3">Connected</p>
          <p className="mt-1 font-medium">
            {conns.data?.connections.length ?? 0} platform(s) · {apiCount} APIs
          </p>
        </Panel>
      </div>
      <Panel className="mt-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Groups</h2>
          <Button variant="primary" onClick={onCreate}>
            <Plus className="size-4" aria-hidden /> Create new group
          </Button>
        </div>
        {groups.data?.groups.length ? (
          <ul className="mt-4 divide-y divide-line">
            {groups.data.groups.map((g) => (
              <li key={g.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                <span className="font-medium">{g.display_name}</span>
                <Link to={`/app/groups/${g.id}`} className="text-accent hover:underline">
                  Open
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-4 text-sm text-ink-3">No groups yet. Create your first one to get a stable endpoint.</p>
        )}
      </Panel>
      <Button variant="ghost" className="mt-6" onClick={onBack}>
        <ArrowLeft className="size-4" aria-hidden /> Back
      </Button>
    </>
  )
}

/* ---------------------------------------------------------------- */
/* Step 4: create group (name + list of APIs)                         */
/* ---------------------------------------------------------------- */

const slugify = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)

function GroupStep({ onBack, onCreated }: { onBack: () => void; onCreated: (id: string) => void }) {
  const { me } = useSession()
  const conns = useApi<{ connections: Connection[] }>('/control/connections')
  const [name, setName] = useState('')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const create = useAction()
  const usable = (conns.data?.connections ?? []).filter((c) => c.status !== 'invalid')
  const slug = slugify(name)
  const toggle = (id: string) =>
    setPicked((p) => {
      const n = new Set(p)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  return (
    <>
      <StepHeader title="Create a group">Name it, then add the APIs that do the same job, e.g. several Instagram post lookups from different providers.</StepHeader>
      <Panel>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Group name">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Instagram APIs" autoFocus maxLength={80} />
          </Field>
          <Field label="Endpoint">
            <div className="truncate rounded-md border border-line bg-surface-2 px-3 py-2 font-mono text-xs text-ink-2">
              {me?.gatewayBaseUrl}/{slug || '…'}
            </div>
          </Field>
        </div>
      </Panel>

      <Panel className="mt-4">
        <h2 className="font-semibold">APIs in this group</h2>
        {usable.flatMap((c) => c.endpoints).length === 0 && <p className="mt-2 text-sm text-ink-3">No APIs imported yet. Add one below.</p>}
        {usable.map((c) =>
          c.endpoints.length ? (
            <div key={c.id} className="mt-4">
              <p className="text-xs text-ink-3">{c.platform?.label ?? c.marketplace}</p>
              <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                {c.endpoints.map((e) => (
                  <li key={e.id}>
                    <label className={`flex items-start gap-3 rounded-lg border p-3 ${picked.has(e.id) ? 'border-accent/60 bg-accent/[0.05]' : 'border-line hover:bg-surface-2'}`}>
                      <input type="checkbox" className="mt-1 size-4 accent-[var(--accent)]" checked={picked.has(e.id)} onChange={() => toggle(e.id)} />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium">{e.name}</span>
                        <span className="block truncate font-mono text-[11px] text-ink-3">
                          {e.method} {e.path}
                        </span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          ) : null,
        )}
        <AddApi connections={usable} onAdded={async (id) => (await conns.reload(), toggle(id))} />
      </Panel>

      <ErrorText>{create.error}</ErrorText>
      <div className="mt-8 flex flex-wrap gap-3">
        <Button variant="ghost" onClick={onBack}>
          <ArrowLeft className="size-4" aria-hidden /> Back
        </Button>
        <Button
          variant="primary"
          disabled={!slug || picked.size === 0}
          pending={create.pending}
          onClick={() =>
            create.run(async () => {
              const r = await api.post<{ group: { id: string } }>('/control/groups', { displayName: name, slug, endpointIds: [...picked] })
              onCreated(r.group.id)
            })
          }
        >
          Create group with {picked.size} API{picked.size === 1 ? '' : 's'} <ArrowRight className="size-4" aria-hidden />
        </Button>
      </div>
    </>
  )
}

/** Add an API the customer subscribes to, from an example URL in the marketplace docs. */
function AddApi({ connections, onAdded }: { connections: Connection[]; onAdded: (endpointId: string) => void }) {
  const [open, setOpen] = useState(false)
  const [connectionId, setConnectionId] = useState('')
  const [name, setName] = useState('')
  const [supplier, setSupplier] = useState('')
  const [method, setMethod] = useState<'GET' | 'POST'>('GET')
  const [url, setUrl] = useState('')
  const [body, setBody] = useState('')
  const action = useAction()
  const marketplaces = connections.filter((c) => c.marketplace !== 'mock')
  const conn = connections.find((c) => c.id === connectionId) ?? marketplaces[0] ?? connections[0]

  if (!open) {
    return (
      <Button className="mt-5" onClick={() => setOpen(true)}>
        <Plus className="size-4" aria-hidden /> Add an API you subscribe to
      </Button>
    )
  }
  return (
    <form
      className="mt-5 grid gap-3 rounded-xl border border-line bg-surface-2 p-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault()
        void action.run(async () => {
          let u: URL
          try {
            u = new URL(url)
          } catch {
            throw new Error('Paste the full example URL from the API’s docs, including https://')
          }
          let parsedBody: Record<string, unknown> | undefined
          if (method === 'POST' && body.trim()) {
            try {
              parsedBody = JSON.parse(body)
            } catch {
              throw new Error('Example body is not valid JSON')
            }
          }
          const r = await api.post<{ endpoint: { id: string } }>('/control/imports', {
            connectionId: conn.id,
            name,
            supplier: supplier || name,
            method,
            baseUrl: u.origin,
            path: decodeURIComponent(u.pathname) || '/',
            staticHeaders: conn.marketplace === 'rapidapi' ? { 'X-RapidAPI-Host': u.hostname } : {},
            sampleRequest: { query: Object.fromEntries(u.searchParams), ...(parsedBody ? { body: parsedBody } : {}) },
          })
          setName('')
          setSupplier('')
          setUrl('')
          setBody('')
          setOpen(false)
          onAdded(r.endpoint.id)
        })
      }}
    >
      <Field label="Platform">
        <Select value={conn?.id ?? ''} onChange={(e) => setConnectionId(e.target.value)}>
          {connections.map((c) => (
            <option key={c.id} value={c.id}>
              {c.platform?.label ?? c.marketplace}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Name">
        <Input value={name} onChange={(e) => setName(e.target.value)} required placeholder="Instagram post lookup" />
      </Field>
      <div className="sm:col-span-2">
        <Field label="Example request URL" hint="Copy it from the API’s docs or playground, with an example value, e.g. https://example-api.p.rapidapi.com/post?code=abc123">
          <Input value={url} onChange={(e) => setUrl(e.target.value)} required className="font-mono text-xs" />
        </Field>
      </div>
      <Field label="Method">
        <Select value={method} onChange={(e) => setMethod(e.target.value as 'GET' | 'POST')}>
          <option>GET</option>
          <option>POST</option>
        </Select>
      </Field>
      <Field label="Provider (optional)" hint="Who really serves the data. Same supplier on two marketplaces = one backup, not two.">
        <Input value={supplier} onChange={(e) => setSupplier(e.target.value)} />
      </Field>
      {method === 'POST' && (
        <div className="sm:col-span-2">
          <Field label="Example JSON body">
            <Textarea rows={3} value={body} onChange={(e) => setBody(e.target.value)} placeholder='{"shortcode": "abc123"}' />
          </Field>
        </div>
      )}
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" variant="primary" pending={action.pending}>
          Add API
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
      <div className="sm:col-span-2">
        <ErrorText>{action.error}</ErrorText>
      </div>
    </form>
  )
}

/* ---------------------------------------------------------------- */
/* Step 5: AI normalises functions + editable example payloads        */
/* ---------------------------------------------------------------- */

function NormaliseStep({ groupId, onNext }: { groupId: string; onNext: () => void }) {
  const group = useApi<GroupDetail>(`/control/groups/${groupId}`)
  const status = useApi<{ aiAvailable: boolean; aiModel: string | null }>('/control/onboarding')
  const [consent, setConsent] = useState(false)
  const [results, setResults] = useState<Record<string, NormaliseResult | { error: string }>>({})
  const [running, setRunning] = useState<string | null>(null)
  const [pasting, setPasting] = useState<string | null>(null)
  const [pasteText, setPasteText] = useState('')
  const [proposal, setProposal] = useState<ProposalResult | null>(null)
  const [examples, setExamples] = useState<Record<string, string>>({})
  const save = useAction()
  const sources = (group.data?.sources ?? []).filter((s) => s.enabled)

  const runOne = async (sourceId: string, sample?: unknown) => {
    setRunning(sourceId)
    try {
      const r = await api.post<NormaliseResult>(`/control/groups/${groupId}/sources/${sourceId}/normalise`, sample === undefined ? { consent } : { sampleResponse: sample })
      setResults((m) => ({ ...m, [sourceId]: r }))
      if (r.operation && r.sampleInput) setExamples((e) => (e[r.operation!.slug] ? e : { ...e, [r.operation!.slug]: JSON.stringify(r.sampleInput, null, 2) }))
    } catch (e) {
      setResults((m) => ({ ...m, [sourceId]: { error: (e as Error).message } }))
    } finally {
      setRunning(null)
    }
  }
  const runAll = async () => {
    for (const s of sources) await runOne(s.id)
  }

  const done = sources.length > 0 && sources.every((s) => results[s.id] && !('error' in results[s.id]))
  useEffect(() => {
    if (!done) return
    void api.post<ProposalResult>(`/control/groups/${groupId}/functions/propose`).then(setProposal)
  }, [done, groupId])

  return (
    <>
      <StepHeader title="Normalise with AI">
        ark3 learns what each API returns and maps it to one standard request and response, so your app never has to change when an API does. Every
        mapping is tested before you can publish it.
      </StepHeader>
      {status.data && !status.data.aiAvailable && (
        <p className="mb-4 rounded-lg border border-warn/50 px-4 py-3 text-sm text-warn">
          AI isn’t configured on this server yet (no OPENAI_API_KEY), so only APIs with a built-in mapping can be normalised.
        </p>
      )}
      <Panel>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 size-4 accent-[var(--accent)]" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span>
            Allow ark3 to make <strong>one test request per API</strong> with my key, using its example parameters. Each uses one call of my quota
            with that provider.
          </span>
        </label>
        <ul className="mt-5 space-y-3">
          {sources.map((s) => {
            const r = results[s.id]
            return (
              <li key={s.id} className="rounded-xl border border-line p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium">{s.name}</p>
                    <p className="text-xs text-ink-3">{s.supplier}</p>
                  </div>
                  <div className="flex gap-2">
                    <Button onClick={() => setPasting(pasting === s.id ? null : s.id)}>Paste a sample</Button>
                    <Button variant="primary" disabled={!consent || running !== null} pending={running === s.id} onClick={() => void runOne(s.id)}>
                      <Sparkles className="size-4" aria-hidden /> Normalise
                    </Button>
                  </div>
                </div>
                {pasting === s.id && (
                  <div className="mt-3 space-y-2">
                    <Textarea rows={5} value={pasteText} onChange={(e) => setPasteText(e.target.value)} placeholder="Paste an example JSON response from the API’s docs" />
                    <Button
                      onClick={() => {
                        try {
                          const parsed = JSON.parse(pasteText)
                          setPasting(null)
                          setPasteText('')
                          void runOne(s.id, parsed)
                        } catch {
                          setResults((m) => ({ ...m, [s.id]: { error: 'That isn’t valid JSON.' } }))
                        }
                      }}
                    >
                      Use this sample
                    </Button>
                  </div>
                )}
                {r && 'error' in r && <p className="mt-3 text-sm text-bad">{r.error}</p>}
                {r && !('error' in r) && (
                  <div className="mt-3 space-y-2 text-sm">
                    <p className="flex flex-wrap items-center gap-2">
                      {r.valid ? <CheckCircle2 className="size-4 text-good" aria-hidden /> : <XCircle className="size-4 text-bad" aria-hidden />}
                      {r.operation ? (
                        <>
                          Maps to <code>{r.operation.functionSlug}</code> <span className="text-ink-3">({r.operation.title})</span>
                        </>
                      ) : (
                        'Doesn’t match a supported function yet'
                      )}
                      <Badge tone="neutral">{r.provenance?.kind === 'ai' ? `AI · ${r.provenance.model}` : 'built-in mapping'}</Badge>
                      {r.provenance?.sampleSource && <Badge tone="neutral">{r.provenance.sampleSource === 'live_call' ? '1 test request' : 'pasted sample'}</Badge>}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {r.tests.map((t) => (
                        <Badge key={t.name} tone={t.passed ? 'good' : 'bad'}>
                          {t.passed ? '✓' : '✕'} {t.name}
                          {t.detail ? `: ${t.detail}` : ''}
                        </Badge>
                      ))}
                    </div>
                    {r.notes && <p className="text-xs text-ink-3">{r.notes}</p>}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
        {sources.length > 1 && (
          <Button className="mt-4" disabled={!consent || running !== null} onClick={() => void runAll()}>
            {running ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Sparkles className="size-4" aria-hidden />} Normalise all
          </Button>
        )}
      </Panel>

      {proposal && proposal.proposals.length > 0 && (
        <Panel className="mt-4">
          <h2 className="font-semibold">Your functions</h2>
          <p className="mt-1 text-sm text-ink-3">Edit the example payload if you like. It’s used for testing and shown in your docs.</p>
          <div className="mt-4 space-y-4">
            {proposal.proposals.map((p) => {
              const valid = p.candidates.filter((c) => c.valid)
              return (
                <div key={p.operation} className="rounded-xl border border-line p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p>
                      <code className="font-semibold">{p.functionSlug}</code> <span className="text-sm text-ink-3">{p.title}</span>
                    </p>
                    <Badge tone={p.coverage.failureDomains >= 2 ? 'good' : 'warn'}>
                      {p.coverage.failureDomains} independent provider{p.coverage.failureDomains === 1 ? '' : 's'}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-ink-3">Served by {valid.map((c) => c.provider).join(', ') || 'no valid sources yet'}</p>
                  <Field label="Example payload">
                    <Textarea rows={3} value={examples[p.operation] ?? '{}'} onChange={(e) => setExamples((x) => ({ ...x, [p.operation]: e.target.value }))} />
                  </Field>
                </div>
              )
            })}
          </div>
          <ErrorText>{save.error}</ErrorText>
          <Button
            variant="primary"
            className="mt-5"
            pending={save.pending}
            onClick={() =>
              save.run(async () => {
                for (const p of proposal.proposals) {
                  const ids = p.candidates.filter((c) => c.valid).map((c) => c.groupSourceId)
                  if (!ids.length) continue
                  let exampleInput: Record<string, string> | undefined
                  try {
                    exampleInput = JSON.parse(examples[p.operation] ?? '{}')
                  } catch {
                    throw new Error(`Example payload for ${p.functionSlug} is not valid JSON`)
                  }
                  await api.post(`/control/groups/${groupId}/functions`, { operation: p.operation, groupSourceIds: ids, exampleInput })
                }
                onNext()
              })
            }
          >
            Save functions and continue <ArrowRight className="size-4" aria-hidden />
          </Button>
        </Panel>
      )}
    </>
  )
}

/* ---------------------------------------------------------------- */
/* Step 6: ark3 API key for the group                                 */
/* ---------------------------------------------------------------- */

function KeyStep({ groupId, onNext }: { groupId: string; onNext: () => void }) {
  const group = useApi<GroupDetail>(`/control/groups/${groupId}`)
  const [secret, setSecret] = useState<string | null>(null)
  const action = useAction()
  return (
    <>
      <StepHeader title="Your API key for this group">
        This key can only call <strong>{group.data?.group.display_name ?? 'this group'}</strong>. It’s shown once and we only store a hash, so copy
        it somewhere safe.
      </StepHeader>
      <Panel>
        {secret ? (
          <>
            <Code copy>{secret}</Code>
            <p className="mt-3 text-sm text-ink-3">You can create, scope and revoke more keys any time under Account.</p>
          </>
        ) : (
          <Button
            variant="primary"
            pending={action.pending}
            onClick={() =>
              action.run(async () => {
                const r = await api.post<{ secret: string }>('/control/keys', { name: `${group.data?.group.display_name ?? 'Group'} key`, groups: [groupId] })
                setSecret(r.secret)
              })
            }
          >
            Create API key
          </Button>
        )}
        <ErrorText>{action.error}</ErrorText>
      </Panel>
      <Button variant="primary" className="mt-8" disabled={!secret} onClick={onNext}>
        I’ve saved it, continue <ArrowRight className="size-4" aria-hidden />
      </Button>
    </>
  )
}

/* ---------------------------------------------------------------- */
/* Step 7: testing and publish                                        */
/* ---------------------------------------------------------------- */

interface TestResult {
  status: number
  body: unknown
  attempts: Array<{ seq: number; provider: string; classification: string; httpStatus: number | null; durationMs: number }>
}

function TestStep({ groupId }: { groupId: string }) {
  const navigate = useNavigate()
  const group = useApi<GroupDetail>(`/control/groups/${groupId}`)
  const fns = group.data?.functions ?? []
  const allPublished = fns.length > 0 && fns.every((f) => f.status === 'published')
  return (
    <>
      <StepHeader title="Test, then publish">Run each function with its example payload against your real APIs. When you’re happy, publish it to make the endpoint live.</StepHeader>
      <div className="space-y-4">
        {fns.map((f) => (
          <FunctionTester key={f.id} groupId={groupId} fn={f} baseUrl={group.data!.group.base_url} onPublished={group.reload} />
        ))}
        {fns.length === 0 && <ErrorText>No functions were saved for this group. Go back a step to normalise its APIs.</ErrorText>}
      </div>
      <Button variant="primary" className="mt-8" disabled={!allPublished} onClick={() => navigate(`/app/groups/${groupId}`)}>
        Finish and open the group <ArrowRight className="size-4" aria-hidden />
      </Button>
    </>
  )
}

function FunctionTester({ groupId, fn, baseUrl, onPublished }: { groupId: string; fn: GroupDetail['functions'][number]; baseUrl: string; onPublished: () => Promise<void> }) {
  const detail = useApi<{ function: { example_input: Record<string, string> | null } }>(`/control/groups/${groupId}/functions/${fn.id}`)
  const [payload, setPayload] = useState('')
  const [result, setResult] = useState<TestResult | null>(null)
  const test = useAction()
  const publish = useAction()
  useEffect(() => {
    if (detail.data && !payload) setPayload(JSON.stringify(detail.data.function.example_input ?? {}, null, 2))
  }, [detail.data]) // eslint-disable-line react-hooks/exhaustive-deps
  const published = fn.status === 'published'
  const curl = useMemo(() => {
    let compact = payload
    try {
      compact = JSON.stringify(JSON.parse(payload))
    } catch {
      /* show as typed */
    }
    return `curl -X POST ${baseUrl}/${fn.slug} \\\n  -H "Authorization: Bearer $ARK3_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '${compact}'`
  }, [payload, baseUrl, fn.slug])

  const parsed = () => {
    try {
      return JSON.parse(payload) as Record<string, string>
    } catch {
      throw new Error('Example payload is not valid JSON')
    }
  }

  return (
    <Panel>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p>
          <code className="text-lg font-semibold">{fn.slug}</code> <span className="text-sm text-ink-3">{fn.operation}</span>
        </p>
        <Badge tone={published ? 'good' : 'neutral'}>{published ? '● live' : 'draft'}</Badge>
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="space-y-3">
          <Field label="Example payload">
            <Textarea rows={4} value={payload} onChange={(e) => setPayload(e.target.value)} />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button
              pending={test.pending}
              onClick={() =>
                test.run(async () => {
                  const input = parsed()
                  await api.patch(`/control/groups/${groupId}/functions/${fn.id}`, { exampleInput: input })
                  setResult(await api.post<TestResult>(`/control/groups/${groupId}/functions/${fn.id}/test`, { input, draft: !published }))
                })
              }
            >
              Run test
            </Button>
            {!published && (
              <Button
                variant="primary"
                disabled={!result || result.status !== 200}
                pending={publish.pending}
                onClick={() =>
                  publish.run(async () => {
                    await api.post(`/control/groups/${groupId}/functions/${fn.id}/publish`)
                    await onPublished()
                  })
                }
              >
                Publish
              </Button>
            )}
          </div>
          {!result && !published && <p className="text-xs text-ink-3">Run a passing test to enable Publish.</p>}
          <ErrorText>{test.error ?? publish.error}</ErrorText>
          {published && (
            <div>
              <div className="mb-1 flex items-center justify-between">
                <span className="text-xs text-ink-3">Call it from your app</span>
                <CopyButton text={curl} />
              </div>
              <Code>{curl}</Code>
            </div>
          )}
        </div>
        <div>
          {result ? (
            <div className="space-y-2">
              <p className="text-sm">
                Response · <span className={result.status === 200 ? 'text-good' : 'text-bad'}>HTTP {result.status}</span>
              </p>
              <ol className="space-y-1 text-xs">
                {result.attempts.map((a) => (
                  <li key={a.seq} className="flex flex-wrap gap-2">
                    <Badge tone={a.classification === 'ok' ? 'good' : 'bad'}>{a.classification}</Badge>
                    <span>{a.provider}</span>
                    <span className="text-ink-3">{a.durationMs} ms</span>
                  </li>
                ))}
              </ol>
              <Code>{JSON.stringify(result.body, null, 2)}</Code>
            </div>
          ) : (
            <div className="grid h-full min-h-32 place-items-center rounded-xl border border-dashed border-line text-sm text-ink-3">The response will appear here</div>
          )}
        </div>
      </div>
    </Panel>
  )
}
