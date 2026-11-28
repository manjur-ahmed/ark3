import { ArrowLeft, ArrowRight, Check, CheckCircle2, Loader2, XCircle } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { Badge, Button, Code, CopyButton, ErrorText, Field, Input, Textarea } from '../components/ui'
import { api, DASHBOARD_ENABLED, type Connection, type GroupDetail, type TraceRow } from '../lib/api'
import { useAction, useApi } from '../lib/hooks'
import { useSession } from '../lib/session'

// Register -> connect platforms -> account/groups -> create group -> AI
// normalise + example payloads -> group key -> test & publish.

const STEPS = [
  { id: 'register', label: 'Register' },
  { id: 'connect', label: 'Connect platform' },
  { id: 'group', label: 'API group' },
  { id: 'links', label: 'API links' },
  { id: 'code', label: 'Code snippet' },
  { id: 'test', label: 'Test & publish' },
] as const
type StepId = (typeof STEPS)[number]['id']

export function Onboarding() {
  const { me, loading } = useSession()
  const [params, setParams] = useSearchParams()
  const raw = params.get('step')
  const step = (!raw || raw === 'apis' || raw === 'workspace' ? 'connect' : raw === 'normalise' || raw === 'functions' || raw === 'key' ? 'code' : raw) as StepId
  const groupId = params.get('group')
  const go = (s: StepId, extra: Record<string, string> = {}) => {
    const next: Record<string, string> = { step: s, ...extra }
    if (groupId && !('group' in extra) && s !== 'connect') next.group = groupId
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
          {step === 'connect' && <ConnectStep onNext={() => go('group')} />}
          {step === 'group' && (
            <GroupStep groupId={groupId} onCreated={(id) => go('group', { group: id })} onBack={() => go('connect')} onNext={() => go('links')} />
          )}
          {step === 'links' && groupId && (
            <LinksStep
              onBack={() => go('group')}
              onNext={(u) => {
                // Start building functions in the background, then move straight on to the snippet.
                void api.post('/control/quickstart/build', { groupId, urls: u })
                go('code')
              }}
            />
          )}
          {step === 'code' && groupId && <CodeStep groupId={groupId} onNext={() => go('test')} />}
          {step === 'test' && groupId && <TestStep groupId={groupId} />}
          {['links', 'code', 'test'].includes(step) && !groupId && <ErrorText>Choose or create a group first.</ErrorText>}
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
/* Step 2: connect platform (API keys only)                           */
/* ---------------------------------------------------------------- */

function ConnectStep({ onNext }: { onNext: () => void }) {
  const conns = useApi<{ connections: Connection[] }>('/control/connections')
  const rapid = (conns.data?.connections ?? []).find((c) => c.marketplace === 'rapidapi')
  const [key, setKey] = useState('')
  const action = useAction()
  return (
    <>
      <StepHeader title="Connect your platform">
        Enter the API key for each marketplace you use. ark3 only uses it to call APIs you subscribe to, on your plan. It’s encrypted at rest and
        only ever shown masked.
      </StepHeader>
      <div className="grid gap-4 md:grid-cols-3">
        <Panel className="md:col-span-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">RapidAPI</h2>
            {rapid && <Badge tone="good">✓ key saved · {rapid.secret}</Badge>}
          </div>
          <p className="mt-1 text-sm text-ink-3">One key covers every API you’re subscribed to on RapidAPI.</p>
          <form
            className="mt-4 flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              void action.run(async () => {
                await api.post('/control/quickstart/import', { rapidApiKey: key })
                setKey('')
                await conns.reload()
              })
            }}
          >
            <Input type="password" autoComplete="off" required value={key} onChange={(e) => setKey(e.target.value)} placeholder={rapid ? 'Replace your RapidAPI key' : 'Your X-RapidAPI-Key'} className="min-w-0 flex-1" />
            <Button type="submit" variant={rapid ? 'secondary' : 'primary'} pending={action.pending}>
              {rapid ? 'Replace key' : 'Save key'}
            </Button>
          </form>
          <ErrorText>{action.error}</ErrorText>
        </Panel>
        {['Zyla API Hub', 'APILayer'].map((name) => (
          <Panel key={name} className="opacity-70">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-semibold">{name}</h2>
              <Badge>coming soon</Badge>
            </div>
          </Panel>
        ))}
      </div>
      <div className="mt-8 flex items-center gap-3">
        <Button variant="primary" disabled={!rapid} onClick={onNext}>
          Continue <ArrowRight className="size-4" aria-hidden />
        </Button>
        {!rapid && <span className="text-sm text-ink-3">Save a key to continue.</span>}
      </div>
    </>
  )
}

/* ---------------------------------------------------------------- */
/* Step 3: API group (name, endpoint, key)                            */
/* ---------------------------------------------------------------- */

const slugify = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)

function GroupStep({ groupId, onCreated, onBack, onNext }: { groupId: string | null; onCreated: (id: string) => void; onBack: () => void; onNext: () => void }) {
  const { me } = useSession()
  const group = useApi<GroupDetail>(groupId ? `/control/groups/${groupId}` : null)
  const [name, setName] = useState('')
  const [secret, setSecret] = useState<string | null>(null)
  const create = useAction()
  const keyAction = useAction()
  const slug = slugify(name)
  const endpoint = group.data ? group.data.group.base_url : `${me?.gatewayBaseUrl}/${slug || 'your-group'}`

  return (
    <>
      <StepHeader title="Create your API group">Name it, and you get one stable endpoint and an API key for it. Your app will call this endpoint.</StepHeader>
      <Panel>
        <div className="space-y-5">
          <Field label="Group name">
            {group.data ? (
              <Input value={group.data.group.display_name} readOnly disabled />
            ) : (
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Vinted APIs" autoFocus maxLength={80} />
            )}
          </Field>
          <Field label="Endpoint">
            <div className="flex items-center gap-2 rounded-md border border-line bg-surface-2 px-3 py-2">
              <code className="min-w-0 flex-1 truncate text-xs text-ink-2">{endpoint}</code>
              {(group.data || slug) && <CopyButton text={endpoint} />}
            </div>
          </Field>
          {!group.data && (
            <Button
              variant="primary"
              disabled={!slug}
              pending={create.pending}
              onClick={() =>
                create.run(async () => {
                  const r = await api.post<{ group: { id: string } }>('/control/groups', { displayName: name, slug })
                  onCreated(r.group.id)
                })
              }
            >
              Create group
            </Button>
          )}
          <ErrorText>{create.error}</ErrorText>

          {group.data && (
            <div className="space-y-1">
              <p className="text-sm font-medium">API key</p>
              {secret ? (
                <Code copy>{secret}</Code>
              ) : (
                <div>
                  <Button
                    variant="primary"
                    pending={keyAction.pending}
                    onClick={() =>
                      keyAction.run(async () => {
                        const r = await api.post<{ secret: string }>('/control/keys', { name: `${group.data!.group.display_name} key`, groups: [group.data!.group.id] })
                        setSecret(r.secret)
                      })
                    }
                  >
                    Generate API key
                  </Button>
                  <ErrorText>{keyAction.error}</ErrorText>
                </div>
              )}
              <p className="text-xs text-ink-3">Can only call this group. Shown once; we only store a hash.</p>
            </div>
          )}
        </div>
      </Panel>
      <div className="mt-8 flex flex-wrap items-center gap-3">
        <Button variant="ghost" onClick={onBack}>
          <ArrowLeft className="size-4" aria-hidden /> Back
        </Button>
        <Button variant="primary" disabled={!group.data || !secret} onClick={onNext}>
          I’ve saved my key, continue <ArrowRight className="size-4" aria-hidden />
        </Button>
      </div>
    </>
  )
}

/* ---------------------------------------------------------------- */
/* Step 4: API links                                                  */
/* ---------------------------------------------------------------- */

interface ImportResult {
  apis: Array<{ url: string; title: string; host: string; endpoints: number; withExamples: number }>
  errors: Array<{ url: string; message: string }>
}

function LinksStep({ onBack, onNext }: { onBack: () => void; onNext: (urls: string[]) => void }) {
  const [links, setLinks] = useState('')
  const [result, setResult] = useState<ImportResult | null>(null)
  const action = useAction()
  const urls = links
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  return (
    <>
      <StepHeader title="Add your API links">Paste the RapidAPI link of each API you’re subscribed to, one per line.</StepHeader>
      <Panel>
        <Textarea
          rows={6}
          aria-label="API links"
          value={links}
          onChange={(e) => {
            setLinks(e.target.value)
            setResult(null)
          }}
          placeholder={'https://rapidapi.com/provider/api/first-api\nhttps://rapidapi.com/provider/api/second-api'}
          className="font-mono text-xs"
        />
        {result && (
          <ul className="mt-4 space-y-2 text-sm">
            {result.apis.map((a) => (
              <li key={a.url} className="flex flex-wrap items-center gap-2">
                <CheckCircle2 className="size-4 text-good" aria-hidden />
                <span className="font-medium">{a.title}</span>
                <span className="text-ink-3">{a.endpoints} endpoints</span>
              </li>
            ))}
            {result.errors.map((e) => (
              <li key={e.url} className="flex flex-wrap items-center gap-2 text-bad">
                <XCircle className="size-4" aria-hidden />
                <span className="break-all">{e.url}</span>: {e.message}
              </li>
            ))}
          </ul>
        )}
        <ErrorText>{action.error}</ErrorText>
      </Panel>
      <div className="mt-8 flex flex-wrap items-center gap-3">
        <Button variant="ghost" onClick={onBack}>
          <ArrowLeft className="size-4" aria-hidden /> Back
        </Button>
        <Button
          variant="primary"
          disabled={urls.length === 0}
          pending={action.pending}
          onClick={() =>
            action.run(async () => {
              const r = await api.post<ImportResult>('/control/quickstart/import', { urls })
              setResult(r)
              if (r.apis.length && !r.errors.length) onNext(r.apis.map((a) => a.url))
            })
          }
        >
          {action.pending ? 'Reading your APIs…' : 'Continue'} <ArrowRight className="size-4" aria-hidden />
        </Button>
        {result && result.errors.length > 0 && result.apis.length > 0 && (
          <Button onClick={() => onNext(result.apis.map((a) => a.url))}>Continue with the {result.apis.length} that worked</Button>
        )}
      </div>
    </>
  )
}

/* ---------------------------------------------------------------- */
/* Build status (functions are built in the background)               */
/* ---------------------------------------------------------------- */

type GroupWithBuild = GroupDetail & { group: GroupDetail['group'] & { build_status: 'building' | 'ready' | 'failed' | null; build_error: string | null; last_ping_at: string | null } }

/** Polls the group every few seconds while something is pending. */
function useGroupPoll(groupId: string, keepPolling: (g: GroupWithBuild | null) => boolean) {
  const group = useApi<GroupWithBuild>(`/control/groups/${groupId}`)
  const poll = keepPolling(group.data)
  useEffect(() => {
    if (!poll) return
    const t = setInterval(() => void group.reload(), 3000)
    return () => clearInterval(t)
  }, [poll]) // eslint-disable-line react-hooks/exhaustive-deps
  return group
}

function BuildStatus({ group, onRetry }: { group: GroupWithBuild | null; onRetry?: () => void }) {
  const status = group?.group.build_status
  const count = group?.functions.length ?? 0
  if (status === 'ready')
    return (
      <div className="flex items-center gap-3 rounded-xl border border-good/40 bg-good/[0.05] px-4 py-3 text-sm">
        <CheckCircle2 className="size-5 text-good" aria-hidden />
        <span>
          <strong>{count} function{count === 1 ? '' : 's'} built:</strong>{' '}
          <span className="font-mono text-xs text-ink-2">{group!.functions.map((f) => f.slug).join(', ')}</span>
        </span>
      </div>
    )
  if (status === 'failed')
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-bad/40 px-4 py-3 text-sm text-bad">
        <XCircle className="size-5" aria-hidden />
        <span className="flex-1">Building your functions failed: {group?.group.build_error}</span>
        {onRetry && <Button onClick={onRetry}>Try again</Button>}
      </div>
    )
  return (
    <div className="flex items-center gap-3 rounded-xl border border-line bg-surface-2 px-4 py-3 text-sm text-ink-2">
      <Loader2 className="size-5 animate-spin text-accent" aria-hidden />
      <span>
        <strong className="text-ink">Building your functions…</strong> ark3’s AI is mapping your APIs and checking every mapping against their docs.
        This takes a minute or two; carry on meanwhile.
      </span>
    </div>
  )
}

/* ---------------------------------------------------------------- */
/* Step 5: code snippet (generic auth call, no function needed)       */
/* ---------------------------------------------------------------- */

type Lang = 'curl' | 'js' | 'python'
const LANGS: Array<[Lang, string]> = [
  ['curl', 'cURL'],
  ['js', 'JavaScript'],
  ['python', 'Python'],
]

function checkSnippet(lang: Lang, url: string) {
  if (lang === 'curl') return `curl ${url} \\\n  -H "Authorization: Bearer $ARK3_KEY"`
  if (lang === 'js')
    return `const res = await fetch('${url}', {\n  headers: { Authorization: \`Bearer \${process.env.ARK3_KEY}\` },\n})\nconsole.log(await res.json()) // { ok: true, group: '…', functions: [...] }`
  return `import os, requests\n\nres = requests.get(\n    "${url}",\n    headers={"Authorization": f"Bearer {os.environ['ARK3_KEY']}"},\n    timeout=10,\n)\nprint(res.json())  # {'ok': True, 'group': '…', 'functions': [...]}`
}

function functionSnippet(lang: Lang, url: string, payload: Record<string, string>) {
  const json = JSON.stringify(payload)
  if (lang === 'curl')
    return `curl -X POST ${url} \\\n  -H "Authorization: Bearer $ARK3_KEY" \\\n  -H "Content-Type: application/json" \\\n  -H "X-Ark3-Test: true" \\\n  -d '${json}'`
  if (lang === 'js')
    return `const res = await fetch('${url}', {\n  method: 'POST',\n  headers: {\n    Authorization: \`Bearer \${process.env.ARK3_KEY}\`,\n    'Content-Type': 'application/json',\n    'X-Ark3-Test': 'true', // remove after publishing\n  },\n  body: JSON.stringify(${json}),\n})\nconst { data, meta } = await res.json()`
  return `import os, requests\n\nres = requests.post(\n    "${url}",\n    headers={\n        "Authorization": f"Bearer {os.environ['ARK3_KEY']}",\n        "X-Ark3-Test": "true",  # remove after publishing\n    },\n    json=${json},\n    timeout=10,\n)\ndata = res.json()["data"]`
}

function LangTabs({ lang, setLang }: { lang: Lang; setLang: (l: Lang) => void }) {
  return (
    <div className="flex gap-1 border-b border-line" role="tablist">
      {LANGS.map(([id, label]) => (
        <button key={id} role="tab" aria-selected={lang === id} onClick={() => setLang(id)} className={`-mb-px border-b-2 px-3 py-2 text-sm ${lang === id ? 'border-accent text-ink' : 'border-transparent text-ink-3 hover:text-ink'}`}>
          {label}
        </button>
      ))}
    </div>
  )
}

function CodeStep({ groupId, onNext }: { groupId: string; onNext: () => void }) {
  const group = useGroupPoll(groupId, (g) => !g || g.group.build_status === 'building')
  const [lang, setLang] = useState<Lang>('curl')
  const retry = useAction()
  const url = group.data?.group.base_url ?? ''
  return (
    <>
      <StepHeader title="Add ark3 to your app">
        While your functions build, add this call to your app. It checks that your app can reach ark3 with your key; no function needed yet. Use
        the API key from the group step as ARK3_KEY.
      </StepHeader>
      <BuildStatus group={group.data} onRetry={() => void retry.run(async () => (await api.post('/control/quickstart/build', { groupId }), await group.reload()))} />
      <Panel className="mt-4">
        <LangTabs lang={lang} setLang={setLang} />
        <div className="mt-4">{url ? <Code copy>{checkSnippet(lang, url)}</Code> : <p className="text-sm text-ink-3">Loading…</p>}</div>
      </Panel>
      <Button variant="primary" className="mt-8" onClick={onNext}>
        I’ve added the snippet <ArrowRight className="size-4" aria-hidden />
      </Button>
    </>
  )
}

/* ---------------------------------------------------------------- */
/* Step 6: test & publish                                             */
/* ---------------------------------------------------------------- */

function TestCard({ n, title, state, children }: { n: number; title: string; state: 'waiting' | 'passed' | 'blocked'; children?: ReactNode }) {
  return (
    <Panel>
      <div className="flex items-center gap-3">
        <span className={`grid size-7 place-items-center rounded-full text-sm font-semibold ${state === 'passed' ? 'bg-good/15 text-good' : 'bg-surface-2 text-ink-2'}`}>
          {state === 'passed' ? <Check className="size-4" aria-hidden /> : n}
        </span>
        <h2 className="flex-1 font-semibold">{title}</h2>
        {state === 'passed' && <Badge tone="good">passed</Badge>}
        {state === 'waiting' && <Loader2 className="size-4 animate-spin text-ink-3" aria-hidden />}
      </div>
      {children && <div className="mt-4">{children}</div>}
    </Panel>
  )
}

function TestStep({ groupId }: { groupId: string }) {
  const navigate = useNavigate()
  const group = useGroupPoll(groupId, (g) => !g || g.group.build_status === 'building' || !g.group.last_ping_at)
  const g = group.data
  const connected = Boolean(g?.group.last_ping_at)
  const ready = g?.group.build_status === 'ready'
  const drafts = (g?.functions ?? []).filter((f) => f.status !== 'unpublished')
  const [fnId, setFnId] = useState<string | null>(null)
  const fn = drafts.find((f) => f.id === fnId) ?? drafts[0]
  const detail = useApi<{ function: { example_input: Record<string, string> | null; url: string } }>(fn ? `/control/groups/${groupId}/functions/${fn.id}` : null)
  const [lang, setLang] = useState<Lang>('curl')
  const [startedAt] = useState(() => new Date(Date.now() - 5_000).toISOString())
  const [last, setLast] = useState<{ status: number; code: string | null } | null>(null)
  const [fnPassed, setFnPassed] = useState(false)
  const retry = useAction()
  const publish = useAction()

  // Function test: wait for a successful call to the chosen function from the app.
  useEffect(() => {
    if (!ready || !connected || !fn || fnPassed) return
    const check = async () => {
      const r = await api.get<{ requests: TraceRow[] }>(`/control/requests?groupId=${groupId}&limit=20`)
      const mine = r.requests.filter((t) => t.function_slug === fn.slug && t.created_at >= startedAt)
      if (mine.some((t) => t.http_status === 200)) setFnPassed(true)
      else if (mine[0]) setLast({ status: mine[0].http_status, code: mine[0].error_code })
    }
    void check()
    const t = setInterval(() => void check(), 3000)
    return () => clearInterval(t)
  }, [ready, connected, fn?.id, fnPassed]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <StepHeader title="Test, then publish">Run your app to make the calls below. Each test passes when ark3 sees the call arrive.</StepHeader>
      <div className="space-y-4">
        <TestCard n={1} title="Your app can reach ark3" state={connected ? 'passed' : 'waiting'}>
          {!connected && <p className="text-sm text-ink-3">Waiting for the call from the code snippet step… run your app (or the snippet) now.</p>}
        </TestCard>

        {!ready && (
          <BuildStatus group={g} onRetry={() => void retry.run(async () => (await api.post('/control/quickstart/build', { groupId }), await group.reload()))} />
        )}

        <TestCard n={2} title="Call a function" state={fnPassed ? 'passed' : ready && connected ? 'waiting' : 'blocked'}>
          {!ready ? (
            <p className="text-sm text-ink-3">Available once your functions are built.</p>
          ) : !connected ? (
            <p className="text-sm text-ink-3">Available once test 1 passes.</p>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {drafts.map((f) => (
                  <button
                    key={f.id}
                    onClick={() => {
                      setFnId(f.id)
                      setLast(null)
                    }}
                    className={`rounded-full border px-3 py-1 font-mono text-xs ${f.id === fn?.id ? 'border-accent text-accent' : 'border-line text-ink-2 hover:text-ink'}`}
                  >
                    {f.slug}
                  </button>
                ))}
              </div>
              <LangTabs lang={lang} setLang={setLang} />
              {detail.data ? <Code copy>{functionSnippet(lang, detail.data.function.url, detail.data.function.example_input ?? {})}</Code> : <p className="text-sm text-ink-3">Loading…</p>}
              <p className="text-xs text-ink-3">The X-Ark3-Test header lets your key call functions before they’re published. Remove it after publishing.</p>
              {!fnPassed && last && (
                <p className="text-sm text-warn">
                  Last call returned HTTP {last.status}
                  {last.code ? ` (${last.code})` : ''}. Waiting for a successful one…
                </p>
              )}
            </div>
          )}
        </TestCard>
      </div>
      <ErrorText>{publish.error}</ErrorText>
      <Button
        variant="primary"
        className="mt-8"
        disabled={!fnPassed}
        pending={publish.pending}
        onClick={() =>
          publish.run(async () => {
            for (const f of drafts.filter((x) => x.status !== 'published')) await api.post(`/control/groups/${groupId}/functions/${f.id}/publish`)
            navigate('/app')
          })
        }
      >
        Publish {drafts.length} function{drafts.length === 1 ? '' : 's'} and go to your dashboard <ArrowRight className="size-4" aria-hidden />
      </Button>
    </>
  )
}
