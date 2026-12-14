import { Columns3, Download, List, SearchX, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { featureOn } from '@/app/features'
import { useMemo, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Skeleton } from '@/components/ui/skeleton'
import { BOARD_GROUPS, canDeleteIssue, getCurrentUserId, type BoardGroupBy, type IssueRow, type IssueRowScope } from '@/data/api'
import { cn } from '@/lib/utils'
import { DeleteIssuesDialog } from './DeleteIssuesDialog'
import { useDeleteRights, useExportIssues, useIssueColumns, useIssueQuery, useIssueRows } from './hooks'
import { GROUP_LABELS } from './board'
import { IssueBoard } from './IssueBoard'
import { IssueFilterBar } from './IssueFilterBar'
import { IssueTable, type RowSelection } from './IssueTable'
import { displayNumber, facetOptions, hasFilters, matchesState, runIssueQuery, SAVED_VIEWS, viewRows, type IssueLayout, type SavedViewId } from './query'

/**
 * Saved views, filters and the issue table or board for one project or for every
 * project the signed in person is on. All state is in the URL.
 */
export function IssueList({ scope, actions }: { scope: IssueRowScope; actions?: ReactNode }) {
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

  // Bulk delete: tick rows in the list layout (desktop), then delete them in one go
  const { data: rights } = useDeleteRights()
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const can = useMemo(() => (r: IssueRow) => !!rights && canDeleteIssue(rights, r), [rights])
  const chosen = result.filter((r) => ticked.has(r.id) && can(r))
  const [deleting, setDeleting] = useState(false)
  const selection: RowSelection | undefined =
    rights && result.some(can)
      ? {
          can,
          selected: ticked,
          onChange: (ids, on) =>
            setTicked((prev) => {
              const next = new Set(prev)
              ids.forEach((id) => (on ? next.add(id) : next.delete(id)))
              return next
            }),
        }
      : undefined
  const filtered = hasFilters(query)
  const board = query.layout === 'board'

  const onSort = (key: typeof query.sort) =>
    update(query.sort === key ? { dir: query.dir === 'asc' ? 'desc' : 'asc' } : { sort: key, dir: key === 'pastDue' ? 'desc' : 'asc' })

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2">
      <div role="group" aria-label="Saved views" className="-mx-1 flex min-w-0 flex-1 gap-2 overflow-x-auto px-1 pb-1">
        {SAVED_VIEWS.map((v) => {
          const selected = query.view === v.id
          return (
            <button
              key={v.id}
              type="button"
              aria-pressed={selected}
              onClick={() => reset({ view: v.id, sort: query.sort, dir: query.dir })}
              className={cn(
                'inline-flex shrink-0 items-center gap-2 rounded-md border px-3 py-1 text-sm font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                selected ? 'border-transparent bg-div-navy text-white dark:bg-accent' : 'bg-card text-foreground hover:bg-muted',
              )}
            >
              {v.label}
              <span
                aria-label={`${counts[v.id]} open`}
                className={cn(
                  'rounded px-1.5 text-xs tabular-nums',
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
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>

      <IssueFilterBar
        query={query}
        options={options}
        showProject={allProjects}
        onChange={update}
        visibleColumns={visible}
        onToggleColumn={toggle}
        onResetColumns={resetColumns}
        hideColumns={board}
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
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span aria-live="polite" className="mr-auto">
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
            {!board && chosen.length > 0 && (
              <>
                <span className="text-foreground">{chosen.length} selected</span>
                <Button variant="ghost" size="sm" onClick={() => setTicked(new Set())}>
                  Clear selection
                </Button>
                <Button variant="outline" size="sm" onClick={() => setDeleting(true)}>
                  <Trash2 aria-hidden />
                  Delete {chosen.length}
                </Button>
              </>
            )}
            {featureOn('issueExport') && <ExportButton scope={scope} ids={result.map((r) => r.id)} />}
            {board && <GroupPicker value={query.group} onChange={(group) => update({ group })} />}
            <LayoutToggle value={query.layout} onChange={(layout) => update({ layout })} />
          </div>
          {board ? (
            <IssueBoard rows={result} groupBy={query.group} withProject={allProjects} projectId={scope.projectId} state={query.state} />
          ) : (
            <IssueTable rows={result} columns={columns} withProject={allProjects} sort={query.sort} dir={query.dir} onSort={onSort} selection={selection} />
          )}
          <DeleteIssuesDialog
            issues={chosen.map((r) => ({ id: r.id, label: displayNumber(r, allProjects), title: r.title }))}
            open={deleting}
            onOpenChange={setDeleting}
            onDeleted={() => setTicked(new Set())}
          />
        </>
      )}
    </div>
  )
}

const LAYOUTS: { value: IssueLayout; label: string; icon: typeof List }[] = [
  { value: 'list', label: 'List', icon: List },
  { value: 'board', label: 'Board', icon: Columns3 },
]

function LayoutToggle({ value, onChange }: { value: IssueLayout; onChange: (v: IssueLayout) => void }) {
  return (
    <div role="group" aria-label="Layout" className="inline-flex rounded-full border bg-card p-0.5">
      {LAYOUTS.map(({ value: v, label, icon: Icon }) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
            value === v ? 'bg-div-navy text-white dark:bg-div-blue dark:text-div-navy' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <Icon className="size-3.5" aria-hidden />
          {label}
        </button>
      ))}
    </div>
  )
}

function GroupPicker({ value, onChange }: { value: BoardGroupBy; onChange: (v: BoardGroupBy) => void }) {
  return (
    <label className="inline-flex items-center gap-1.5 text-xs font-semibold">
      Group by
      <SearchSelect size="sm" value={value} onChange={(e) => onChange(e.target.value as BoardGroupBy)} className="rounded-full bg-card text-xs font-semibold">
        {BOARD_GROUPS.map((g) => (
          <SearchSelectOption key={g} value={g}>
            {GROUP_LABELS[g]}
          </SearchSelectOption>
        ))}
      </SearchSelect>
    </label>
  )
}

/** Excel export of exactly the issues on screen: the current view, filters and sort. */
function ExportButton({ scope, ids }: { scope: IssueRowScope; ids: string[] }) {
  const exporter = useExportIssues(scope)
  const run = () =>
    exporter.mutate(ids, {
      onSuccess: (data) => toast.success(`Exported ${data.rows.length} ${data.rows.length === 1 ? 'issue' : 'issues'}`, { description: data.fileName }),
      onError: (e) => toast.error('Export failed', { description: e instanceof Error ? e.message : undefined }),
    })
  return (
    <Button variant="outline" size="sm" onClick={run} disabled={exporter.isPending || ids.length === 0} title="Download these issues as an Excel tracker">
      <Download aria-hidden />
      {exporter.isPending ? 'Exporting' : 'Export to Excel'}
    </Button>
  )
}
