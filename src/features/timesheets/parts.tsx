import { NavLink } from 'react-router'
import { canApproveTimesheets, getCurrentUser } from '@/data/api'
import type { TimesheetStatus } from '@/data/types'
import { cn } from '@/lib/utils'
import { usePendingTimesheets } from './hooks'

const STATUS_STYLE: Record<TimesheetStatus | 'Not started', string> = {
  Draft: 'bg-div-blue/15 text-div-blue-deep dark:text-div-blue',
  Submitted: 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange',
  Approved: 'bg-div-capri/15 text-[#00776f] dark:text-div-capri',
  Returned: 'bg-div-red/15 text-div-red dark:bg-div-red dark:text-white',
  'Not started': 'bg-muted text-muted-foreground',
}

const STATUS_LABEL: Record<TimesheetStatus | 'Not started', string> = {
  Draft: 'Draft',
  Submitted: 'Waiting for approval',
  Approved: 'Approved',
  Returned: 'Returned',
  'Not started': 'Not started',
}

export function TimesheetStatusBadge({ status, className }: { status: TimesheetStatus | 'Not started'; className?: string }) {
  return (
    <span className={cn('inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap', STATUS_STYLE[status], className)}>
      {STATUS_LABEL[status]}
    </span>
  )
}

/** Hours with at most two decimals, no trailing zeros: 7.5, 40, 2.25 */
export function hrs(n: number) {
  return String(Math.round(n * 100) / 100)
}

const TABS = [
  { to: '/timesheets', label: 'My week', end: true },
  { to: '/timesheets/approvals', label: 'Approvals', end: false },
] as const

export function TimesheetTabs() {
  const approver = canApproveTimesheets(getCurrentUser())
  const { data: pending = 0 } = usePendingTimesheets()
  return (
    <nav aria-label="Timesheet views" className="flex w-fit max-w-full overflow-x-auto rounded-lg border bg-card p-0.5">
      {TABS.filter((t) => approver || t.to === '/timesheets').map((t) => (
        <NavLink
          key={t.to}
          to={t.to}
          end={t.end}
          className={({ isActive }) =>
            cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground',
              isActive && 'bg-div-navy text-white hover:text-white dark:bg-accent',
            )
          }
        >
          {t.label}
          {t.to === '/timesheets/approvals' && pending > 0 && (
            <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-div-orange px-1.5 text-[11px] leading-5 font-bold text-white tabular-nums" aria-label={`${pending} waiting`}>
              {pending}
            </span>
          )}
        </NavLink>
      ))}
    </nav>
  )
}
