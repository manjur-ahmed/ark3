import { CheckCircle2, CircleDashed, FlaskConical, HelpCircle, XCircle } from 'lucide-react'
import { useParams } from 'react-router-dom'
import { Badge, Button, Card, ErrorText, Loading, PageHeader, Stat } from '../components/ui'
import { api, type FunctionHealth } from '../lib/api'
import { useCrumbs } from '../lib/chrome'
import { formatMs, formatPct, timeAgo, useAction, useApi } from '../lib/hooks'
import { SnippetBlock } from './Snippets'

// One function: the APIs behind it (which is active, which is the main backup, and whether each
// passed its latest sample test), its recent stats, and the code to call it.

type Role = 'active' | 'backup' | 'standby' | 'unavailable'

interface FnDetail {
  function: { id: string; slug: string; status: string; url: string }
  operation: { slug: string; version: string; title: string }
  candidates: Array<{
    id: string
    enabled: boolean
    endpoint_name: string
    supplier: string
    marketplace: string
    connection_status: string
    role: Role
    last_sampled_at: string | null
    last_sample_ok: boolean | null
    last_sample_detail: string | null
  }>
  exampleInput: Record<string, string>
  health: FunctionHealth | null
}

interface Analytics {
  summary: { logical_requests: number; valid_success_rate: number | null; p95_ms: number | null }
}

const PLATFORM: Record<string, string> = { rapidapi: 'RapidAPI', zyla: 'Zyla API Hub', apimarket: 'API.market', mock: 'Mock marketplace' }

const ROLE: Record<Role, { label: string; tone: 'good' | 'accent' | 'neutral' | 'bad'; order: number }> = {
  active: { label: 'Active', tone: 'good', order: 0 },
  backup: { label: 'Main backup', tone: 'accent', order: 1 },
  standby: { label: 'Standby', tone: 'neutral', order: 2 },
  unavailable: { label: 'Unavailable', tone: 'bad', order: 3 },
}

export function FunctionDetail() {
  const { groupId, functionId } = useParams<{ groupId: string; functionId: string }>()
  const base = `/control/groups/${groupId}/functions/${functionId}`
  const { data, error, loading, reload } = useApi<FnDetail>(base)
  const stats = useApi<Analytics>(`/control/analytics?range=7d&functionId=${functionId}`)
  const group = useApi<{ group: { display_name: string } }>(`/control/groups/${groupId}`)
  const sample = useAction()
  const publish = useAction()
  useCrumbs([
    { label: 'Groups', to: '/app/groups' },
    { label: group.data?.group.display_name ?? '…', to: `/app/groups/${groupId}` },
    { label: data?.function.slug ?? '…' },
  ])

  if (loading && !data) return <Loading />
  if (error) return <ErrorText>{error}</ErrorText>
  if (!data) return null
  const fn = data.function
  const draft = fn.status !== 'published'
  const sources = [...data.candidates].sort((a, b) => ROLE[a.role].order - ROLE[b.role].order)
  const s = stats.data?.summary

  return (
    <>
      <PageHeader
        title={<code>{fn.slug}</code>}
        description={data.operation.title}
        actions={
          <>
            <Badge tone={draft ? 'neutral' : 'good'}>{fn.status}</Badge>
            {draft && (
              <Button
                variant="primary"
                pending={publish.pending}
                onClick={() =>
                  void publish.run(async () => {
                    await api.post(`${base}/publish`)
                    await reload()
                  })
                }
              >
                Publish
              </Button>
            )}
          </>
        }
      />
      <ErrorText>{publish.error}</ErrorText>

      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Requests · 7 days" value={s ? s.logical_requests.toLocaleString() : '—'} />
        <Stat label="Success rate" value={formatPct(s?.valid_success_rate)} />
        <Stat label="95th percentile" value={formatMs(s?.p95_ms)} />
      </div>

      <div className="mt-6 space-y-6">
        <Card
          title={`Sources (${sources.length})`}
          actions={
            <Button pending={sample.pending} onClick={() => void sample.run(async () => (await api.post(`${base}/sample`), await reload()))}>
              <FlaskConical className="size-4" aria-hidden /> Test now
            </Button>
          }
        >
          <p className="mb-3 text-sm text-ink-2">
            ark3 sends each request to the active source first and falls back down the list. Testing calls every source once with the example input
            below, on your own plan.
          </p>
          <ul className="divide-y divide-line rounded-lg border border-line">
            {sources.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                <div className="min-w-0 flex-1 basis-56">
                  <p className="text-sm font-medium">
                    {c.supplier} <span className="font-normal text-ink-3">on {PLATFORM[c.marketplace] ?? c.marketplace}</span>
                  </p>
                  <p className="truncate text-xs text-ink-3">{c.endpoint_name}</p>
                </div>
                <Badge tone={ROLE[c.role].tone}>{ROLE[c.role].label}</Badge>
                <SampleStatus c={c} />
              </li>
            ))}
          </ul>
          <ErrorText>{sample.error}</ErrorText>
        </Card>

        <Card title="Call this function">
          {draft && <p className="mb-3 text-sm text-ink-2">It’s still a draft: the X-Ark3-Test header lets your key call it until it’s published.</p>}
          <SnippetBlock url={fn.url} payload={data.exampleInput} test={draft} />
        </Card>
      </div>
    </>
  )
}

function SampleStatus({ c }: { c: FnDetail['candidates'][number] }) {
  if (!c.last_sampled_at)
    return (
      <span className="flex w-full items-center gap-1.5 text-xs text-ink-3 sm:w-56">
        <CircleDashed className="size-3.5 shrink-0" aria-hidden /> Not tested yet
      </span>
    )
  // null = inconclusive: the API answered but the example input no longer exists there.
  const state = c.last_sample_ok === true ? 'ok' : c.last_sample_ok === null ? 'inconclusive' : 'failed'
  return (
    <span className={`flex w-full items-start gap-1.5 text-xs sm:w-56 ${state === 'ok' ? 'text-good' : state === 'inconclusive' ? 'text-warn' : 'text-bad'}`}>
      {state === 'ok' ? (
        <CheckCircle2 className="mt-px size-3.5 shrink-0" aria-hidden />
      ) : state === 'inconclusive' ? (
        <HelpCircle className="mt-px size-3.5 shrink-0" aria-hidden />
      ) : (
        <XCircle className="mt-px size-3.5 shrink-0" aria-hidden />
      )}
      <span>
        {state === 'ok' ? 'Working' : state === 'inconclusive' ? 'Inconclusive' : 'Failed'} · tested {timeAgo(c.last_sampled_at)}
        {state !== 'ok' && c.last_sample_detail && <span className="block text-ink-3">{c.last_sample_detail}</span>}
      </span>
    </span>
  )
}
