import type { ReactNode } from 'react'
import { PastDueBadge, PriorityBadge, StatusBadge } from '@/components/StatusBadge'
import type { IssueRow } from '@/data/api'
import { formatDate } from '@/lib/dates'
import { displayNumber, type SortKey } from './query'

export interface IssueColumn {
  id: SortKey
  label: string
  /** Always shown, cannot be hidden in the column picker */
  locked?: boolean
  className?: string
  cell: (r: IssueRow, ctx: { withProject: boolean }) => ReactNode
}

const orUnassigned = (v: string) => v || <span className="text-muted-foreground">Unassigned</span>

/** Columns in the same order as the Excel issue tracker. */
export const ISSUE_COLUMNS: IssueColumn[] = [
  {
    id: 'number',
    label: 'Number',
    locked: true,
    className: 'w-px text-xs whitespace-nowrap text-muted-foreground tabular-nums',
    cell: (r, { withProject }) => displayNumber(r, withProject),
  },
  { id: 'area', label: 'Activity area', className: 'whitespace-nowrap', cell: (r) => r.activityArea },
  { id: 'title', label: 'Title', locked: true, className: 'min-w-56 font-medium', cell: (r) => r.title },
  { id: 'system', label: 'System', className: 'whitespace-nowrap', cell: (r) => r.system },
  { id: 'owner', label: 'Owner PM', className: 'whitespace-nowrap', cell: (r) => r.ownerPmName },
  { id: 'reason', label: 'Reason', className: 'whitespace-nowrap', cell: (r) => r.reason },
  { id: 'start', label: 'Start', className: 'whitespace-nowrap tabular-nums', cell: (r) => formatDate(r.startDate, 'MMM d') },
  { id: 'due', label: 'Due', className: 'whitespace-nowrap tabular-nums', cell: (r) => formatDate(r.dueDate, 'MMM d') },
  { id: 'status', label: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
  { id: 'closed', label: 'Closed', className: 'whitespace-nowrap tabular-nums', cell: (r) => formatDate(r.closedDate, 'MMM d') },
  { id: 'priority', label: 'Priority', cell: (r) => <PriorityBadge priority={r.priority} /> },
  { id: 'pastDue', label: 'Past due', cell: (r) => (r.pastDueDays ? <PastDueBadge days={r.pastDueDays} /> : null) },
  { id: 'nextStep', label: 'Next step', className: 'min-w-52 max-w-64 text-muted-foreground', cell: (r) => r.nextStep },
  { id: 'assignee', label: 'Assignee', className: 'whitespace-nowrap', cell: (r) => orUnassigned(r.assigneeName) },
]

export const DEFAULT_COLUMNS: SortKey[] = ['number', 'title', 'system', 'due', 'status', 'priority', 'pastDue', 'nextStep', 'assignee']
