import { SearchX } from 'lucide-react'
import { useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Skeleton } from '@/components/ui/skeleton'
import { getCurrentUserId, type IssueRowScope } from '@/data/api'
import { cn } from '@/lib/utils'
import { useIssueColumns, useIssueQuery, useIssueRows } from './hooks'
import { IssueFilterBar } from './IssueFilterBar'
import { IssueTable } from './IssueTable'
import { facetOptions, hasFilters, matchesState, runIssueQuery, SAVED_VIEWS, viewRows, type SavedViewId } from './query'

/**
 * Saved views, filters and the issue table for one project or for every
 * project the signed in person is on. All state is in the URL.
 */
export function IssueList({ scope }: { scope: IssueRowScope }) {
  const allProjects = !scope.projectId
  const me = getCurrentUserId()
  const { data: rows, isLoading } = useIssueRows(scope)
  const { query, update, reset } = useIssueQuery()
  const { columns, visible, toggle, resetColumns } = useIssueColumns()

  const all = useMemo(() => rows ?? [], [rows])
  const options = useMemo(() => facetOptions(all), [all])
  const result = useMemo(() => runIssueQuery(all, query, me), [all, query, me])
  const counts = useMemo(
    () => Object.fromEntries(SAVED_VIEWS.map((v) => [v.id, viewRows(all, v.id, me).filter((r) => matchesState(r, 'open')).length])) as Record<SavedViewId, number>,
    [all, me],
  )
  const pastDue = result.filter((r) => (r.pastDueDays ?? 0) > 0).length
  const filtered = hasFilters(query)

  const onSort = (key: typeof query.sort) =>
    update(query.sort === key ? { dir: query.dir === 'asc' ? 'desc' : 'asc' } : { sort: key, dir: key === 'pastDue' ? 'desc' : 'asc' })

  return (
    <div className="space-y-4">
      <div role="group" aria-label="Saved views" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {SAVED_VIEWS.map((v) => {
          const selected = query.view === v.id
          return (
            <button
              key={v.id}
              type="button"
              aria-pressed={selected}
              onClick={() => reset({ view: v.id, sort: query.sort, dir: query.dir })}
              className={cn(
                'inline-flex shrink-0 items-center gap-2 rounded-full border px-4 py-1.5 text-sm font-semibold whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                selected ? 'border-transparent bg-div-navy text-white dark:bg-div-blue dark:text-div-navy' : 'bg-card text-foreground hover:bg-muted',
              )}
            >
              {v.label}
              <span
                aria-label={`${counts[v.id]} open`}
                className={cn(
                  'rounded-full px-1.5 text-xs tabular-nums',
                  selected ? 'bg-white/20' : 'bg-muted text-muted-foreground',
                  !selected && v.id === 'overdue' && counts.overdue > 0 && 'bg-div-red/15 text-div-red dark:bg-div-red dark:text-white',
                )}
              >
                {isLoading ? '' : counts[v.id]}
              </span>
            </button>
          )
        })}
      </div>

      <IssueFilterBar
        query={query}
        options={options}
        showProject={allProjects}
        onChange={update}
        visibleColumns={visible}
        onToggleColumn={toggle}
        onResetColumns={resetColumns}
      />

      {isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-12 rounded-2xl" />
          ))}
        </div>
      ) : result.length === 0 ? (
        <Empty className="rounded-3xl border border-dashed py-14">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <SearchX />
            </EmptyMedia>
            <EmptyTitle>No issues match</EmptyTitle>
            <EmptyDescription>
              {query.view === 'all' && !filtered ? 'Nothing logged here yet.' : 'Try another view or clear the filters.'}
            </EmptyDescription>
          </EmptyHeader>
          {(filtered || query.view !== 'all') && (
            <EmptyContent>
              <Button variant="outline" onClick={() => reset()}>
                Show all open issues
              </Button>
            </EmptyContent>
          )}
        </Empty>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
            <span aria-live="polite">
              {result.length} {result.length === 1 ? 'issue' : 'issues'}
              {pastDue > 0 && (
                <>
                  , <span className="font-semibold text-div-red">{pastDue} past due</span>
                </>
              )}
            </span>
            {filtered && (
              <Button variant="ghost" size="sm" onClick={() => reset({ view: query.view, sort: query.sort, dir: query.dir })}>
                Clear filters
              </Button>
            )}
          </div>
          <IssueTable rows={result} columns={columns} withProject={allProjects} sort={query.sort} dir={query.dir} onSort={onSort} />
        </>
      )}
    </div>
  )
}
