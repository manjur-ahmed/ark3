import { Plus } from 'lucide-react'
import { Link } from 'react-router-dom'
import { CopyButton, Empty, ErrorText, Loading, PageHeader, ReadinessBadge } from '../components/ui'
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
      <PageHeader
        title="Groups"
        description="Each group is a set of your imported APIs behind one stable base URL. Requests only ever fall back within the group."
      />
      <ErrorText>{error}</ErrorText>
      {loading && !data ? (
        <Loading />
      ) : !data?.groups.length ? (
        <Empty title="No groups yet">
          Create a group from APIs you’ve imported in <Link className="text-accent underline" to="/app/platforms">Connected platforms</Link>.
        </Empty>
      ) : (
        <div className="overflow-hidden rounded-lg border border-line bg-surface">
          <ul className="divide-y divide-line">
            {data.groups.map((g) => (
              <li key={g.id} className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
                <div className="min-w-0 flex-1 basis-64">
                  <Link to={`/app/groups/${g.id}`} className="font-medium hover:underline">
                    {g.display_name}
                  </Link>
                  <div className="mt-0.5 flex min-w-0 items-center gap-1">
                    <code className="truncate text-xs text-ink-3">{g.base_url}</code>
                    <CopyButton text={g.base_url} label="Copy URL" />
                  </div>
                </div>
                <span className="text-sm text-ink-2 tabular-nums">{g.source_count} sources</span>
                <span className="text-sm text-ink-2 tabular-nums">{g.function_count} published functions</span>
                <ReadinessBadge value={g.health} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  )
}
