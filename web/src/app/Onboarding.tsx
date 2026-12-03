import { AlertTriangle, ArrowLeft, ArrowRight, Check, CheckCircle2, Eye, EyeOff, Loader2, XCircle } from 'lucide-react'
import { CardButton, CardInput, CardTextarea, CardValue, GradientPanel, SplitCard, StepProgress } from '../components/SplitCard'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { Code, CopyButton, ErrorText } from '../components/ui'
import { api, DASHBOARD_ENABLED, type Connection, type GroupDetail, type TraceRow } from '../lib/api'
import { useAction, useApi } from '../lib/hooks'
import { useSession } from '../lib/session'

// Onboarding after Register: connect platform -> API group (endpoint + key) ->
// API links (crawled and built in the background) -> code snippet -> test &
// publish -> dashboard. Each step is a two-column card (components/SplitCard).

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
  const step = (
    !raw || raw === 'apis' || raw === 'workspace' ? 'connect' : raw === 'normalise' || raw === 'functions' || raw === 'key' ? 'code' : raw
  ) as StepId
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
  // Each step renders its own two-column card.
  if (step === 'connect') return <ConnectStep onNext={() => go('group')} />
  if (step === 'group')
    return <GroupStep groupId={groupId} onCreated={(id) => go('links', { group: id })} onBack={() => go('connect')} onNext={() => go('links')} />
  if (step === 'test' && groupId) return <TestStep groupId={groupId} onBack={() => go('code')} />
  if (step === 'code' && groupId) return <CodeStep groupId={groupId} onBack={() => go('links')} onNext={() => go('test')} />
  if (step === 'links' && groupId)
    return (
      // The links step starts the background crawl + build itself, then moves straight on to the snippet.
      <LinksStep groupId={groupId} onBack={() => go('group')} onNext={() => go('code')} />
    )

  // A later step without a group (e.g. an old link): start from the group step.
  return <Navigate to="/onboarding?step=group" replace />
}

/* ---------------------------------------------------------------- */
/* Step 2: connect platform (API keys only)                           */
/* ---------------------------------------------------------------- */

export interface PlatformDef {
  id: 'rapidapi' | 'zyla' | 'apimarket'
  name: string
  available: boolean
}

export const PLATFORMS: PlatformDef[] = [
  { id: 'rapidapi', name: 'RapidAPI', available: true },
  { id: 'zyla', name: 'Zyla API Hub', available: true },
  { id: 'apimarket', name: 'API.market', available: true },
]

function Toggle({ on, disabled, label, onChange }: { on: boolean; disabled?: boolean; label: string; onChange: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation()
        onChange()
      }}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition disabled:cursor-not-allowed disabled:opacity-40 ${on ? 'bg-accent' : 'bg-line'}`}
    >
      <span className={`inline-block size-4 rounded-full bg-white shadow transition ${on ? 'translate-x-[18px]' : 'translate-x-0.5'}`} />
    </button>
  )
}

function ConnectStep({ onNext }: { onNext: () => void }) {
  const conns = useApi<{ connections: Connection[] }>('/control/connections')
  const saved = (id: string) => (conns.data?.connections ?? []).find((c) => c.marketplace === id)
  // Platforms switched on but without a saved key yet (all off on page load).
  const [pendingOn, setPendingOn] = useState<string[]>([])
  const [selected, setSelected] = useState<PlatformDef['id'] | null>(null)
  const [removing, setRemoving] = useState(false)
  const isOn = (id: string) => Boolean(saved(id)) || pendingOn.includes(id)
  const anySaved = PLATFORMS.some((p) => saved(p.id))

  const open = (p: PlatformDef) => {
    setSelected(p.id)
    setRemoving(false)
    if (p.available && !isOn(p.id)) setPendingOn((xs) => [...xs, p.id])
  }
  const toggle = (p: PlatformDef) => {
    if (!isOn(p.id)) return open(p)
    if (saved(p.id)) {
      // Switching off a saved key removes it: confirm on the right first.
      setSelected(p.id)
      setRemoving(true)
      return
    }
    setPendingOn((xs) => xs.filter((x) => x !== p.id))
    if (selected === p.id) setSelected(null)
  }

  const current = PLATFORMS.find((p) => p.id === selected) ?? null

  return (
    <SplitCard
      left={
        <>
          <StepProgress index={1} />
          <h1 className="font-display mt-8 text-3xl leading-tight sm:text-[2.5rem]">Connect your platforms</h1>
          <ul className="mt-8 space-y-2">
            {PLATFORMS.map((p) => {
              const conn = saved(p.id)
              const active = selected === p.id
              return (
                <li key={p.id}>
                  <div
                    onClick={() => open(p)}
                    className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 transition ${active ? 'border-ink ring-1 ring-ink' : 'border-line hover:border-ink-3'}`}
                  >
                    <span
                      className={`grid size-7 shrink-0 place-items-center rounded-md text-xs font-semibold ${p.available ? 'bg-ink text-surface' : 'bg-surface-2 text-ink-3'}`}
                      aria-hidden
                    >
                      {p.name[0]}
                    </span>
                    <p className={`flex min-w-0 flex-1 items-center gap-1.5 truncate text-[15px] font-medium ${p.available ? '' : 'text-ink-3'}`}>
                      {p.name}
                      {conn && (
                        <>
                          <Check className="size-4 text-good" aria-hidden />
                          <span className="sr-only">(key saved)</span>
                        </>
                      )}
                    </p>
                    <Toggle on={isOn(p.id)} disabled={!p.available} label={`${p.name} ${isOn(p.id) ? 'on' : 'off'}`} onChange={() => toggle(p)} />
                  </div>
                </li>
              )
            })}
          </ul>
          <div className="min-h-8 flex-1" />
          <CardButton type="button" disabled={!anySaved} onClick={onNext}>
            Continue <ArrowRight className="size-4" aria-hidden />
          </CardButton>
          <div className="flex items-center justify-end gap-4 mt-3">
            <Link to="/app" className="text-sm text-ink-2 hover:text-ink">
              Skip
            </Link>
          </div>
        </>
      }
      right={
        !current ? (
          <ConnectInfo />
        ) : !current.available ? (
          <ComingSoon platform={current} />
        ) : (
          <KeyForm
            key={`${current.id}-${removing}`}
            platform={current}
            conn={saved(current.id)}
            removing={removing}
            onCancelRemove={() => setRemoving(false)}
            onDone={async () => {
              setRemoving(false)
              await conns.reload()
            }}
            onRemoved={async () => {
              setPendingOn((xs) => xs.filter((x) => x !== current.id))
              setSelected(null)
              setRemoving(false)
              await conns.reload()
            }}
          />
        )
      }
    />
  )
}

/** Right column on page load: what this step is for. */
function ConnectInfo() {
  return (
    <GradientPanel>
      <p className="font-display text-3xl leading-[1.15] sm:text-[2.1rem]">Bring the subscriptions you already have.</p>
      <p className="mt-6 text-[15px] leading-relaxed text-white/90">
        ark3 is BYOK (bring your own key): every call goes out with your own marketplace key, on the plan you already pay for - your keys, your
        subscriptions. We only route. Setup one endpoint, with every provider behind it.
      </p>
    </GradientPanel>
  )
}

function RightPanel({ children }: { children: ReactNode }) {
  return <div className="flex h-full flex-col bg-surface-2 px-6 py-8 sm:px-10 sm:py-12">{children}</div>
}

function ComingSoon({ platform }: { platform: PlatformDef }) {
  return (
    <RightPanel>
      <h2 className="font-display text-2xl">{platform.name}</h2>
      <p className="mt-3 leading-relaxed text-ink-2">
        Not available yet. We’re still confirming access, the terms for routing calls through a gateway, and how its keys work.
      </p>
      <p className="mt-3 text-sm text-ink-3">
        For now, connect RapidAPI, Zyla or API.market. You can add {platform.name} later under Connected platforms.
      </p>
    </RightPanel>
  )
}

/** Shorter than any real marketplace key, so half-typed keys aren't autosaved. */
const MIN_KEY_LENGTH = 20

export function KeyForm({
  platform,
  conn,
  removing,
  onCancelRemove,
  onDone,
  onRemoved,
}: {
  platform: PlatformDef
  conn: Connection | undefined
  removing: boolean
  onCancelRemove: () => void
  onDone: () => Promise<void>
  onRemoved: () => Promise<void>
}) {
  const [key, setKey] = useState('')
  const [show, setShow] = useState(false)
  const action = useAction()

  const save = async (value: string) => {
    const k = value.trim()
    if (k.length < MIN_KEY_LENGTH) return
    const ok = await action.run(
      async () => (
        await api.post(
          '/control/quickstart/import',
          platform.id === 'zyla' ? { zylaApiKey: k } : platform.id === 'apimarket' ? { apiMarketKey: k } : { rapidApiKey: k },
        ),
        true
      ),
    )
    if (!ok) return
    // Don't keep the key in the page once it's stored; the masked hint shows instead.
    setKey((current) => (current.trim() === k ? '' : current))
    await onDone()
  }

  // Autosave shortly after the last keystroke or paste.
  useEffect(() => {
    if (key.trim().length < MIN_KEY_LENGTH) return
    const t = setTimeout(() => void save(key), 700)
    return () => clearTimeout(t)
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps

  if (removing && conn)
    return (
      <RightPanel>
        <h2 className="font-display text-2xl">Remove your {platform.name} key?</h2>
        <p className="mt-3 leading-relaxed text-ink-2">
          ark3 will stop calling {platform.name} APIs straight away, in every group. You can add a key again at any time.
        </p>
        <p className="mt-4 font-mono text-sm text-ink-3">{conn.secret}</p>
        <ErrorText>{action.error}</ErrorText>
        <div className="mt-8 flex gap-3">
          <button
            type="button"
            disabled={action.pending}
            onClick={() => void action.run(async () => (await api.del(`/control/connections/${conn.id}`), await onRemoved()))}
            className="inline-flex h-11 items-center gap-2 rounded-lg bg-bad px-5 text-sm font-medium text-white hover:brightness-110 disabled:opacity-60"
          >
            {action.pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
            Remove key
          </button>
          <button
            type="button"
            onClick={onCancelRemove}
            className="h-11 rounded-lg border border-line bg-surface px-5 text-sm font-medium hover:border-ink-3"
          >
            Keep it
          </button>
        </div>
      </RightPanel>
    )

  return (
    <RightPanel>
      <h2 className="font-display text-2xl">{platform.name} key</h2>
      {platform.id === 'apimarket' ? (
        <ol className="mt-5 list-decimal space-y-1.5 pl-5 text-sm text-ink-2">
          <li>
            Sign in to{' '}
            <a href="https://api.market" target="_blank" rel="noreferrer" className="text-ink underline underline-offset-4">
              API.market
            </a>{' '}
            and open My API Keys from your profile.
          </li>
          <li>Copy your API key. It works for every API you subscribe to on API.market.</li>
          <li>Paste it below.</li>
        </ol>
      ) : platform.id === 'zyla' ? (
        <ol className="mt-5 list-decimal space-y-1.5 pl-5 text-sm text-ink-2">
          <li>
            Sign in to Zyla and open your{' '}
            <a href="https://zylalabs.com/api_keys" target="_blank" rel="noreferrer" className="text-ink underline underline-offset-4">
              API keys
            </a>{' '}
            page.
          </li>
          <li>Copy your API key. It works for every API you subscribe to on Zyla.</li>
          <li>Paste it below.</li>
        </ol>
      ) : (
        <ol className="mt-5 list-decimal space-y-1.5 pl-5 text-sm text-ink-2">
          <li>
            Open any API you subscribe to on{' '}
            <a href="https://rapidapi.com" target="_blank" rel="noreferrer" className="text-ink underline underline-offset-4">
              RapidAPI
            </a>
            .
          </li>
          <li>In its playground’s code snippet, copy the value of the X-RapidAPI-Key header.</li>
          <li>Paste it below.</li>
        </ol>
      )}
      {/* Saves on its own once typing or pasting stops; Enter saves at once. */}
      <form
        className="mt-8"
        onSubmit={(e) => {
          e.preventDefault()
          void save(key)
        }}
      >
        <CardInput
          label={conn ? 'Replace key' : 'API key'}
          type={show ? 'text' : 'password'}
          autoComplete="off"
          spellCheck={false}
          required
          autoFocus
          placeholder={
            conn
              ? 'Paste a new key to replace it'
              : platform.id === 'zyla'
                ? 'Your Zyla API key'
                : platform.id === 'apimarket'
                  ? 'Your API.market key'
                  : 'X-RapidAPI-Key'
          }
          value={key}
          onChange={(e) => setKey(e.target.value)}
          className="font-mono"
          hint="Encrypted before it’s stored and only ever shown as its last 4 characters. ark3 uses it only to call APIs you subscribe to."
          trailing={
            <button
              type="button"
              onClick={() => setShow(!show)}
              className="rounded p-1.5 text-ink-3 hover:text-ink"
              aria-label={show ? 'Hide key' : 'Show key'}
            >
              {show ? <EyeOff className="size-[18px]" /> : <Eye className="size-[18px]" />}
            </button>
          }
        />
        <p className="mt-3 flex min-h-5 items-center gap-2 text-sm" aria-live="polite">
          {action.pending ? (
            <>
              <Loader2 className="size-4 animate-spin text-ink-3" aria-hidden /> <span className="text-ink-3">Saving…</span>
            </>
          ) : conn && !action.error ? (
            <>
              <CheckCircle2 className="size-4 text-good" aria-hidden /> <span className="text-good">Saved</span>
              <span className="font-mono text-xs text-ink-3">{conn.secret}</span>
            </>
          ) : null}
        </p>
        <ErrorText>{action.error}</ErrorText>
      </form>
    </RightPanel>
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

function GroupStep({
  groupId,
  onCreated,
  onBack,
  onNext,
}: {
  groupId: string | null
  onCreated: (id: string) => void
  onBack: () => void
  onNext: () => void
}) {
  const { me } = useSession()
  const group = useApi<GroupDetail>(groupId ? `/control/groups/${groupId}` : null)
  const [name, setName] = useState('')
  const [key, setKey] = useState<{ id: string; secret: string } | null>(null)
  const create = useAction()
  const keyAction = useAction()
  const slug = slugify(name)
  const created = group.data?.group
  const endpoint = created ? created.base_url : `${me?.gatewayBaseUrl ?? ''}/${slug || 'your-group'}`

  // Generate the key on page load. Before the group exists it's unbound (it
  // can call nothing); creating the group binds it. The ref stops React's
  // dev double-run from making two keys.
  const requested = useRef(false)
  useEffect(() => {
    if (requested.current || (groupId && !created)) return
    requested.current = true
    void keyAction.run(async () => {
      const r = await api.post<{ key: { id: string }; secret: string }>('/control/keys', {
        name: created ? `${created.display_name} key` : 'Onboarding key',
        groups: created ? [created.id] : [],
      })
      setKey({ id: r.key.id, secret: r.secret })
    })
  }, [groupId, created?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const createGroup = (e: FormEvent) => {
    e.preventDefault()
    if (!slug || !key) return
    void create.run(async () => {
      const r = await api.post<{ group: { id: string } }>('/control/groups', { displayName: name.trim(), slug, keyId: key.id })
      onCreated(r.group.id)
    })
  }

  return (
    <SplitCard
      left={
        <>
          <StepProgress index={2} />
          <h1 className="font-display mt-8 text-3xl leading-tight sm:text-[2.5rem]">Create your endpoint</h1>
          <form id="create-group" onSubmit={createGroup} className="mt-8 space-y-5">
            {created ? (
              <CardInput label="Group name" value={created.display_name} readOnly disabled className="text-ink-2" />
            ) : (
              <CardInput
                label="Group name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Vinted APIs"
                autoFocus
                required
                maxLength={80}
              />
            )}
            <CardValue
              label="Your endpoint"
              value={endpoint}
              muted={!created && !slug}
              action={(created || slug) && <CopyButton text={endpoint} />}
            />
            {key ? (
              <CardValue
                label="Your API key"
                value={key.secret}
                action={<CopyButton text={key.secret} />}
                hint="Only viewable once, on this screen. Copy it now."
              />
            ) : (
              <CardValue label="Your API key" value={keyAction.pending ? 'Generating…' : '—'} muted />
            )}
            <ErrorText>{keyAction.error ?? create.error}</ErrorText>
          </form>
          <div className="min-h-8 flex-1" />
          {/* One click: creates the endpoint (if it doesn't exist yet) and moves on. */}
          {created ? (
            <CardButton type="button" disabled={!key} onClick={onNext}>
              Continue <ArrowRight className="size-4" aria-hidden />
            </CardButton>
          ) : (
            <CardButton form="create-group" pending={create.pending} disabled={!slug || !key}>
              Continue <ArrowRight className="size-4" aria-hidden />
            </CardButton>
          )}
          <div className="mt-3 flex items-center justify-between gap-4">
            <button type="button" onClick={onBack} className="inline-flex items-center gap-1 text-sm text-ink-2 hover:text-ink">
              <ArrowLeft className="size-3.5" aria-hidden /> Back
            </button>
            <Link to="/app" className="text-sm text-ink-2 hover:text-ink">
              Skip
            </Link>
          </div>
        </>
      }
      right={
        <GradientPanel>
          <p className="font-display text-3xl leading-[1.15] sm:text-[2.1rem]">One endpoint for all your APIs.</p>
          <p className="mt-6 text-[15px] leading-relaxed text-white/90">
            Your app calls this endpoint instead of calling each API directly. Behind it, ark3 sends every request to the best provider and fails over
            when one goes down, so you can swap or add APIs without changing your code.
          </p>
          <p className="mt-4 text-[15px] leading-relaxed text-white/90">
            Your app sends the API key with every call. It only works for this endpoint, and we only keep a hash of it, which is why it can’t be shown
            again.
          </p>
        </GradientPanel>
      }
    />
  )
}

/* ---------------------------------------------------------------- */
/* Step 4: API links                                                  */
/* ---------------------------------------------------------------- */

/** Which platform a pasted link belongs to, by its host. */
export function platformOf(link: string): PlatformDef['id'] | 'other' {
  let host: string
  try {
    host = new URL(link).hostname.toLowerCase()
  } catch {
    return 'other'
  }
  if (host === 'rapidapi.com' || host === 'www.rapidapi.com' || host.endsWith('.p.rapidapi.com')) return 'rapidapi'
  if (host === 'zylalabs.com' || host.endsWith('.zylalabs.com')) return 'zyla'
  if (host === 'api.market' || host.endsWith('.api.market')) return 'apimarket'
  return 'other'
}

/**
 * Platforms the pasted links need but that have no key yet: ark3 can't read or call their APIs, so the
 * customer connects them here instead of finding out after the build fails.
 */
export function useMissingPlatforms(urls: string[]) {
  const conns = useApi<{ connections: Connection[] }>('/control/connections')
  const have = new Set((conns.data?.connections ?? []).filter((c) => c.status !== 'revoked').map((c) => c.marketplace))
  const missing = conns.data ? PLATFORMS.filter((p) => p.available && !have.has(p.id) && urls.some((u) => platformOf(u) === p.id)) : []
  return { missing, reload: conns.reload }
}

/** One line per platform the links need a key for, each with a button that opens its key form. */
export function MissingKeys({
  platforms,
  urls,
  connecting,
  onConnect,
}: {
  platforms: PlatformDef[]
  urls: string[]
  connecting: string | null
  onConnect: (id: PlatformDef['id']) => void
}) {
  if (!platforms.length) return null
  return (
    <ul className="mt-4 space-y-2" aria-live="polite">
      {platforms.map((p) => {
        const n = urls.filter((u) => platformOf(u) === p.id).length
        return (
          <li key={p.id} className="flex items-start gap-3 rounded-lg border border-warn/40 bg-warn/5 px-3 py-2.5 text-sm">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden />
            <p className="min-w-0 flex-1">
              {n === 1 ? `1 link is from ${p.name}` : `${n} links are from ${p.name}`}, but {p.name} isn’t connected.{' '}
              {connecting === p.id ? (
                <span className="text-ink-2">Add your key on the right.</span>
              ) : (
                <button type="button" onClick={() => onConnect(p.id)} className="font-medium text-accent hover:underline">
                  Connect {p.name}
                </button>
              )}
            </p>
          </li>
        )
      })}
    </ul>
  )
}

function LinksStep({ groupId, onBack, onNext }: { groupId: string; onBack: () => void; onNext: () => void }) {
  const [links, setLinks] = useState('')
  const [unrecognised, setUnrecognised] = useState<string[]>([])
  const action = useAction()
  const urls = [
    ...new Set(
      links
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean),
    ),
  ]
  const counts = urls.reduce<Record<string, number>>((acc, u) => ((acc[platformOf(u)] = (acc[platformOf(u)] ?? 0) + 1), acc), {})
  const { missing, reload } = useMissingPlatforms(urls)
  const [connecting, setConnecting] = useState<PlatformDef['id'] | null>(null)
  const connectingPlatform = missing.find((p) => p.id === connecting)

  // Reading the API pages happens in the background (retried quietly if a page fails), so this only
  // stops for lines that aren't links to a supported platform at all.
  const submit = () =>
    void action.run(async () => {
      const bad = urls.filter((u) => platformOf(u) === 'other')
      setUnrecognised(bad)
      if (bad.length) return
      await api.post('/control/quickstart/build', { groupId, links: urls })
      onNext()
    })

  return (
    <SplitCard
      left={
        <>
          <StepProgress index={3} />
          <h1 className="font-display mt-8 text-3xl leading-tight sm:text-[2.5rem]">Add your API links</h1>
          <div className="mt-8">
            <CardTextarea
              label="API links"
              note="Use each API’s page on RapidAPI, Zyla or API.market, not a request URL."
              rows={8}
              wrap="off"
              autoFocus
              spellCheck={false}
              value={links}
              onChange={(e) => {
                setLinks(e.target.value)
                setUnrecognised([])
              }}
              placeholder={'https://rapidapi.com/provider/api/first-api\nhttps://rapidapi.com/provider/api/second-api'}
              hint="One link per line."
              className="font-mono text-[13px]"
            />
          </div>
          {unrecognised.length > 0 && (
            <ul className="mt-4 space-y-1.5 text-sm text-bad">
              {unrecognised.map((u) => (
                <li key={u} className="flex gap-2">
                  <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <span className="min-w-0">
                    <span className="break-all">{u}</span> isn’t a link to an API page on RapidAPI, Zyla or API.market.
                  </span>
                </li>
              ))}
            </ul>
          )}
          <MissingKeys platforms={missing} urls={urls} connecting={connectingPlatform ? connecting : null} onConnect={setConnecting} />
          <ErrorText>{action.error}</ErrorText>
          <div className="min-h-8 flex-1" />
          <CardButton type="button" pending={action.pending} disabled={urls.length === 0 || missing.length > 0} onClick={submit}>
            Continue <ArrowRight className="size-4" aria-hidden />
          </CardButton>
          <div className="mt-3 flex items-center justify-between gap-4">
            <button type="button" onClick={onBack} className="inline-flex items-center gap-1 text-sm text-ink-2 hover:text-ink">
              <ArrowLeft className="size-3.5" aria-hidden /> Back
            </button>
            <Link to="/app" className="text-sm text-ink-2 hover:text-ink">
              Skip
            </Link>
          </div>
        </>
      }
      right={
        connectingPlatform ? (
          <KeyForm
            platform={connectingPlatform}
            conn={undefined}
            removing={false}
            onCancelRemove={() => undefined}
            onRemoved={async () => undefined}
            onDone={async () => {
              await reload()
              setConnecting(null)
            }}
          />
        ) : (
          <GradientPanel>
            <p className="font-display text-3xl leading-[1.15] sm:text-[2.1rem]">Paste the APIs you subscribe to.</p>
            <p className="mt-6 text-[15px] leading-relaxed text-white/90">
              ark3 reads each API’s page to learn every endpoint it offers, then builds your functions in the background. Endpoints that do the same
              job across APIs become one shared function, so each API backs up the others.
            </p>
            <ul className="mt-8 space-y-2" aria-label="Links per platform">
              {PLATFORMS.map((p) => (
                <PlatformCount key={p.id} name={p.name} count={counts[p.id] ?? 0} note={p.available ? undefined : 'Soon'} />
              ))}
              {counts.other ? <PlatformCount name="Not recognised" count={counts.other} /> : null}
            </ul>
          </GradientPanel>
        )
      }
    />
  )
}

export function PlatformCount({ name, count, note }: { name: string; count: number; note?: string }) {
  return (
    <li className={`flex items-center gap-3 rounded-lg border border-white/15 bg-white/10 px-3 py-2 ${count ? '' : 'opacity-70'}`}>
      <span className="grid size-7 shrink-0 place-items-center rounded-md bg-white/15 text-xs font-semibold" aria-hidden>
        {name[0]}
      </span>
      <span className="flex-1 text-[15px] font-medium">
        {name}
        {note && <span className="ml-2 text-xs font-normal text-white/70">{note}</span>}
      </span>
      <span
        className="min-w-7 rounded-full bg-white/20 px-2 py-0.5 text-center text-sm font-semibold tabular-nums"
        aria-label={`${count} ${count === 1 ? 'link' : 'links'}`}
      >
        {count}
      </span>
    </li>
  )
}

/* ---------------------------------------------------------------- */
/* Build status (functions are built in the background)               */
/* ---------------------------------------------------------------- */

type GroupWithBuild = GroupDetail & {
  group: GroupDetail['group'] & {
    build_status: 'building' | 'ready' | 'failed' | null
    build_error: string | null
    build_notes?: string[]
    build_total: number | null
    last_ping_at: string | null
    /** The app already calls ark3 through another group, so this one needn't test the connection. */
    workspace_connected?: boolean
  }
}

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

function LangTabs({ lang, setLang, bare }: { lang: Lang; setLang: (l: Lang) => void; bare?: boolean }) {
  return (
    <div className={`flex gap-1 ${bare ? '' : 'border-b border-line'}`} role="tablist">
      {LANGS.map(([id, label]) => (
        <button
          key={id}
          role="tab"
          aria-selected={lang === id}
          onClick={() => setLang(id)}
          className={`-mb-px border-b-2 px-3 py-2 text-sm ${lang === id ? 'border-accent text-ink' : 'border-transparent text-ink-3 hover:text-ink'}`}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

function CodeStep({ groupId, onBack, onNext }: { groupId: string; onBack: () => void; onNext: () => void }) {
  const group = useGroupPoll(groupId, (g) => !g || g.group.build_status === 'building')
  const [lang, setLang] = useState<Lang>('curl')
  const retry = useAction()
  const url = group.data?.group.base_url ?? ''
  return (
    <SplitCard
      left={
        <>
          <StepProgress index={4} />
          <h1 className="font-display mt-8 text-3xl leading-tight sm:text-[2.5rem]">Add ark3 to your app</h1>
          <p className="mt-3 leading-relaxed text-ink-2">
            Add this call to your app, using your API key as <code className="font-mono text-[0.9em]">ARK3_KEY</code>.
          </p>
          <div className="mt-6">
            <div className="flex items-end justify-between gap-2 border-b border-line">
              <LangTabs lang={lang} setLang={setLang} bare />
              {url && <CopyButton text={checkSnippet(lang, url)} />}
            </div>
            <div className="mt-4">{url ? <Code>{checkSnippet(lang, url)}</Code> : <p className="text-sm text-ink-3">Loading…</p>}</div>
          </div>
          <div className="min-h-8 flex-1" />
          <CardButton type="button" onClick={onNext}>
            I’ve added the snippet <ArrowRight className="size-4" aria-hidden />
          </CardButton>
          <div className="mt-3 flex items-center justify-between gap-4">
            <button type="button" onClick={onBack} className="inline-flex items-center gap-1 text-sm text-ink-2 hover:text-ink">
              <ArrowLeft className="size-3.5" aria-hidden /> Back
            </button>
            <Link to="/app" className="text-sm text-ink-2 hover:text-ink">
              Skip
            </Link>
          </div>
        </>
      }
      right={
        <BuildPanel
          group={group.data}
          retrying={retry.pending}
          onRetry={() => void retry.run(async () => (await api.post('/control/quickstart/build', { groupId }), await group.reload()))}
        />
      }
    />
  )
}

/** Right column of the code step: what the snippet does, and the background build's progress. */
function BuildPanel({ group, retrying, onRetry }: { group: GroupWithBuild | null; retrying: boolean; onRetry: () => void }) {
  const status = group?.group.build_status
  return (
    <GradientPanel>
      <p className="font-display text-3xl leading-[1.15] sm:text-[2.1rem]">
        {status === 'ready' ? 'Your functions are ready.' : status === 'failed' ? 'Building your functions failed.' : 'Building your functions…'}
      </p>
      <p className="mt-6 text-[15px] leading-relaxed text-white/90">
        This call checks that your app can reach ark3 with your key. It doesn’t need a function, so you can add it while ark3’s AI maps your APIs into
        functions. That takes a minute or two.
      </p>
      <div className="mt-8" aria-live="polite">
        {status === 'failed' ? (
          <>
            <p className="rounded-lg border border-white/20 bg-black/15 px-3 py-2 text-sm">{group?.group.build_error ?? 'Unknown error'}</p>
            <button
              type="button"
              onClick={onRetry}
              disabled={retrying}
              className="mt-4 inline-flex h-10 items-center gap-2 rounded-lg bg-white px-4 text-sm font-medium text-[#8f2c0e] hover:bg-white/90 disabled:opacity-60"
            >
              {retrying && <Loader2 className="size-4 animate-spin" aria-hidden />} Try again
            </button>
          </>
        ) : (
          <BuildRows group={group} />
        )}
      </div>
    </GradientPanel>
  )
}

/** The functions built so far: the first few by name, then one row with the total (for the gradient panels). */
function BuildRows({ group }: { group: GroupWithBuild | null }) {
  const status = group?.group.build_status
  const fns = group?.functions ?? []
  const total = group?.group.build_total ?? null
  return (
    <ul className="space-y-2">
      {fns.slice(0, 3).map((f) => (
        <li key={f.id} className="flex items-center gap-3 rounded-lg border border-white/15 bg-white/10 px-3 py-2">
          <Check className="size-4 shrink-0" aria-hidden />
          <span className="truncate font-mono text-sm">{f.slug}</span>
        </li>
      ))}
      <li className="flex items-center gap-3 rounded-lg border border-white/15 bg-white/10 px-3 py-2 text-sm">
        {status === 'ready' ? <Check className="size-4 shrink-0" aria-hidden /> : <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden />}
        <span>
          {status === 'ready'
            ? `${fns.length} function${fns.length === 1 ? '' : 's'} built`
            : total
              ? `${total} function${total === 1 ? '' : 's'} being built`
              : 'Planning your functions…'}
        </span>
      </li>
    </ul>
  )
}

/* ---------------------------------------------------------------- */
/* Step 6: test & publish                                             */
/* ---------------------------------------------------------------- */

function TestRow({ n, title, state, note }: { n: number; title: ReactNode; state: 'waiting' | 'passed' | 'blocked'; note: string }) {
  return (
    <li className={`flex items-center gap-3 rounded-lg border px-3 py-2.5 ${state === 'passed' ? 'border-good/40' : 'border-line'}`}>
      <span
        className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold ${state === 'passed' ? 'bg-good/15 text-good' : 'bg-surface-2 text-ink-2'}`}
      >
        {state === 'passed' ? <Check className="size-4" aria-hidden /> : n}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-medium">{title}</p>
        <p className={`text-xs ${state === 'passed' ? 'text-good' : 'text-ink-3'}`}>{note}</p>
      </div>
      {state === 'waiting' && <Loader2 className="size-4 shrink-0 animate-spin text-ink-3" aria-hidden />}
    </li>
  )
}

function TestStep({ groupId, onBack }: { groupId: string; onBack: () => void }) {
  const navigate = useNavigate()
  const group = useGroupPoll(groupId, (g) => !g || g.group.build_status === 'building' || !g.group.last_ping_at)
  const g = group.data
  // A second group: the app already reaches ark3 through another group, so test 1 is skipped.
  const alreadyConnected = Boolean(g?.group.workspace_connected) && !g?.group.last_ping_at
  const connected = Boolean(g?.group.last_ping_at) || alreadyConnected
  // Functions are saved as they're built, so testing can start before the whole build finishes.
  const fns = (g?.functions ?? []).filter((f) => f.status !== 'unpublished')
  const ready = fns.length > 0
  // The function test uses ONE shared function (served by 2+ of their APIs): the one with the most behind it.
  const fn = fns.filter((f) => f.provider_count >= 2).sort((a, b) => b.provider_count - a.provider_count)[0]
  const detail = useApi<{ function: { example_input: Record<string, string> | null; url: string } }>(
    fn ? `/control/groups/${groupId}/functions/${fn.id}` : null,
  )
  const [lang, setLang] = useState<Lang>('curl')
  const [startedAt] = useState(() => new Date(Date.now() - 5_000).toISOString())
  const [last, setLast] = useState<{ status: number; code: string | null } | null>(null)
  const [fnPassed, setFnPassed] = useState(false)
  const publish = useAction()
  /** Functions that failed their publish checks (the rest were published). */
  const [skipped, setSkipped] = useState<Array<{ slug: string; message: string }> | null>(null)

  // Function test: wait for a successful call to that function from their app.
  useEffect(() => {
    if (!connected || !fn || fnPassed) return
    const check = async () => {
      const r = await api.get<{ requests: TraceRow[] }>(`/control/requests?groupId=${groupId}&limit=20`)
      const mine = r.requests.filter((t) => t.function_slug === fn.slug && t.created_at >= startedAt)
      if (mine.some((t) => t.http_status === 200)) setFnPassed(true)
      else if (mine[0]) setLast({ status: mine[0].http_status, code: mine[0].error_code })
    }
    void check()
    const t = setInterval(() => void check(), 3000)
    return () => clearInterval(t)
  }, [connected, fn?.id, fnPassed]) // eslint-disable-line react-hooks/exhaustive-deps

  // Connected but no functions yet (their API pages are still being read or mapped in the
  // background): don't keep them waiting here. The dashboard and group page say they're on the way.
  const waitOnDashboard = connected && !alreadyConnected && Boolean(g) && !ready
  useEffect(() => {
    if (!waitOnDashboard) return
    const t = setTimeout(() => navigate('/app'), 3500)
    return () => clearTimeout(t)
  }, [waitOnDashboard]) // eslint-disable-line react-hooks/exhaustive-deps

  const canPublish = connected && ready && (!fn || fnPassed)
  // No functions yet (still building, or none could be built): there's nothing to publish, so just continue.
  const noFunctions = fns.length === 0
  const snippet = fn && detail.data ? functionSnippet(lang, detail.data.function.url, detail.data.function.example_input ?? {}) : ''

  const footer = (
    <div className="mt-3 flex items-center justify-between gap-4">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1 text-sm text-ink-2 hover:text-ink">
        <ArrowLeft className="size-3.5" aria-hidden /> Back
      </button>
      <Link to="/app" className="text-sm text-ink-2 hover:text-ink">
        Skip
      </Link>
    </div>
  )

  if (waitOnDashboard)
    return (
      <SplitCard
        left={
          <>
            <StepProgress index={5} />
            <h1 className="font-display mt-8 text-3xl leading-tight sm:text-[2.5rem]">Your app is connected</h1>
            <p className="mt-3 leading-relaxed text-ink-2">
              Taking you to your dashboard, where your functions will appear as soon as they’re ready…
            </p>
            <div className="min-h-8 flex-1" />
            <CardButton type="button" onClick={() => navigate('/app')}>
              Go to your dashboard <ArrowRight className="size-4" aria-hidden />
            </CardButton>
          </>
        }
        right={
          <GradientPanel>
            <p className="font-display text-3xl leading-[1.15] sm:text-[2.1rem]">Your functions are still being built.</p>
            <p className="mt-6 text-[15px] leading-relaxed text-white/90">
              ark3 keeps reading your API pages and mapping them in the background. You can test and publish them from your group’s page once they’re
              ready.
            </p>
          </GradientPanel>
        }
      />
    )

  return (
    <SplitCard
      left={
        <>
          <StepProgress index={5} />
          <h1 className="font-display mt-8 text-3xl leading-tight sm:text-[2.5rem]">Test, then publish</h1>
          {alreadyConnected && (
            <p className="text-ink-2 mt-4 text-[15px] leading-relaxed">
              Your app already calls ark3 through another group, so there’s no connection to test.
              {noFunctions ? ' Once a function is built, you can test and publish it from your group’s page.' : ''}
            </p>
          )}
          <ul className="mt-8 space-y-2" aria-live="polite">
            {!alreadyConnected && (
              <TestRow
                n={1}
                title="Your app can reach ark3"
                state={connected ? 'passed' : 'waiting'}
                note={connected ? 'Passed' : 'Waiting for your app’s first call…'}
              />
            )}
            {fn && (
              <TestRow
                n={alreadyConnected ? 1 : 2}
                title={
                  <>
                    Call <code className="font-mono text-[0.9em]">{fn.slug}</code>
                  </>
                }
                state={fnPassed ? 'passed' : connected ? 'waiting' : 'blocked'}
                note={fnPassed ? 'Passed' : connected ? 'Waiting for a successful call…' : 'After test 1'}
              />
            )}
          </ul>
          <ErrorText>{publish.error}</ErrorText>
          {skipped && (
            <div className="mt-4 rounded-lg border border-warn/40 bg-warn/5 px-3 py-2.5 text-sm">
              <p className="font-medium">
                {fns.length - skipped.length} of {fns.length} functions published. {skipped.length === 1 ? 'This one needs' : 'These need'} another
                look on your group page:
              </p>
              <ul className="mt-1.5 space-y-1 text-ink-2">
                {skipped.map((f) => (
                  <li key={f.slug}>
                    <code className="font-mono text-[0.9em] text-ink">{f.slug}</code>: {f.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="min-h-8 flex-1" />
          <CardButton
            type="button"
            disabled={noFunctions ? !connected : !canPublish}
            pending={publish.pending}
            onClick={() =>
              void publish.run(async () => {
                if (skipped || noFunctions) return navigate('/app')
                // Publish everything that passes its checks; one failing function shouldn't hold the rest back.
                const failed: Array<{ slug: string; message: string }> = []
                for (const f of fns.filter((x) => x.status !== 'published')) {
                  try {
                    await api.post(`/control/groups/${groupId}/functions/${f.id}/publish`)
                  } catch (e) {
                    failed.push({ slug: f.slug, message: (e as Error).message.replace(/^Publication blocked: /, '') })
                  }
                }
                if (!failed.length) return navigate('/app')
                setSkipped(failed)
                await group.reload()
              })
            }
          >
            {skipped ? 'Go to your dashboard' : noFunctions ? 'Continue' : `Publish ${fns.length} function${fns.length === 1 ? '' : 's'}`}{' '}
            <ArrowRight className="size-4" aria-hidden />
          </CardButton>
          {footer}
        </>
      }
      right={
        !connected ? (
          <GradientPanel>
            <p className="font-display text-3xl leading-[1.15] sm:text-[2.1rem]">Run your app.</p>
            <p className="mt-6 text-[15px] leading-relaxed text-white/90">
              Test 1 passes when ark3 sees the call from your code snippet arrive. Run your app, or the snippet on its own, now.
            </p>
            {g && (
              <div className="mt-8" aria-live="polite">
                <p className="mb-3 text-xs font-medium tracking-[0.18em] text-white/70 uppercase">Your functions</p>
                {g.group.build_status === 'failed' && noFunctions ? (
                  <p className="rounded-lg border border-white/20 bg-black/15 px-3 py-2 text-sm">
                    Building your functions failed{g.group.build_error ? `: ${g.group.build_error}` : '.'} You can rebuild them from your group’s
                    settings.
                  </p>
                ) : (
                  <BuildRows group={g} />
                )}
              </div>
            )}
          </GradientPanel>
        ) : noFunctions ? (
          <GradientPanel>
            <p className="font-display text-3xl leading-[1.15] sm:text-[2.1rem]">
              {g?.group.build_status === 'failed' ? 'We couldn’t build your functions.' : 'Your functions are being built.'}
            </p>
            <p className="mt-6 text-[15px] leading-relaxed text-white/90">
              {g?.group.build_status === 'failed'
                ? `${g.group.build_error ?? 'Something went wrong.'} You can rebuild them from your group’s settings.`
                : 'ark3 is reading your API pages and mapping them in the background. Continue to your dashboard; they’ll appear on your group’s page as they’re ready.'}
            </p>
            {g?.group.build_status !== 'failed' && g && (
              <div className="mt-8" aria-live="polite">
                <BuildRows group={g} />
              </div>
            )}
          </GradientPanel>
        ) : fn && !fnPassed ? (
          <RightPanel>
            <h2 className="font-display text-2xl">Call a shared function</h2>
            <p className="mt-3 leading-relaxed text-ink-2">
              <code className="font-mono text-[0.9em]">{fn.slug}</code> is served by {fn.provider_count} of your APIs, so if one goes down another
              answers. Add this call to your app and run it.
            </p>
            <div className="mt-6">
              <div className="flex items-end justify-between gap-2 border-b border-line">
                <LangTabs lang={lang} setLang={setLang} bare />
                {snippet && <CopyButton text={snippet} />}
              </div>
              <div className="mt-4">{snippet ? <Code>{snippet}</Code> : <p className="text-sm text-ink-3">Loading…</p>}</div>
            </div>
            <p className="mt-3 text-xs text-ink-3">
              The X-Ark3-Test header lets your key call functions before they’re published. Remove it after publishing.
            </p>
            {last && (
              <p className="mt-4 text-sm text-warn">
                Last call returned HTTP {last.status}
                {last.code ? ` (${last.code})` : ''}. Waiting for a successful one…
              </p>
            )}
          </RightPanel>
        ) : (
          <GradientPanel>
            <p className="font-display text-3xl leading-[1.15] sm:text-[2.1rem]">Ready to publish.</p>
            <p className="mt-6 text-[15px] leading-relaxed text-white/90">
              Publishing makes your {fns.length} function{fns.length === 1 ? '' : 's'} live at your endpoint.
              {fn ? ' Remove the X-Ark3-Test header from your app once they’re published.' : ''}
            </p>
          </GradientPanel>
        )
      }
    />
  )
}
