import type { ReactNode } from 'react'
import { NavLink } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { featureOn } from '@/app/features'
import { canApproveRequests, getCurrentUser, isAdmin } from '@/data/api'
import { cn } from '@/lib/utils'
import { usePendingCount } from './capacity/hooks'

const TABS = [
  { to: '/schedule', label: 'Schedule', end: true },
  { to: '/schedule/teams', label: 'Project teams', end: false },
  { to: '/schedule/capacity', label: 'Capacity', end: false },
  { to: '/schedule/requests', label: 'Requests', end: false },
  { to: '/schedule/utilization', label: 'Utilization', end: false },
  { to: '/schedule/setup', label: 'Setup', end: false },
] as const

/** Utilization comes with timesheets; setup is for admins, and on the beta it lives in Admin */
function shown(to: string) {
  if (to === '/schedule/utilization') return featureOn('timesheets')
  if (to === '/schedule/setup') return isAdmin() && featureOn('adminSettings')
  return true
}

/** Board, capacity and requests share /schedule. Directors see how many requests wait on them. */
export function ScheduleTabs() {
  const { data: pending = 0 } = usePendingCount()
  const approver = canApproveRequests(getCurrentUser())
  return (
    <nav aria-label="Schedule views" className="flex w-fit max-w-full overflow-x-auto rounded-lg border bg-card p-0.5">
      {TABS.filter((t) => shown(t.to)).map((t) => (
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
          {t.to === '/schedule/requests' && pending > 0 && (
            <span
              className={cn(
                'inline-flex min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] leading-5 font-bold tabular-nums',
                approver ? 'bg-div-orange text-white' : 'bg-foreground/10 text-foreground',
              )}
              aria-label={`${pending} pending`}
            >
              {pending}
            </span>
          )}
        </NavLink>
      ))}
    </nav>
  )
}

/**
 * The one header every Team schedule tab shares: the same title, the tab's own
 * actions on the right, then the tabs. Keeps the four tabs looking like one page.
 */
export function ScheduleHeader({ actions }: { actions?: ReactNode }) {
  return (
    <>
      {/* Same height with or without actions, so the tabs never jump between pages */}
      <PageHeader title="Team schedule" actions={actions} className="min-h-14" />
      <ScheduleTabs />
    </>
  )
}
