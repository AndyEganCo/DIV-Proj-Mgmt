import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { PastDueBadge, PriorityBadge, StatusBadge } from '@/components/StatusBadge'
import { Checkbox } from '@/components/ui/checkbox'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { IssueRow } from '@/data/api'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import type { IssueColumn } from './columns'
import { displayNumber, type SortKey } from './query'
import { useTrackerBase } from '../tracker/base'
import { projectRefOf } from '@/lib/projectRef'

export const issueLink = (r: Pick<IssueRow, 'projectId' | 'id'>) => `/projects/${projectRefOf(r.projectId)}/issues/${r.id}`

/** Ticking rows for a bulk action. Only rows `can` allows get a box. */
export interface RowSelection {
  can: (r: IssueRow) => boolean
  selected: ReadonlySet<string>
  onChange: (ids: string[], on: boolean) => void
}

interface Props {
  selection?: RowSelection
  rows: IssueRow[]
  columns: IssueColumn[]
  withProject: boolean
  sort: SortKey
  dir: 'asc' | 'desc'
  onSort: (key: SortKey) => void
}

/**
 * The shared issue table. A dense, sortable table on desktop that collapses
 * to cards below the md breakpoint so installers can scan it on a phone.
 */
export function IssueTable(props: Props) {
  return (
    <>
      <DesktopTable {...props} />
      <MobileCards rows={props.rows} withProject={props.withProject} />
    </>
  )
}

function DesktopTable({ rows, columns, withProject, sort, dir, onSort, selection }: Props) {
  const navigate = useNavigate()
  const base = useTrackerBase()
  const pickable = selection ? rows.filter(selection.can).map((r) => r.id) : []
  const picked = pickable.filter((id) => selection?.selected.has(id)).length
  const allState = picked === 0 ? false : picked === pickable.length ? true : 'indeterminate'
  return (
    <div className="hidden overflow-hidden rounded-2xl border bg-card md:block" data-testid="issue-table">
      <Table>
        <TableHeader className="bg-muted/50">
          <TableRow className="hover:bg-transparent">
            {selection && (
              <TableHead className="h-10 w-10 px-3">
                {pickable.length > 0 && (
                  <Checkbox aria-label="Select all issues you can delete" checked={allState} onCheckedChange={(on) => selection.onChange(pickable, on === true)} />
                )}
              </TableHead>
            )}
            {columns.map((c) => {
              const active = sort === c.id
              const Icon = !active ? ChevronsUpDown : dir === 'asc' ? ArrowUp : ArrowDown
              return (
                <TableHead key={c.id} aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'} className="h-10 px-3">
                  <button
                    type="button"
                    onClick={() => onSort(c.id)}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-full text-xs font-semibold tracking-wide whitespace-nowrap text-muted-foreground uppercase hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                      active && 'text-foreground',
                    )}
                  >
                    {c.label}
                    <Icon className={cn('size-3.5', !active && 'opacity-40')} aria-hidden />
                  </button>
                </TableHead>
              )
            })}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow
              key={r.id}
              className="cursor-pointer"
              data-state={selection?.selected.has(r.id) ? 'selected' : undefined}
              onClick={() => navigate(base + issueLink(r))}
            >
              {selection && (
                <TableCell className="w-10 px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                  {selection.can(r) && (
                    <Checkbox
                      aria-label={`Select ${r.title}`}
                      checked={selection.selected.has(r.id)}
                      onCheckedChange={(on) => selection.onChange([r.id], on === true)}
                    />
                  )}
                </TableCell>
              )}
              {columns.map((c) => (
                <TableCell key={c.id} className={cn('px-3 py-2.5 whitespace-normal', c.className)}>
                  {c.id === 'title' ? (
                    <Link to={base + issueLink(r)} className="hover:text-link hover:underline" onClick={(e) => e.stopPropagation()}>
                      {r.title}
                    </Link>
                  ) : (
                    c.cell(r, { withProject })
                  )}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

function MobileCards({ rows, withProject }: { rows: IssueRow[]; withProject: boolean }) {
  const base = useTrackerBase()
  return (
    <ul className="space-y-2 md:hidden" data-testid="issue-cards">
      {rows.map((r) => (
        <li key={r.id}>
          <Link to={base + issueLink(r)} className="block rounded-2xl border bg-card p-4 transition-colors hover:bg-muted/50 active:bg-muted">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground tabular-nums">{displayNumber(r, withProject)}</span>
              <PriorityBadge priority={r.priority} />
            </div>
            <div className="mt-1.5 text-sm leading-snug font-semibold">{r.title}</div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <StatusBadge status={r.status} />
              {r.pastDueDays ? <PastDueBadge days={r.pastDueDays} /> : null}
              <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                {r.closedDate ? `Closed ${formatDate(r.closedDate, 'MMM d')}` : r.dueDate ? `Due ${formatDate(r.dueDate, 'MMM d')}` : 'No due date'}
              </span>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  )
}
