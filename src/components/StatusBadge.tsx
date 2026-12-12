import { cn } from '@/lib/utils'
import type { IssuePriority, IssueStatus } from '@/data/types'

/** Status colors come from the Div accent palette and are used for status only. */
const STATUS: Record<IssueStatus, string> = {
  'Not Started': 'bg-muted text-muted-foreground',
  'In Progress': 'bg-div-blue/15 text-div-blue-deep dark:text-div-blue',
  'Waiting on Info': 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange',
  'On Hold': 'bg-div-plum/15 text-div-plum',
  Complete: 'bg-div-capri/15 text-[#00776f] dark:text-div-capri',
  Cancelled: 'bg-muted text-muted-foreground line-through',
}

const PRIORITY: Record<IssuePriority, string> = {
  Critical: 'bg-div-red text-white',
  High: 'bg-div-orange/20 text-[#a35a00] dark:text-div-orange',
  Medium: 'bg-div-blue/15 text-div-blue-deep dark:text-div-blue',
  Low: 'bg-muted text-muted-foreground',
}

const pill = 'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap'

export function StatusBadge({ status, className }: { status: IssueStatus; className?: string }) {
  return <span className={cn(pill, STATUS[status], className)}>{status}</span>
}

export function PriorityBadge({ priority, className }: { priority: IssuePriority; className?: string }) {
  return <span className={cn(pill, PRIORITY[priority], className)}>{priority}</span>
}

export function PastDueBadge({ days }: { days: number }) {
  if (days <= 0) return null
  return <span className={cn(pill, 'bg-div-red/15 text-div-red dark:bg-div-red dark:text-white')}>{days}d past due</span>
}
