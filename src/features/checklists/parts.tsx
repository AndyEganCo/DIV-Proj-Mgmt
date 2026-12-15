import { AudioLines, ClipboardList, Laptop, Lightbulb, ListTodo, MonitorPlay, Network, Tablet, type LucideIcon } from 'lucide-react'
import type { ChecklistProgress, ChecklistStatus } from '@/data/api'
import { initials, UserAvatar } from '@/components/UserAvatar'
import type { ChecklistAssignee, ChecklistCategory, User } from '@/data/types'
import { cn } from '@/lib/utils'

export const CATEGORY_ICON: Record<ChecklistCategory, LucideIcon> = {
  'Pre-commissioning': ClipboardList,
  Network: Network,
  Video: MonitorPlay,
  Audio: AudioLines,
  Lighting: Lightbulb,
  Control: Tablet,
  'Computer setup': Laptop,
  'Installer punch list': ListTodo,
}

const STATUS_CLASS: Record<ChecklistStatus, string> = {
  'Not started': 'bg-muted text-muted-foreground',
  'In progress': 'bg-div-blue/15 text-div-blue-deep dark:text-div-blue',
  'Needs issues': 'bg-div-red/15 text-div-red',
  'Ready for sign off': 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange',
  Signing: 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange',
  'Signed off': 'bg-div-capri/15 text-[#00776f] dark:text-div-capri',
}

export function ChecklistStatusBadge({ status, className }: { status: ChecklistStatus; className?: string }) {
  return <span className={cn('inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap', STATUS_CLASS[status], className)}>{status}</span>
}

/** Stacked bar: done and N/A in capri, problems in red, open tasks left empty. */
export function ProgressBar({ progress, className }: { progress: ChecklistProgress; className?: string }) {
  const { total, passed, na, failed } = progress
  const pct = (n: number) => (total ? `${(n / total) * 100}%` : '0%')
  return (
    <div
      className={cn('flex h-2 overflow-hidden rounded-full bg-muted', className)}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={progress.percent}
      aria-label={`${progress.percent} percent complete, ${failed} with a problem, ${progress.open} open`}
    >
      <div className="h-full bg-div-capri" style={{ width: pct(passed) }} />
      <div className="h-full bg-div-capri/45" style={{ width: pct(na) }} />
      <div className="h-full bg-div-red" style={{ width: pct(failed) }} />
    </div>
  )
}

export function progressNote(p: ChecklistProgress) {
  const parts = [`${p.checked} of ${p.total} tasks checked`]
  if (p.failed) parts.push(`${p.failed} ${p.failed === 1 ? 'problem' : 'problems'}`)
  return parts.join(', ')
}

/** Wes Harlan becomes Wes H. Short enough to sit on a phone row. */
export function shortName(name: string) {
  const parts = name.trim().split(/\s+/)
  if (parts.length < 2 || name.includes('(')) return name
  return `${parts[0]} ${parts[parts.length - 1][0]}.`
}

/** Who a task is assigned to, on the row itself, so a list shows who does what. */
export function AssigneeChip({ assignee, user }: { assignee: ChecklistAssignee | null | undefined; user?: User | null }) {
  if (!assignee) return null
  return (
    <span className="inline-flex max-w-28 min-w-0 items-center gap-1.5 text-xs text-foreground sm:max-w-36" title={`Assigned to ${assignee.name}`} data-testid="assignee">
      {user ? (
        <UserAvatar user={user} className="size-6 text-[10px]" />
      ) : (
        <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-div-lavender text-[10px] font-semibold text-div-navy">{initials(assignee.name)}</span>
      )}
      <span className="truncate">{shortName(assignee.name)}</span>
    </span>
  )
}
