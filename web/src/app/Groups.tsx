import { ChevronRight, Plus } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Empty, ErrorText, Loading, PageHeader, ReadinessBadge } from '../components/ui'
import type { GroupSummary } from '../lib/api'
import { TopbarActions, useCrumbs } from '../lib/chrome'
import { useApi } from '../lib/hooks'

export function Groups() {
  const { data, error, loading } = useApi<{ groups: GroupSummary[] }>('/control/groups')
  useCrumbs([{ label: 'Groups' }])
  return (
    <>
      <TopbarActions>
        <Link to="/onboarding?step=group" className="inline-flex min-h-8 items-center gap-1.5 rounded-md bg-accent px-3 text-sm font-medium text-accent-ink hover:opacity-90">
          <Plus className="size-4" aria-hidden /> Create group
        </Link>
      </TopbarActions>
      <PageHeader title="Groups" description="Each group is one stable endpoint for a set of your APIs. Requests only ever fall back within the group." />
      <ErrorText>{error}</ErrorText>
      {loading && !data ? (
        <Loading />
      ) : !data?.groups.length ? (
        <Empty title="No groups yet">
          <Link className="text-accent underline" to="/onboarding?step=group">
            Create your first group
          </Link>{' '}
          from the APIs you subscribe to.
        </Empty>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
          {data.groups.map((g) => (
            <li key={g.id}>
              <Link to={`/app/groups/${g.id}`} className="group flex items-center gap-x-6 gap-y-2 px-4 py-3.5 transition hover:bg-surface-2">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{g.display_name}</p>
                  <code className="block truncate text-xs text-ink-3">{g.base_url}</code>
                </div>
                <span className="hidden text-sm text-ink-2 tabular-nums sm:inline">
                  {g.function_count} published function{g.function_count === 1 ? '' : 's'}
                </span>
                <span className="hidden sm:inline">
                  <ReadinessBadge value={g.health} />
                </span>
                <ChevronRight className="size-4 shrink-0 text-ink-3 transition group-hover:translate-x-0.5 group-hover:text-ink" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
