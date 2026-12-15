import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { NavLink } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { featureOn } from '@/app/features'
import { canApproveRequests, getCurrentUser, isAdmin } from '@/data/api'
import { cn } from '@/lib/utils'
import { usePendingCount } from './capacity/hooks'
import { UndoButtons } from './UndoButtons'
import { ScheduleViewers, useLiveSchedule } from './Viewers'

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

/** CSS variable with the pinned header's height, so sticky parts below it (the timeline days) sit under it */
export const SCHEDULE_TOP_VAR = '--schedule-top'

/**
 * The one header every Team schedule tab shares: the same title, the tab's own
 * actions on the right, then the tabs, then the tab's toolbar (children). It stays
 * pinned under the top bar while the page scrolls, and publishes its height in
 * --schedule-top so the timeline's day header can stick right below it.
 */
export function ScheduleHeader({ actions, children }: { actions?: ReactNode; children?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  // Live on the beta: see who else is here, and others' changes arrive within a second
  useLiveSchedule()
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const root = document.documentElement
    const set = () => root.style.setProperty(SCHEDULE_TOP_VAR, `${Math.round(el.getBoundingClientRect().height)}px`)
    set()
    if (typeof ResizeObserver === 'undefined') return () => root.style.removeProperty(SCHEDULE_TOP_VAR)
    const ro = new ResizeObserver(set)
    ro.observe(el)
    return () => {
      ro.disconnect()
      root.style.removeProperty(SCHEDULE_TOP_VAR)
    }
  }, [])
  return (
    <div
      ref={ref}
      data-testid="schedule-top"
      // Full bleed over the page padding so rows scrolling underneath never peek out at the sides
      className="sticky top-14 z-30 -mx-4 -mt-6 space-y-2.5 bg-background px-4 pt-3 pb-3 sm:space-y-3 md:-mx-8 md:-mt-8 md:px-8 md:pt-6 print:static"
    >
      {/* Same height with or without actions, so the tabs never jump between pages */}
      <PageHeader
        title="Team schedule"
        actions={
          <>
            <ScheduleViewers className="mr-1" />
            <UndoButtons />
            {actions}
          </>
        } className="min-h-9 flex-nowrap items-center pb-0 sm:min-h-14 sm:flex-wrap sm:items-end sm:pb-1" />
      <ScheduleTabs />
      {children}
    </div>
  )
}
