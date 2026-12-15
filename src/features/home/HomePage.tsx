import { useState } from 'react'
import { Link } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { PageOutline } from '@/components/PageOutline'
import { PastDueBadge, PriorityBadge, StatusBadge } from '@/components/StatusBadge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { featureOn } from '@/app/features'
import { calendarWeeks, type MyCalendarItem, type MyIssue, type MyIssueReason, type MyWork } from '@/data/api'
import { formatDate, todayISO } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { TodayLogsCard } from '@/features/site-logs/TodayLogsCard'
import { TimeAgo } from '@/features/issues/detail/parts'
import { projectPagesOn } from '@/features/schedule/parts'
import { useMyWork } from './hooks'
import { projectRefOf } from '@/lib/projectRef'

type Segment = MyIssueReason | 'pastDue'

const SEGMENTS: { key: Segment; label: string }[] = [
  { key: 'assigned', label: 'Assigned' },
  { key: 'pastDue', label: 'Past due' },
  { key: 'owner', label: 'I own' },
  { key: 'created', label: 'I logged' },
  { key: 'mentioned', label: 'Mentioned' },
  { key: 'watching', label: 'Watching' },
]

const ISSUE_LIMIT = 10

const span = (start: string, end: string) => (start === end ? formatDate(start, 'MMM d') : `${formatDate(start, 'MMM d')} to ${formatDate(end, 'MMM d')}`)

const matches = (i: MyIssue, s: Segment) => (s === 'pastDue' ? (i.pastDueDays ?? 0) > 0 : i.reasons.includes(s))

/**
 * My work: the signed in person's home. The logo lands here. Every card is built from what this
 * person can already see, and a card only shows when its feature is on and it has something to say.
 */
export function HomePage() {
  const { data: work, isLoading } = useMyWork()
  if (isLoading || !work)
    return (
      <div>
        <PageHeader title="My work" />
        <PageOutline header={false} />
      </div>
    )
  return <MyWorkView work={work} />
}

function MyWorkView({ work }: { work: MyWork }) {
  const schedule = featureOn('schedule')
  const { counts } = work
  const summary =
    counts.open === 0
      ? 'No open tasks on your list.'
      : `${counts.assigned} assigned to you, ${counts.pastDue} past due, ${counts.dueSoon} due in the next 7 days.`

  const showSprint = schedule && (work.onSchedule || work.sprintBookings.length > 0)
  const waiting = schedule && work.waiting && work.waiting.bookingRequests + work.waiting.moveRequests > 0 ? work.waiting : null

  return (
    <div>
      <PageHeader title="My work" eyebrow={work.user.name} description={summary} />

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Assigned to me" value={counts.assigned} />
        <Stat label="Past due" value={counts.pastDue} tone={counts.pastDue ? 'red' : undefined} />
        <Stat label="Due in 7 days" value={counts.dueSoon} tone={counts.dueSoon ? 'orange' : undefined} />
        {showSprint ? (
          <Stat label={work.sprint ? `Booked, sprint ${work.sprint.number}` : 'Booked, next 2 weeks'} value={`${work.sprintLoad}%`} tone={work.sprintLoad > 100 ? 'red' : undefined} />
        ) : (
          <Stat label="My projects" value={work.projects.length} />
        )}
      </div>

      {featureOn('siteLogs') && (
        <div className="mb-4">
          <TodayLogsCard />
        </div>
      )}

      {/* Two columns on wide screens. On phones the columns dissolve so the cards can be ordered: issues, projects, calendar, activity. */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:items-start">
        <div className="contents lg:block lg:space-y-4">
          <IssuesCard work={work} className="order-1" />
          {schedule && <CalendarCard work={work} className="order-3" />}
          <ActivityCard work={work} className="order-5" />
        </div>
        <div className="contents lg:block lg:space-y-4">
          {waiting && <WaitingCard waiting={waiting} className="order-0" />}
          <ProjectsCard work={work} className="order-2" />
        </div>
      </div>
    </div>
  )
}

function Stat({ label, value, tone }: { label: string; value: number | string; tone?: 'red' | 'orange' }) {
  return (
    <div className="rounded-xl border bg-card px-4 py-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div
        className={cn(
          'font-display text-2xl font-bold tabular-nums text-div-navy dark:text-white',
          tone === 'red' && 'text-div-red dark:text-div-red',
          tone === 'orange' && 'text-div-orange dark:text-div-orange',
        )}
      >
        {value}
      </div>
    </div>
  )
}

function IssuesCard({ work, className }: { work: MyWork; className?: string }) {
  const segments = SEGMENTS.filter((s) => s.key === 'assigned' || work.issues.some((i) => matches(i, s.key)))
  const first = segments.find((s) => work.issues.some((i) => matches(i, s.key)))?.key ?? 'assigned'
  const [picked, setPicked] = useState<Segment | null>(null)
  const segment = picked && segments.some((s) => s.key === picked) ? picked : first
  const rows = work.issues.filter((i) => matches(i, segment))

  return (
    <Card className={cn('gap-0 py-0', className)}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <div className="flex items-baseline gap-3">
          <h2 className="font-display text-base font-semibold">My open tasks</h2>
          {featureOn('issues') && (
            <Link to="/tasks" className="text-sm text-div-blue-deep hover:underline dark:text-div-blue">
              All tasks
            </Link>
          )}
        </div>
        <div role="tablist" aria-label="Which tasks" className="-mx-1 flex w-full gap-0.5 overflow-x-auto rounded-lg border p-0.5 sm:mx-0 sm:w-fit">
          {segments.map((s) => {
            const n = work.issues.filter((i) => matches(i, s.key)).length
            return (
              <button
                key={s.key}
                role="tab"
                aria-selected={segment === s.key}
                onClick={() => setPicked(s.key)}
                className={cn(
                  'shrink-0 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap text-muted-foreground',
                  segment === s.key && 'bg-div-blue/10 text-div-blue-deep dark:text-div-blue',
                )}
              >
                {s.label} <span className="tabular-nums">{n}</span>
              </button>
            )
          })}
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-muted-foreground">
          {work.issues.length === 0 ? 'Nothing open on your list.' : 'Nothing here.'}
        </p>
      ) : (
        <ul className="divide-y">
          {rows.slice(0, ISSUE_LIMIT).map((i) => (
            <li key={i.id}>
              <Link
                to={`/projects/${projectRefOf(i.projectId)}/tasks/${i.id}`}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 hover:bg-muted/50"
              >
                <span className="min-w-0 basis-full sm:flex-1 sm:basis-auto">
                  <span className="block truncate text-sm font-medium">{i.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    <span className="font-mono">{i.ref}</span> · {i.projectName || i.projectCode}
                  </span>
                </span>
                <span className="flex flex-wrap items-center gap-1.5">
                  {i.pastDueDays !== null && i.pastDueDays > 0 ? (
                    <PastDueBadge days={i.pastDueDays} />
                  ) : (
                    i.dueDate && <span className="text-xs text-muted-foreground">Due {formatDate(i.dueDate, 'MMM d')}</span>
                  )}
                  <PriorityBadge priority={i.priority} />
                  <StatusBadge status={i.status} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {rows.length > ISSUE_LIMIT && featureOn('issues') && (
        <div className="border-t px-4 py-2.5 text-sm">
          <Link to="/tasks" className="text-div-blue-deep hover:underline dark:text-div-blue">
            {rows.length - ISSUE_LIMIT} more in All tasks
          </Link>
        </div>
      )}
    </Card>
  )
}

function WaitingCard({ waiting, className }: { waiting: NonNullable<MyWork['waiting']>; className?: string }) {
  return (
    <Card className={cn('gap-3', className)}>
      <CardHeader>
        <CardTitle>Waiting on you</CardTitle>
      </CardHeader>
      <CardContent className="space-y-1.5 text-sm">
        {waiting.bookingRequests > 0 && (
          <Link to="/schedule/requests" className="flex items-center justify-between rounded-lg px-2 py-1.5 hover:bg-muted">
            <span>Booking requests</span>
            <span className="rounded-md bg-div-orange/15 px-1.5 text-xs font-semibold text-div-orange tabular-nums">{waiting.bookingRequests}</span>
          </Link>
        )}
        {waiting.moveRequests > 0 && (
          <Link to="/schedule/requests?tab=moves" className="flex items-center justify-between rounded-lg px-2 py-1.5 hover:bg-muted">
            <span>Requests to move a booking</span>
            <span className="rounded-md bg-div-orange/15 px-1.5 text-xs font-semibold text-div-orange tabular-nums">{waiting.moveRequests}</span>
          </Link>
        )}
      </CardContent>
    </Card>
  )
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const LANES = 3

const BAR_TONE: Record<MyCalendarItem['kind'], string> = {
  booking: 'bg-div-blue/15 text-div-blue-deep hover:bg-div-blue/25 dark:text-div-blue',
  timeOff: 'bg-muted-foreground/15 text-foreground hover:bg-muted-foreground/25',
  holiday: 'bg-muted-foreground/15 text-foreground hover:bg-muted-foreground/25',
}

/** This week and the next two as a month view: week rows, each booking or day off a bar across its days. Everything opens the team schedule. */
function CalendarCard({ work, className }: { work: MyWork; className?: string }) {
  const { calendar, user } = work
  const today = todayISO()
  const weeks = calendarWeeks(calendar, LANES)
  const dayHref = (sprintStart: string) => `/schedule?sprint=${sprintStart}&person=${encodeURIComponent(user.id)}`
  const sprintOf = (date: string) => (calendar.days.find((d) => d.date >= date) ?? calendar.days[calendar.days.length - 1]).sprintStart
  const itemHref = (i: MyCalendarItem) =>
    i.kind === 'booking' ? `/schedule?assignment=${encodeURIComponent(i.id)}` : dayHref(sprintOf(i.start < calendar.start ? calendar.start : i.start))
  const describe = (i: MyCalendarItem) =>
    [i.label, i.detail, span(i.start, i.end), i.kind === 'booking' ? `${i.allocation}%` : i.kind === 'holiday' ? 'Holiday' : 'Off', i.onSite && 'On site']
      .filter(Boolean)
      .join(', ')

  return (
    <Card className={cn('gap-3', className)}>
      <CardHeader className="flex items-baseline justify-between gap-2">
        <div className="flex items-baseline gap-2">
          <CardTitle>Next 3 weeks</CardTitle>
          <span className="text-xs text-muted-foreground">{span(calendar.start, calendar.end)}</span>
        </div>
        <Link to="/schedule" className="text-sm text-div-blue-deep hover:underline dark:text-div-blue">
          Team schedule
        </Link>
      </CardHeader>
      <CardContent>
        <div className="overflow-hidden rounded-lg border" aria-label="My calendar, next 3 weeks">
          <div className="grid grid-cols-7 border-b bg-muted/40">
            {WEEKDAYS.map((d) => (
              <div key={d} className="px-1.5 py-1 text-[11px] font-medium text-muted-foreground">
                {d}
              </div>
            ))}
          </div>
          {weeks.map((week, w) => (
            <div key={week.days[0].date} className={cn('grid grid-cols-7 grid-rows-[1.5rem_repeat(3,1.25rem)_1.25rem] gap-y-0.5 pb-1', w > 0 && 'border-t')}>
              {week.days.map((d, c) => (
                <Link
                  key={d.date}
                  to={dayHref(d.sprintStart)}
                  aria-label={formatDate(d.date, 'EEEE MMM d')}
                  style={{ gridColumn: c + 1, gridRow: '1 / -1' }}
                  className={cn('-mb-1 hover:bg-muted/60', c > 0 && 'border-l', c > 4 && 'bg-muted/30')}
                />
              ))}
              {week.days.map((d, c) => {
                const isToday = d.date === today
                return (
                  <span
                    key={d.date}
                    style={{ gridColumn: c + 1, gridRow: 1 }}
                    className={cn('pointer-events-none flex items-center px-1 text-xs tabular-nums', d.date < today ? 'text-muted-foreground/60' : 'text-muted-foreground')}
                  >
                    <span
                      className={cn(
                        'inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 whitespace-nowrap',
                        isToday && 'bg-div-blue-deep font-semibold text-white dark:bg-div-blue dark:text-div-midnight',
                      )}
                    >
                      {d.date.endsWith('-01') ? formatDate(d.date, 'MMM d') : formatDate(d.date, 'd')}
                    </span>
                  </span>
                )
              })}
              {week.bars.map((b) => (
                <Link
                  key={`${b.item.id}-${w}`}
                  to={itemHref(b.item)}
                  title={describe(b.item)}
                  aria-label={describe(b.item)}
                  style={{ gridColumn: `${b.col + 1} / span ${b.span}`, gridRow: b.lane + 2 }}
                  className={cn(
                    'relative z-10 overflow-hidden rounded-md bg-card',
                    b.startsHere ? 'ml-0.5' : 'rounded-l-none',
                    b.endsHere ? 'mr-0.5' : 'rounded-r-none',
                  )}
                >
                  <span className={cn('block truncate px-1.5 text-[11px] leading-5 font-medium', BAR_TONE[b.item.kind])}>{b.item.label}</span>
                </Link>
              ))}
              {week.more.map((n, c) =>
                n > 0 ? (
                  <Link
                    key={`more-${c}`}
                    to={dayHref(week.days[c].sprintStart)}
                    style={{ gridColumn: c + 1, gridRow: LANES + 2 }}
                    className="relative z-10 truncate px-1.5 text-[11px] leading-5 text-muted-foreground hover:text-foreground"
                  >
                    +{n} more
                  </Link>
                ) : null,
              )}
            </div>
          ))}
        </div>
        {calendar.items.length === 0 && <p className="mt-2 text-sm text-muted-foreground">Nothing booked and no time off in the next 3 weeks.</p>}
      </CardContent>
    </Card>
  )
}

const PROJECT_LIMIT = 8

function ProjectsCard({ work, className }: { work: MyWork; className?: string }) {
  const shown = work.projects.slice(0, PROJECT_LIMIT)
  return (
    <Card className={cn('gap-3', className)}>
      <CardHeader className="flex items-baseline justify-between gap-2">
        <CardTitle>My projects</CardTitle>
        <span className="text-xs text-muted-foreground tabular-nums">{work.projects.length}</span>
      </CardHeader>
      <CardContent>
        {work.projects.length === 0 ? (
          <p className="text-sm text-muted-foreground">You are not on a project team or booked on a project yet.</p>
        ) : (
          <ul className="divide-y">
            {shown.map((p) => {
              const body = (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{p.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      <span className="font-mono">{p.code}</span>
                      {p.client && <> · {p.client}</>}
                    </span>
                  </span>
                  <span className="shrink-0 text-right text-xs tabular-nums">
                    <span className="block text-muted-foreground">{p.roleLabel}</span>
                    {p.pastDueIssues > 0 ? (
                      <span className="block font-semibold text-div-red">{p.pastDueIssues} past due</span>
                    ) : p.canOpen ? (
                      <span className="block text-muted-foreground">{p.openIssues} open</span>
                    ) : (
                      p.booking && <span className="block text-muted-foreground">{span(p.booking.start, p.booking.end)}</span>
                    )}
                  </span>
                </>
              )
              return (
                <li key={p.id}>
                  {p.canOpen && projectPagesOn() ? (
                    <Link to={`/projects/${projectRefOf(p.id)}`} className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-muted">
                      {body}
                    </Link>
                  ) : (
                    <div className="flex items-center gap-3 py-2" title="You are booked on this project but not on its team, so its page is not open to you.">
                      {body}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
        {work.projects.length > PROJECT_LIMIT && projectPagesOn() && (
          <Link to="/projects" className="mt-2 inline-block text-sm text-div-blue-deep hover:underline dark:text-div-blue">
            All projects
          </Link>
        )}
      </CardContent>
    </Card>
  )
}

function ActivityCard({ work, className }: { work: MyWork; className?: string }) {
  return (
    <Card className={cn('gap-3', className)}>
      <CardHeader>
        <CardTitle>Recent activity</CardTitle>
      </CardHeader>
      <CardContent>
        {work.activity.length === 0 ? (
          <p className="text-sm text-muted-foreground">No changes by others on your tasks or projects in the last 2 weeks.</p>
        ) : (
          <ul className="divide-y">
            {work.activity.map((a) => (
              <li key={a.id}>
                <Link to={`/projects/${projectRefOf(a.projectId)}/tasks/${a.issueId}`} className="-mx-2 block rounded-lg px-2 py-2 hover:bg-muted">
                  <div className="text-sm">
                    <span className="font-semibold">{a.actorName}</span> {a.summary}
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{a.issueTitle}</span>
                    <TimeAgo at={a.at} />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
