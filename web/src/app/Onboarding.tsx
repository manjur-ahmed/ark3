import { ArrowLeft, ArrowRight, Check, CheckCircle2, Loader2, Sparkles, XCircle } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { Badge, Button, Code, CopyButton, ErrorText, Field, Input, Textarea } from '../components/ui'
import { api, DASHBOARD_ENABLED, type Connection, type GroupDetail, type ProposalResult } from '../lib/api'
import { useAction, useApi } from '../lib/hooks'
import { useSession } from '../lib/session'

// Register -> connect platforms -> account/groups -> create group -> AI
// normalise + example payloads -> group key -> test & publish.

const STEPS = [
  { id: 'register', label: 'Register' },
  { id: 'apis', label: 'Add your APIs' },
  { id: 'group', label: 'Create API Group' },
  { id: 'functions', label: 'Functions' },
  { id: 'key', label: 'API key' },
  { id: 'test', label: 'Test & publish' },
] as const
type StepId = (typeof STEPS)[number]['id']

export function Onboarding() {
  const { me, loading } = useSession()
  const [params, setParams] = useSearchParams()
  const raw = params.get('step')
  const step = (raw === 'connect' || raw === 'workspace' || !raw ? 'apis' : raw === 'normalise' ? 'functions' : raw) as StepId
  const groupId = params.get('group')
  const go = (s: StepId, extra: Record<string, string> = {}) => {
    const next: Record<string, string> = { step: s, ...extra }
    if (groupId && !('group' in extra) && s !== 'apis' && s !== 'group') next.group = groupId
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
          {step === 'apis' && <ApisStep onNext={() => go('group')} />}
          {step === 'group' && <GroupStep onBack={() => go('apis')} onCreated={(id) => go('functions', { group: id })} />}
          {step === 'functions' && groupId && <FunctionsStep groupId={groupId} onNext={() => go('key')} />}
          {step === 'key' && groupId && <KeyStep groupId={groupId} onNext={() => go('test')} />}
          {step === 'test' && groupId && <TestStep groupId={groupId} />}
          {['functions', 'key', 'test'].includes(step) && !groupId && <ErrorText>Choose or create a group first.</ErrorText>}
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
/* Step 2: add your APIs (RapidAPI key + listing links)               */
/* ---------------------------------------------------------------- */

interface ImportResult {
  apis: Array<{ url: string; title: string; host: string; endpoints: number; withExamples: number }>
  errors: Array<{ url: string; message: string }>
}

function ApisStep({ onNext }: { onNext: () => void }) {
  const conns = useApi<{ connections: Connection[] }>('/control/connections')
  const rapid = (conns.data?.connections ?? []).find((c) => c.marketplace === 'rapidapi')
  const [key, setKey] = useState('')
  const [links, setLinks] = useState('')
  const [result, setResult] = useState<ImportResult | null>(null)
  const action = useAction()
  const urls = links
    .split(/[\s,]+/)
    .map((l) => l.trim())
    .filter(Boolean)
  const imported = (rapid?.endpoints.length ?? 0) > 0

  return (
    <>
      <StepHeader title="Add your APIs">
        Paste the RapidAPI links of the APIs you’re subscribed to. ark3 reads their endpoints and docs, and your key is used only to call them on
        your behalf. It’s encrypted at rest and only ever shown masked.
      </StepHeader>
      <Panel>
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault()
            void action.run(async () => {
              const r = await api.post<ImportResult>('/control/quickstart/import', { ...(key ? { rapidApiKey: key } : {}), urls })
              setResult(r)
              setKey('')
              await conns.reload()
            })
          }}
        >
          <Field label="RapidAPI key" hint={rapid ? `Saved: ${rapid.secret}. Enter a new one only to replace it.` : 'One key covers every API you subscribe to on RapidAPI.'}>
            <Input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} required={!rapid} placeholder={rapid ? 'Keep current key' : 'Your X-RapidAPI-Key'} />
          </Field>
          <Field label="API links" hint="One per line, e.g. https://rapidapi.com/provider/api/name">
            <Textarea rows={4} value={links} onChange={(e) => setLinks(e.target.value)} required placeholder={'https://rapidapi.com/…/api/…\nhttps://rapidapi.com/…/api/…'} className="font-mono text-xs" />
          </Field>
          <Button type="submit" variant="primary" pending={action.pending} disabled={urls.length === 0}>
            {action.pending ? 'Reading your APIs…' : 'Add APIs'}
          </Button>
        </form>
        <ErrorText>{action.error}</ErrorText>
        {result && (
          <ul className="mt-5 space-y-2 text-sm">
            {result.apis.map((a) => (
              <li key={a.url} className="flex flex-wrap items-center gap-2 rounded-lg border border-line p-3">
                <CheckCircle2 className="size-4 text-good" aria-hidden />
                <span className="font-medium">{a.title}</span>
                <span className="text-ink-3">
                  {a.endpoints} endpoints{a.withExamples ? `, ${a.withExamples} with documented examples` : ', no documented examples'}
                </span>
              </li>
            ))}
            {result.errors.map((e) => (
              <li key={e.url} className="flex flex-wrap items-center gap-2 rounded-lg border border-bad/40 p-3 text-bad">
                <XCircle className="size-4" aria-hidden />
                <span className="break-all">{e.url}</span>: {e.message}
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <div className="mt-8 flex items-center gap-3">
        <Button variant="primary" disabled={!imported} onClick={onNext}>
          Continue <ArrowRight className="size-4" aria-hidden />
        </Button>
        {!imported && <span className="text-sm text-ink-3">Add at least one API to continue.</span>}
      </div>
    </>
  )
}

/* ---------------------------------------------------------------- */
/* Step 3: create API group (name + endpoint)                         */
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
  const [name, setName] = useState('')
  const create = useAction()
  const slug = slugify(name)
  return (
    <>
      <StepHeader title="Create API Group">Your app will call one endpoint for this group. ark3’s AI then works out the functions your APIs have in common.</StepHeader>
      <Panel>
        <div className="space-y-4">
          <Field label="Group name">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Vinted APIs" autoFocus maxLength={80} />
          </Field>
          <Field label="Group endpoint">
            <div className="flex items-center gap-2 rounded-md border border-line bg-surface-2 px-3 py-2">
              <code className="min-w-0 flex-1 truncate text-xs text-ink-2">
                {me?.gatewayBaseUrl}/{slug || 'your-group'}
              </code>
              {slug && <CopyButton text={`${me?.gatewayBaseUrl}/${slug}`} />}
            </div>
          </Field>
        </div>
        <ErrorText>{create.error}</ErrorText>
        {create.pending && (
          <p className="mt-4 flex items-center gap-2 text-sm text-ink-2">
            <Loader2 className="size-4 animate-spin" aria-hidden /> Designing your functions and checking every mapping against your APIs’ docs. This
            takes about a minute.
          </p>
        )}
      </Panel>
      <div className="mt-8 flex flex-wrap gap-3">
        <Button variant="ghost" onClick={onBack} disabled={create.pending}>
          <ArrowLeft className="size-4" aria-hidden /> Back
        </Button>
        <Button
          variant="primary"
          disabled={!slug}
          pending={create.pending}
          onClick={() =>
            create.run(async () => {
              const r = await api.post<{ group: { id: string; slug: string } }>('/control/quickstart/design', { displayName: name })
              onCreated(r.group.id)
            })
          }
        >
          <Sparkles className="size-4" aria-hidden /> Create group
        </Button>
      </div>
    </>
  )
}

/* ---------------------------------------------------------------- */
/* Step 4: AI-designed functions + editable example payloads          */
/* ---------------------------------------------------------------- */

type Candidate = ProposalResult['proposals'][number]['candidates'][number] & { sampleInput?: Record<string, string> }

function FunctionsStep({ groupId, onNext }: { groupId: string; onNext: () => void }) {
  const [proposal, setProposal] = useState<ProposalResult | null>(null)
  const [examples, setExamples] = useState<Record<string, string>>({})
  const [mapping, setMapping] = useState<string | null>(null)
  const [mapNote, setMapNote] = useState<Record<string, string>>({})
  const load = useAction()
  const save = useAction()

  const refresh = () =>
    load.run(async () => {
      const r = await api.post<ProposalResult>(`/control/groups/${groupId}/functions/propose`)
      setProposal(r)
      setExamples((prev) => {
        const next = { ...prev }
        for (const p of r.proposals) {
          if (next[p.operation]) continue
          const c = (p.candidates as Candidate[]).find((x) => x.valid && x.sampleInput)
          next[p.operation] = JSON.stringify(c?.sampleInput ?? {}, null, 2)
        }
        return next
      })
    })
  useEffect(() => {
    void refresh()
  }, [groupId]) // eslint-disable-line react-hooks/exhaustive-deps

  const mapWithTestCall = async (sourceId: string) => {
    setMapping(sourceId)
    try {
      await api.post(`/control/groups/${groupId}/sources/${sourceId}/normalise`, { consent: true })
      setMapNote((m) => ({ ...m, [sourceId]: 'Mapped from one test request.' }))
      await refresh()
    } catch (e) {
      setMapNote((m) => ({ ...m, [sourceId]: (e as Error).message }))
    } finally {
      setMapping(null)
    }
  }

  if (!proposal) return load.error ? <ErrorText>{load.error}</ErrorText> : <p className="flex items-center gap-2 text-ink-3"><Loader2 className="size-4 animate-spin" aria-hidden /> Loading your functions…</p>
  const usable = proposal.proposals.filter((p) => p.candidates.some((c) => c.valid))

  return (
    <>
      <StepHeader title="Your functions">
        ark3’s AI designed these from what your APIs have in common, and checked each mapping against their documented examples. Edit an example
        payload if you like. It’s used for testing.
      </StepHeader>
      <div className="space-y-4">
        {proposal.proposals.map((p) => {
          const valid = p.candidates.filter((c) => c.valid)
          return (
            <Panel key={p.operation}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p>
                  <code className="text-lg font-semibold">{p.functionSlug}</code> <span className="text-sm text-ink-3">{p.title}</span>
                </p>
                <Badge tone={p.coverage.failureDomains >= 2 ? 'good' : valid.length ? 'warn' : 'bad'}>
                  {p.coverage.failureDomains >= 2 ? `● backed by ${p.coverage.failureDomains} providers` : valid.length ? '◐ 1 provider, no backup' : 'not usable yet'}
                </Badge>
              </div>
              <ul className="mt-3 space-y-1 text-sm">
                {p.candidates.map((c) => (
                  <li key={c.groupSourceId} className="flex flex-wrap items-center gap-2">
                    {c.valid ? <CheckCircle2 className="size-4 text-good" aria-hidden /> : <XCircle className="size-4 text-bad" aria-hidden />}
                    <span>{c.provider}</span>
                    <span className="text-ink-3">{c.endpointName.split(' · ').slice(1).join(' · ') || c.endpointName}</span>
                    {!c.valid && <span className="text-xs text-ink-3">{c.tests.find((t) => !t.passed)?.detail ?? c.tests.find((t) => !t.passed)?.name}</span>}
                  </li>
                ))}
              </ul>
              {valid.length > 0 && (
                <div className="mt-4">
                  <Field label="Example payload">
                    <Textarea rows={3} value={examples[p.operation] ?? '{}'} onChange={(e) => setExamples((x) => ({ ...x, [p.operation]: e.target.value }))} />
                  </Field>
                </div>
              )}
            </Panel>
          )
        })}
        {proposal.unmapped.length > 0 && (
          <Panel>
            <h2 className="font-semibold">APIs without documented examples</h2>
            <p className="mt-1 text-sm text-ink-3">
              These don’t publish example responses, so ark3 needs one test request each to map them. Each uses one call of your quota with that
              provider.
            </p>
            <ul className="mt-3 space-y-2">
              {proposal.unmapped.map((u) => (
                <li key={u.groupSourceId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line p-3 text-sm">
                  <span>{u.endpointName}</span>
                  <span className="flex items-center gap-2">
                    {mapNote[u.groupSourceId] && <span className="text-xs text-ink-3">{mapNote[u.groupSourceId]}</span>}
                    <Button pending={mapping === u.groupSourceId} disabled={mapping !== null} onClick={() => void mapWithTestCall(u.groupSourceId)}>
                      Map with 1 test request
                    </Button>
                  </span>
                </li>
              ))}
            </ul>
          </Panel>
        )}
      </div>
      <ErrorText>{save.error}</ErrorText>
      <Button
        variant="primary"
        className="mt-8"
        disabled={usable.length === 0}
        pending={save.pending}
        onClick={() =>
          save.run(async () => {
            for (const p of usable) {
              let exampleInput: Record<string, string> | undefined
              try {
                exampleInput = JSON.parse(examples[p.operation] ?? '{}')
              } catch {
                throw new Error(`Example payload for ${p.functionSlug} is not valid JSON`)
              }
              await api.post(`/control/groups/${groupId}/functions`, {
                operation: p.operation,
                groupSourceIds: p.candidates.filter((c) => c.valid).map((c) => c.groupSourceId),
                exampleInput,
              })
            }
            onNext()
          })
        }
      >
        Save {usable.length} function{usable.length === 1 ? '' : 's'} and continue <ArrowRight className="size-4" aria-hidden />
      </Button>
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
