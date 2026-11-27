import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button, Card, Empty, ErrorText, Field, Input, Loading, PageHeader } from '../components/ui'
import { api, type Connection } from '../lib/api'
import { useAction, useApi } from '../lib/hooks'
import { useSession } from '../lib/session'
import { useCrumbs } from '../lib/chrome'
import { ProposalReview } from './ProposalReview'

const slugify = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)

const STEPS = ['Name', 'Sources', 'Review functions'] as const

export function CreateGroup() {
  useCrumbs([{ label: 'Groups', to: '/app/groups' }, { label: 'New group' }])
  const { me } = useSession()
  const navigate = useNavigate()
  const [step, setStep] = useState(0)
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [slugEdited, setSlugEdited] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [groupId, setGroupId] = useState<string | null>(null)
  const conns = useApi<{ connections: Connection[] }>('/control/connections')
  const create = useAction()
  const effectiveSlug = slugEdited ? slug : slugify(name)
  const usable = useMemo(() => (conns.data?.connections ?? []).filter((c) => c.status !== 'invalid' && c.endpoints.length), [conns.data])

  const submit = () =>
    create.run(async () => {
      const r = await api.post<{ group: { id: string } }>('/control/groups', { displayName: name, slug: effectiveSlug, endpointIds: [...picked] })
      setGroupId(r.group.id)
      setStep(2)
    })

  return (
    <>
      <PageHeader title="Create group" />
      <ol className="mb-6 flex flex-wrap gap-2 text-sm" aria-label="Progress">
        {STEPS.map((s, i) => (
          <li key={s} className={`rounded-full border px-3 py-1 ${i === step ? 'border-accent text-accent' : i < step ? 'border-line text-ink-2' : 'border-line text-ink-3'}`} aria-current={i === step ? 'step' : undefined}>
            {i + 1}. {s}
          </li>
        ))}
      </ol>

      {step === 0 && (
        <Card>
          <div className="max-w-lg space-y-4">
            <Field label="Group name" hint="A display label. You can rename it later without changing the URL.">
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Instagram APIs" autoFocus maxLength={80} />
            </Field>
            <Field label="URL slug" hint="Stable once published. Lowercase letters, digits and hyphens.">
              <Input
                value={effectiveSlug}
                onChange={(e) => {
                  setSlugEdited(true)
                  setSlug(e.target.value)
                }}
                pattern="[a-z0-9]+(-[a-z0-9]+)*"
              />
            </Field>
            <p className="text-xs break-all text-ink-3">
              Base URL: <code>{`${me?.gatewayBaseUrl}/${effectiveSlug || '…'}`}</code>
            </p>
            <Button variant="primary" disabled={!name.trim() || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(effectiveSlug)} onClick={() => setStep(1)}>
              Next: choose sources
            </Button>
          </div>
        </Card>
      )}

      {step === 1 && (
        <div className="space-y-4">
          <p className="text-sm text-ink-2">Select the imported APIs that belong in this group. Sources can be in several groups. Only APIs you’ve imported appear here.</p>
          {conns.loading && !conns.data ? (
            <Loading />
          ) : usable.length === 0 ? (
            <Empty title="No imported APIs yet">
              Connect an account and import the APIs you subscribe to in <Link className="text-accent underline" to="/app/platforms">Connected platforms</Link>.
            </Empty>
          ) : (
            usable.map((c) => (
              <Card key={c.id} title={`${c.label} · ${c.platform?.label ?? c.marketplace}`}>
                <ul className="space-y-2">
                  {c.endpoints.map((e) => (
                    <li key={e.id}>
                      <label className="flex items-start gap-3 rounded-md border border-line p-3 hover:bg-surface-2">
                        <input
                          type="checkbox"
                          className="mt-1 size-4 accent-[var(--accent)]"
                          checked={picked.has(e.id)}
                          onChange={() =>
                            setPicked((p) => {
                              const n = new Set(p)
                              if (n.has(e.id)) n.delete(e.id)
                              else n.add(e.id)
                              return n
                            })
                          }
                        />
                        <span className="min-w-0">
                          <span className="block font-medium">{e.name}</span>
                          <span className="block truncate text-xs text-ink-3">
                            {e.supplier} · <code>{e.method} {e.path}</code>
                          </span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </Card>
            ))
          )}
          <ErrorText>{create.error}</ErrorText>
          <div className="flex gap-2">
            <Button onClick={() => setStep(0)}>Back</Button>
            <Button variant="primary" pending={create.pending} disabled={picked.size === 0} onClick={submit}>
              Create group and propose functions
            </Button>
          </div>
        </div>
      )}

      {step === 2 && groupId && (
        <div className="space-y-4">
          <p className="text-sm text-ink-2">
            Proposed from the {picked.size} sources you selected. Each function is served only by sources that genuinely support it. Review, then publish.
          </p>
          <ProposalReview groupId={groupId} onPublished={() => navigate(`/app/groups/${groupId}`)} />
          <Button variant="ghost" onClick={() => navigate(`/app/groups/${groupId}`)}>
            Skip for now
          </Button>
        </div>
      )}
    </>
  )
}
