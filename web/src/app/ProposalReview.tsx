import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Badge, Button, Card, Code, Empty, ErrorText, Loading } from '../components/ui'
import { api, type ProposalResult } from '../lib/api'
import { useAction } from '../lib/hooks'

/**
 * Review step: shows the functions proposed from this group's selected
 * sources, the validation results for each mapping, and coverage. Nothing is
 * published until the customer approves it here.
 */
export function ProposalReview({ groupId, onPublished, publishedSlugs = [] }: { groupId: string; onPublished: () => void; publishedSlugs?: string[] }) {
  const [result, setResult] = useState<ProposalResult | null>(null)
  const [selected, setSelected] = useState<Record<string, Set<string>>>({})
  const [showMapping, setShowMapping] = useState<string | null>(null)
  const load = useAction()
  const publish = useAction()

  useEffect(() => {
    void load.run(async () => {
      const r = await api.post<ProposalResult>(`/control/groups/${groupId}/functions/propose`)
      setResult(r)
      setSelected(Object.fromEntries(r.proposals.map((p) => [p.operation, new Set(p.candidates.filter((c) => c.valid).map((c) => c.groupSourceId))])))
    })
  }, [groupId]) // eslint-disable-line react-hooks/exhaustive-deps

  if (load.pending || (!result && !load.error)) return <Loading />
  if (load.error) return <ErrorText>{load.error}</ErrorText>
  if (!result) return null

  const toggle = (op: string, id: string) =>
    setSelected((s) => {
      const next = new Set(s[op])
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return { ...s, [op]: next }
    })

  const approve = () =>
    publish.run(async () => {
      for (const p of result.proposals) {
        const ids = [...(selected[p.operation] ?? [])]
        if (!ids.length) continue
        const draft = await api.post<{ function: { id: string } }>(`/control/groups/${groupId}/functions`, { operation: p.operation, groupSourceIds: ids })
        await api.post(`/control/groups/${groupId}/functions/${draft.function.id}/publish`, { candidateIds: undefined })
      }
      onPublished()
    })

  const total = Object.values(selected).reduce((n, s) => n + s.size, 0)

  return (
    <div className="space-y-4">
      {result.proposals.length === 0 && (
        <Empty title="No functions could be proposed">None of the selected sources has a mapping for a supported canonical operation yet.</Empty>
      )}
      {result.proposals.map((p) => {
        const sel = selected[p.operation] ?? new Set()
        const domains = new Set(p.candidates.filter((c) => sel.has(c.groupSourceId)).map((c) => c.failureDomain))
        return (
          <Card
            key={p.operation}
            title={
              <span className="flex flex-wrap items-center gap-2">
                <code>{p.functionSlug}</code>
                <span className="font-normal text-ink-3">
                  {p.title} · {p.operation} v{p.operationVersion}
                </span>
                {publishedSlugs.includes(p.functionSlug) && <Badge tone="accent">already published</Badge>}
              </span>
            }
          >
            <p className="mb-3 text-sm text-ink-2">
              {sel.size} of {p.candidates.length} sources selected · {domains.size} independent failure domain{domains.size === 1 ? '' : 's'}
            </p>
            {domains.size < 2 && (
              <p className="mb-3 flex items-start gap-2 rounded-md border border-warn/50 px-3 py-2 text-sm text-warn">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                Fewer than two independent providers can serve this function, so there’s no real fallback. Connect another subscription you hold to add
                redundancy.
              </p>
            )}
            <ul className="space-y-2">
              {p.candidates.map((c) => (
                <li key={c.groupSourceId} className="rounded-md border border-line p-3">
                  <label className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      className="mt-1 size-4 accent-[var(--accent)]"
                      checked={sel.has(c.groupSourceId)}
                      disabled={!c.valid}
                      onChange={() => toggle(p.operation, c.groupSourceId)}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{c.endpointName}</span>
                      <span className="block text-xs text-ink-3">
                        {c.provider} · failure domain <code>{c.failureDomain}</code> · mapping from {c.provenance.kind === 'template' ? 'internal template' : 'your import'}
                      </span>
                      <span className="mt-2 flex flex-wrap gap-2">
                        {c.tests.map((t) => (
                          <Badge key={t.name} tone={t.passed ? 'good' : 'bad'}>
                            {t.passed ? <CheckCircle2 className="size-3" aria-hidden /> : <XCircle className="size-3" aria-hidden />}
                            {t.name}
                            {t.detail ? `: ${t.detail}` : ''}
                          </Badge>
                        ))}
                      </span>
                    </span>
                    <Button variant="ghost" className="min-h-8 px-2 text-xs" onClick={(e) => (e.preventDefault(), setShowMapping(showMapping === c.groupSourceId ? null : c.groupSourceId))}>
                      {showMapping === c.groupSourceId ? 'Hide mapping' : 'View mapping'}
                    </Button>
                  </label>
                  {showMapping === c.groupSourceId && (
                    <div className="mt-3">
                      <Code>{JSON.stringify(c.mapping, null, 2)}</Code>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        )
      })}
      {result.unmapped.length > 0 && (
        <Card title="Sources without a mapping">
          <ul className="space-y-1 text-sm text-ink-2">
            {result.unmapped.map((u) => (
              <li key={u.groupSourceId}>
                <span className="font-medium text-ink">{u.endpointName}</span>: {u.reason}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <ErrorText>{publish.error}</ErrorText>
      {result.proposals.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" pending={publish.pending} disabled={total === 0} onClick={approve}>
            Approve and publish
          </Button>
          <span className="text-xs text-ink-3">Tests re-run at publish time; any failure blocks publication.</span>
        </div>
      )}
    </div>
  )
}
