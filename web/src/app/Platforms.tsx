import { KeyRound } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Badge, Button, ErrorText, Input, Loading, PageHeader } from '../components/ui'
import { api, type Connection, type Platform } from '../lib/api'
import { useCrumbs } from '../lib/chrome'
import { timeAgo, useAction, useApi } from '../lib/hooks'

// The marketplaces ark3 supports and the key connected for each. Nothing else.

const STATUS: Record<Connection['status'], { label: string; tone: 'good' | 'neutral' | 'bad' }> = {
  active: { label: 'working', tone: 'good' },
  unverified: { label: 'not used yet', tone: 'neutral' },
  invalid: { label: 'rejected by the platform', tone: 'bad' },
  revoked: { label: 'removed', tone: 'bad' },
}

export function Platforms() {
  useCrumbs([{ label: 'Connected platforms' }])
  const platforms = useApi<{ platforms: Platform[] }>('/control/platforms')
  const conns = useApi<{ connections: Connection[] }>('/control/connections')
  if ((platforms.loading && !platforms.data) || (conns.loading && !conns.data)) return <Loading />
  // The dev-only mock marketplace is listed only when this environment enables it.
  const list = (platforms.data?.platforms ?? []).filter((p) => p.marketplace !== 'mock' || p.available)

  return (
    <>
      <PageHeader title="Connected platforms" description="Your API marketplace keys. ark3 calls the APIs you subscribe to with them, on your own plans." />
      <ErrorText>{platforms.error ?? conns.error}</ErrorText>
      <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
        {list.map((p) => (
          <PlatformRow key={p.marketplace} platform={p} connection={(conns.data?.connections ?? []).find((c) => c.marketplace === p.marketplace)} reload={conns.reload} />
        ))}
      </ul>
    </>
  )
}

function PlatformRow({ platform, connection, reload }: { platform: Platform; connection: Connection | undefined; reload: () => Promise<void> }) {
  const [editing, setEditing] = useState(false)
  const [key, setKey] = useState('')
  const action = useAction()
  const status = connection ? STATUS[connection.status] : null

  const save = (e: FormEvent) => {
    e.preventDefault()
    void action.run(async () => {
      // Marketplace keys are saved through the same route onboarding uses (creates or replaces the key).
      if (platform.marketplace === 'rapidapi') await api.post('/control/quickstart/import', { rapidApiKey: key.trim() })
      else if (platform.marketplace === 'zyla') await api.post('/control/quickstart/import', { zylaApiKey: key.trim() })
      else if (platform.marketplace === 'apimarket') await api.post('/control/quickstart/import', { apiMarketKey: key.trim() })
      else await api.post('/control/connections', { marketplace: platform.marketplace, label: platform.label, secret: key.trim() })
      setKey('')
      setEditing(false)
      await reload()
    })
  }

  const remove = () => {
    if (!connection || !window.confirm(`Remove your ${platform.label} key? ark3 stops calling ${platform.label} APIs straight away, in every group.`)) return
    void action.run(async () => {
      await api.del(`/control/connections/${connection.id}`)
      await reload()
    })
  }

  return (
    <li className="px-4 py-3.5">
      <div className="flex flex-wrap items-center gap-3">
        <span className={`grid size-9 shrink-0 place-items-center rounded-lg text-sm font-semibold ${platform.available ? 'bg-ink text-surface' : 'bg-surface-2 text-ink-3'}`} aria-hidden>
          {platform.label[0]}
        </span>
        <div className="min-w-0 flex-1 basis-48">
          <p className="font-medium">{platform.label}</p>
          {connection ? (
            <p className="flex flex-wrap items-center gap-2 text-sm text-ink-3">
              <KeyRound className="size-3.5" aria-hidden />
              <code className="font-mono">{connection.secret}</code>
              <span>· added {timeAgo(connection.created_at)}</span>
              {status && <Badge tone={status.tone}>{status.label}</Badge>}
            </p>
          ) : (
            <p className="text-sm text-ink-3">{platform.available ? 'No key connected' : 'Coming soon'}</p>
          )}
        </div>
        {platform.available && !editing && (
          <div className="flex gap-2">
            <Button onClick={() => setEditing(true)}>{connection ? 'Replace key' : 'Add key'}</Button>
            {connection && (
              <Button variant="danger" pending={action.pending} onClick={remove}>
                Remove
              </Button>
            )}
          </div>
        )}
      </div>
      {editing && (
        <form onSubmit={save} className="mt-3 flex flex-wrap gap-2 sm:pl-12">
          <Input
            type="password"
            autoComplete="off"
            spellCheck={false}
            autoFocus
            required
            minLength={8}
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder={platform.marketplace === 'rapidapi' ? 'X-RapidAPI-Key' : platform.marketplace === 'zyla' ? 'Your Zyla API key' : platform.marketplace === 'apimarket' ? 'Your API.market key' : 'API key'}
            className="min-w-0 flex-1 basis-64 font-mono"
          />
          <Button type="submit" variant="primary" pending={action.pending}>
            Save key
          </Button>
          <Button type="button" variant="ghost" onClick={() => (setEditing(false), setKey(''))}>
            Cancel
          </Button>
        </form>
      )}
      <div className="sm:pl-12">
        <ErrorText>{action.error}</ErrorText>
      </div>
    </li>
  )
}
