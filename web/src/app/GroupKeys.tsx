import { KeyRound } from 'lucide-react'
import { useState } from 'react'
import { Badge, Button, Card, Code, ErrorText, Loading } from '../components/ui'
import { api } from '../lib/api'
import { timeAgo, useAction, useApi } from '../lib/hooks'

// A group's API keys: the ones that can call it, a way to get a new one
// (keys are shown once and only a hash is kept, so a lost key can't be
// recovered), and revoking a key that was lost or leaked.

interface Key {
  id: string
  name: string
  prefix: string
  scopes: { groups: 'all' | string[] }
  created_at: string
  last_used_at: string | null
  revoked_at: string | null
}

export function GroupKeys({ groupId, groupName }: { groupId: string; groupName: string }) {
  const keys = useApi<{ keys: Key[] }>('/control/keys')
  const [secret, setSecret] = useState<string | null>(null)
  const action = useAction()
  const mine = (keys.data?.keys ?? []).filter((k) => !k.revoked_at && (k.scopes.groups === 'all' || k.scopes.groups.includes(groupId)))

  const generate = () =>
    void action.run(async () => {
      const r = await api.post<{ secret: string }>('/control/keys', { name: `${groupName} key`.slice(0, 60), groups: [groupId] })
      setSecret(r.secret)
      await keys.reload()
    })

  const revoke = (k: Key) => {
    if (!window.confirm(`Revoke “${k.name}” (${k.prefix}…)? Requests using it will fail immediately.`)) return
    void action.run(async () => {
      await api.post(`/control/keys/${k.id}/revoke`)
      await keys.reload()
    })
  }

  return (
    <Card title="API keys">
      <p className="mb-4 text-sm text-ink-2">
        Your app sends one of these keys with every call to this group. Keys are only shown once, so if you’ve lost yours, generate a new one and revoke
        the old one.
      </p>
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
      ) : mine.length === 0 ? (
        <p className="text-sm text-ink-3">No active keys can call this group.</p>
      ) : (
        <ul className="divide-y divide-line">
          {mine.map((k) => (
            <li key={k.id} className="flex flex-wrap items-center gap-3 py-2">
              <KeyRound className="size-4 shrink-0 text-ink-3" aria-hidden />
              <div className="min-w-0 flex-1 basis-56">
                <p className="text-sm font-medium">
                  {k.name} {k.scopes.groups === 'all' && <Badge>all groups</Badge>}
                </p>
                <p className="text-xs text-ink-3">
                  <code>{k.prefix}…</code> · created {timeAgo(k.created_at)}
                  {k.last_used_at ? ` · last used ${timeAgo(k.last_used_at)}` : ' · never used'}
                </p>
              </div>
              <Button variant="danger" onClick={() => revoke(k)}>
                Revoke
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4 border-t border-line pt-4">
        <Button variant="primary" pending={action.pending} onClick={generate}>
          Generate a new key
        </Button>
        <ErrorText>{action.error}</ErrorText>
      </div>
    </Card>
  )
}
