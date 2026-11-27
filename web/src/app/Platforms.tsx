import { useState } from 'react'
import { Badge, Button, Card, ErrorText, Field, Input, Loading, PageHeader, Select, Textarea } from '../components/ui'
import { api, type Connection, type Platform } from '../lib/api'
import { formatMicros, useAction, useApi } from '../lib/hooks'
import { useCrumbs } from '../lib/chrome'

const STATUS_TONE = { active: 'good', unverified: 'neutral', invalid: 'bad', revoked: 'bad' } as const

export function Platforms() {
  useCrumbs([{ label: 'Connected platforms' }])
  const platforms = useApi<{ platforms: Platform[] }>('/control/platforms')
  const conns = useApi<{ connections: Connection[] }>('/control/connections')
  if ((platforms.loading && !platforms.data) || (conns.loading && !conns.data)) return <Loading />
  // The dev-only mock marketplace is listed only when this environment enables it.
  const list = (platforms.data?.platforms ?? []).filter((p) => p.marketplace !== 'mock' || p.available)

  return (
    <>
      <PageHeader
        title="Connected platforms"
        description="Your own accounts at API marketplaces and providers. ark3 imports only APIs you already subscribe to and calls them with your credentials."
      />
      <ErrorText>{platforms.error ?? conns.error}</ErrorText>
      <div className="space-y-6">
        {list.map((p) => (
          <PlatformCard key={p.marketplace} platform={p} connections={(conns.data?.connections ?? []).filter((c) => c.marketplace === p.marketplace)} reload={conns.reload} />
        ))}
      </div>
    </>
  )
}

function PlatformCard({ platform, connections, reload }: { platform: Platform; connections: Connection[]; reload: () => Promise<void> }) {
  const [adding, setAdding] = useState(false)
  return (
    <Card
      title={
        <span className="flex flex-wrap items-center gap-2">
          {platform.label}
          {!platform.available && <Badge>not yet available</Badge>}
          {platform.available && !platform.liveDispatch && <Badge tone="warn">live calls off</Badge>}
        </span>
      }
      actions={platform.available && !adding ? <Button onClick={() => setAdding(true)}>Connect account</Button> : undefined}
    >
      <p className="text-sm text-ink-2">{platform.availabilityNote}</p>
      <p className="mt-1 text-xs text-ink-3">
        Subscription discovery: <strong>{platform.discovery}</strong>. {platform.discoveryNote}
      </p>
      {adding && <ConnectForm platform={platform} onDone={async () => (setAdding(false), await reload())} onCancel={() => setAdding(false)} />}
      {connections.map((c) => (
        <ConnectionBlock key={c.id} connection={c} reload={reload} />
      ))}
    </Card>
  )
}

function ConnectForm({ platform, onDone, onCancel }: { platform: Platform; onDone: () => void; onCancel: () => void }) {
  const [label, setLabel] = useState(`My ${platform.label} account`)
  const [secret, setSecret] = useState('')
  const [header, setHeader] = useState('Authorization')
  const [scheme, setScheme] = useState('Bearer')
  const action = useAction()
  return (
    <form
      className="mt-4 grid max-w-2xl gap-3 rounded-md border border-line p-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault()
        void action.run(async () => {
          await api.post('/control/connections', {
            marketplace: platform.marketplace,
            label,
            secret,
            authConfig: platform.marketplace === 'direct' ? { header, ...(scheme ? { scheme } : {}) } : {},
          })
          onDone()
        })
      }}
    >
      <Field label="Label">
        <Input value={label} onChange={(e) => setLabel(e.target.value)} required maxLength={80} />
      </Field>
      <Field label={platform.marketplace === 'rapidapi' ? 'RapidAPI key' : 'API key'} hint="Encrypted at rest and only ever shown masked.">
        <Input type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} required />
      </Field>
      {platform.marketplace === 'direct' && (
        <>
          <Field label="Auth header">
            <Input value={header} onChange={(e) => setHeader(e.target.value)} />
          </Field>
          <Field label="Scheme (optional)" hint="e.g. Bearer. Leave blank to send the key as-is.">
            <Input value={scheme} onChange={(e) => setScheme(e.target.value)} />
          </Field>
        </>
      )}
      <div className="sm:col-span-2">
        <ErrorText>{action.error}</ErrorText>
        <div className="mt-2 flex gap-2">
          <Button type="submit" variant="primary" pending={action.pending}>
            Connect
          </Button>
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </div>
    </form>
  )
}

function ConnectionBlock({ connection: c, reload }: { connection: Connection; reload: () => Promise<void> }) {
  const [importing, setImporting] = useState(false)
  const action = useAction()
  const [note, setNote] = useState<string | null>(null)
  return (
    <div className="mt-4 rounded-md border border-line">
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
        <div className="min-w-0 flex-1 basis-48">
          <p className="font-medium">{c.label}</p>
          <p className="text-xs text-ink-3">
            Key <code>{c.secret}</code>
          </p>
        </div>
        <Badge tone={STATUS_TONE[c.status]}>{c.status}</Badge>
        <Button
          variant="ghost"
          pending={action.pending}
          onClick={() =>
            action.run(async () => {
              const r = await api.post<{ status: string }>(`/control/connections/${c.id}/test`)
              setNote(r.status === 'unverified' ? 'This platform can only verify a key by calling a subscribed API, so it stays unverified until the first valid response.' : `Status: ${r.status}`)
              await reload()
            })
          }
        >
          Verify
        </Button>
        {c.platform?.discovery === 'supported' && (
          <Button
            pending={action.pending}
            onClick={() =>
              action.run(async () => {
                const r = await api.post<{ imported: number; discovered: number }>(`/control/connections/${c.id}/refresh`)
                setNote(`Found ${r.discovered} subscriptions; imported ${r.imported} new.`)
                await reload()
              })
            }
          >
            Refresh imports
          </Button>
        )}
        <Button onClick={() => setImporting(!importing)}>{importing ? 'Close import' : 'Import manually'}</Button>
        <Button
          variant="danger"
          pending={action.pending}
          onClick={() => {
            if (!window.confirm(`Remove “${c.label}”? Its APIs stop serving in every group immediately.`)) return
            void action.run(async () => {
              await api.del(`/control/connections/${c.id}`)
              await reload()
            })
          }}
        >
          Remove
        </Button>
      </div>
      <div className="space-y-3 p-4">
        {note && <p className="text-sm text-ink-2">{note}</p>}
        <ErrorText>{action.error}</ErrorText>
        {importing && <ManualImport connection={c} onDone={async () => (setImporting(false), await reload())} />}
        {c.endpoints.length === 0 ? (
          <p className="text-sm text-ink-3">No APIs imported from this account yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {c.endpoints.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-3 py-2">
                <div className="min-w-0 flex-1 basis-60">
                  <p className="text-sm font-medium">{e.name}</p>
                  <p className="truncate text-xs text-ink-3">
                    {e.supplier} · <code>{e.method} {e.path}</code> · cost/call {formatMicros(e.cost_micros, e.currency)}
                  </p>
                </div>
                <span className="text-xs text-ink-3">{e.group_count} groups</span>
                {!e.has_template && !e.has_mapping && <Badge tone="warn">no mapping</Badge>}
                <Button
                  variant="ghost"
                  className="text-xs"
                  onClick={() =>
                    action.run(async () => {
                      if (!window.confirm(`Remove “${e.name}”? It stops serving in every group.`)) return
                      await api.del(`/control/endpoints/${e.id}`)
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
      </div>
    </div>
  )
}

const MAPPING_EXAMPLE = `{
  "operation": "instagram.get_post",
  "mapping": {
    "request": { "params": [{ "from": "shortcode", "in": "query", "name": "code" }] },
    "response": { "fields": [
      { "from": "/result/shortcode", "to": "shortcode", "transform": "string" },
      { "from": "/result/likes", "to": "like_count", "transform": "int_strict" },
      { "from": "/result/owner/username", "to": "author.username", "transform": "string" }
    ] }
  },
  "fixture": {
    "input": { "shortcode": "abc12345" },
    "response": { "result": { "shortcode": "abc12345", "likes": 3, "owner": { "username": "someone" } } }
  }
}`

function ManualImport({ connection, onDone }: { connection: Connection; onDone: () => void }) {
  const [f, setF] = useState({ name: '', supplier: '', failureDomain: '', method: 'GET', baseUrl: '', path: '/', headers: '{}', cost: '', mapping: '' })
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value })
  const action = useAction()
  return (
    <form
      className="grid gap-3 rounded-md border border-line bg-surface-2 p-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault()
        void action.run(async () => {
          const parse = (s: string, what: string) => {
            try {
              return JSON.parse(s)
            } catch {
              throw new Error(`${what} is not valid JSON`)
            }
          }
          await api.post('/control/imports', {
            connectionId: connection.id,
            name: f.name,
            supplier: f.supplier,
            failureDomain: f.failureDomain || undefined,
            method: f.method,
            baseUrl: f.baseUrl,
            path: f.path,
            staticHeaders: parse(f.headers || '{}', 'Headers'),
            costMicros: f.cost === '' ? null : Math.round(Number(f.cost) * 1_000_000),
            mapping: f.mapping.trim() ? parse(f.mapping, 'Mapping') : undefined,
          })
          onDone()
        })
      }}
    >
      <p className="text-sm text-ink-2 sm:col-span-2">
        Import an endpoint you already subscribe to, from its documentation. Only public HTTPS hosts are accepted. Credentials come from this connection, never from these fields.
      </p>
      <Field label="Name">
        <Input value={f.name} onChange={set('name')} required placeholder="Post details" />
      </Field>
      <Field label="Actual supplier" hint="Who really serves the data. The same supplier on two marketplaces is one failure domain.">
        <Input value={f.supplier} onChange={set('supplier')} required />
      </Field>
      <Field label="Failure domain (optional)" hint="Defaults to the supplier name.">
        <Input value={f.failureDomain} onChange={set('failureDomain')} />
      </Field>
      <Field label="Method">
        <Select value={f.method} onChange={set('method')}>
          <option>GET</option>
          <option>POST</option>
        </Select>
      </Field>
      <Field label="Base URL">
        <Input value={f.baseUrl} onChange={set('baseUrl')} required placeholder="https://example-api.p.rapidapi.com" />
      </Field>
      <Field label="Path" hint="Use {name} for path parameters.">
        <Input value={f.path} onChange={set('path')} required />
      </Field>
      <Field label="Static headers (JSON)" hint={connection.marketplace === 'rapidapi' ? 'Include X-RapidAPI-Host as shown on the listing.' : 'Non-secret headers only.'}>
        <Input value={f.headers} onChange={set('headers')} className="font-mono text-xs" />
      </Field>
      <Field label="Cost per call (USD, optional)" hint="Leave blank if unknown. Unknown-cost sources are excluded under hard caps.">
        <Input type="number" min={0} step="0.0001" value={f.cost} onChange={set('cost')} />
      </Field>
      <div className="sm:col-span-2">
        <Field label="Mapping and fixture (optional JSON)" hint="Deterministic mapping to a canonical function, validated against your fixture before import. Without one, the endpoint can’t be proposed yet.">
          <Textarea rows={8} value={f.mapping} onChange={set('mapping')} placeholder={MAPPING_EXAMPLE} />
        </Field>
      </div>
      <div className="sm:col-span-2">
        <ErrorText>{action.error}</ErrorText>
        <Button type="submit" variant="primary" pending={action.pending} className="mt-2">
          Import endpoint
        </Button>
      </div>
    </form>
  )
}
