import { useState } from 'react'
import { Badge, Button, Card, Code, ErrorText, Field, Input, Loading, PageHeader, Select, Stat } from '../components/ui'
import { api, type GroupSummary } from '../lib/api'
import { timeAgo, useAction, useApi } from '../lib/hooks'
import { useSession } from '../lib/session'
import { useCrumbs } from '../lib/chrome'

interface Key {
  id: string
  name: string
  prefix: string
  scopes: { groups: 'all' | string[] }
  created_at: string
  last_used_at: string | null
  revoked_at: string | null
}

export function Account() {
  useCrumbs([{ label: 'Account' }])
  const { me } = useSession()
  const keys = useApi<{ keys: Key[] }>('/control/keys')
  const groups = useApi<{ groups: GroupSummary[] }>('/control/groups')
  const usage = useApi<{ month: string; logicalRequests: number | null; included: number; plan: string }>('/control/usage')
  const audit = useApi<{ events: Array<{ action: string; target: string | null; created_at: string }> }>('/control/audit')
  const [name, setName] = useState('')
  const [scope, setScope] = useState('all')
  const [secret, setSecret] = useState<string | null>(null)
  const action = useAction()
  const groupName = (id: string) => groups.data?.groups.find((g) => g.id === id)?.display_name ?? 'deleted group'

  return (
    <>
      <PageHeader title="Account" description={me?.user.email} />
      <div className="space-y-6">
        <div className="grid gap-3 sm:grid-cols-3">
          <Stat label="Plan" value={usage.data?.plan === 'free' ? 'Developer (beta)' : (usage.data?.plan ?? '—')} />
          <Stat label={`Logical requests · ${usage.data?.month ?? ''}`} value={usage.data?.logicalRequests?.toLocaleString() ?? '—'} sub={`of ${usage.data?.included.toLocaleString() ?? '—'} included`} />
          <Stat label="Namespace (public)" value={<code className="text-base break-all">{me?.user.publicId}</code>} sub="Used in URLs; not a secret and not a credential" />
        </div>

        <Card title="Gateway keys">
          {secret && (
            <div className="mb-4 space-y-2 rounded-md border border-accent/40 p-3">
              <p className="text-sm font-medium">Copy your new key now. It won’t be shown again.</p>
              <Code copy>{secret}</Code>
              <Button variant="ghost" onClick={() => setSecret(null)}>
                Done
              </Button>
            </div>
          )}
          {keys.loading && !keys.data ? (
            <Loading />
          ) : (
            <ul className="divide-y divide-line">
              {keys.data?.keys.map((k) => (
                <li key={k.id} className="flex flex-wrap items-center gap-3 py-2">
                  <div className="min-w-0 flex-1 basis-56">
                    <p className="text-sm font-medium">{k.name}</p>
                    <p className="text-xs text-ink-3">
                      <code>{k.prefix}…</code> · {k.scopes.groups === 'all' ? 'all groups' : k.scopes.groups.map(groupName).join(', ')} · created {timeAgo(k.created_at)}
                      {k.last_used_at ? ` · last used ${timeAgo(k.last_used_at)}` : ' · never used'}
                    </p>
                  </div>
                  {k.revoked_at ? (
                    <Badge tone="bad">revoked</Badge>
                  ) : (
                    <Button
                      variant="danger"
                      onClick={() => {
                        if (!window.confirm(`Revoke “${k.name}”? Requests using it fail immediately.`)) return
                        void action.run(async () => {
                          await api.post(`/control/keys/${k.id}/revoke`)
                          await keys.reload()
                        })
                      }}
                    >
                      Revoke
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <form
            className="mt-4 flex flex-wrap items-end gap-3 border-t border-line pt-4"
            onSubmit={(e) => {
              e.preventDefault()
              void action.run(async () => {
                const r = await api.post<{ secret: string }>('/control/keys', { name, groups: scope === 'all' ? 'all' : [scope] })
                setSecret(r.secret)
                setName('')
                await keys.reload()
              })
            }}
          >
            <Field label="New key name">
              <Input value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} placeholder="Production" />
            </Field>
            <Field label="Scope">
              <Select value={scope} onChange={(e) => setScope(e.target.value)}>
                <option value="all">All groups</option>
                {groups.data?.groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    Only {g.display_name}
                  </option>
                ))}
              </Select>
            </Field>
            <Button type="submit" variant="primary" pending={action.pending}>
              Create key
            </Button>
          </form>
          <ErrorText>{action.error}</ErrorText>
        </Card>

        <Card title="Account settings">
          <div id="settings" className="grid gap-2 text-sm text-ink-2">
            <p>
              Email: <span className="text-ink">{me?.user.email}</span>
            </p>
            <p>
              Workspace: <span className="text-ink">{me?.workspace.name}</span> ({me?.workspace.role})
            </p>
            <p className="text-xs text-ink-3">Billing, MFA and team members arrive with the paid plans.</p>
          </div>
        </Card>

        <Card title="Recent activity">
          <ul className="space-y-1 text-sm">
            {audit.data?.events.slice(0, 20).map((e, i) => (
              <li key={i} className="flex justify-between gap-3">
                <code className="text-xs">{e.action}</code>
                <span className="text-xs text-ink-3">{timeAgo(e.created_at)}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  )
}
