import { useState } from 'react'
import { Link } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { PastDueBadge, PriorityBadge, StatusBadge } from '@/components/StatusBadge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { featureOn } from '@/app/features'
import type { MyBooking, MyIssue, MyIssueReason, MyWork } from '@/data/api'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { TodayLogsCard } from '@/features/site-logs/TodayLogsCard'
import { TimeAgo } from '@/features/issues/detail/parts'
import { useMyWork } from './hooks'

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
  if (isLoading || !work) return <PageHeader title="My work" />
  return <MyWorkView work={work} />
}

function MyWorkView({ work }: { work: MyWork }) {
  const schedule = featureOn('schedule')
  const { counts } = work
  const summary =
    counts.open === 0
      ? 'No open issues on your list.'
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

      {/* Two columns on wide screens. On phones the columns dissolve so the cards can be ordered: issues, schedule, projects, activity. */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:items-start">
        <div className="contents lg:block lg:space-y-4">
          <IssuesCard work={work} className="order-1" />
          <ActivityCard work={work} className="order-5" />
        </div>
        <div className="contents lg:block lg:space-y-4">
          {waiting && <WaitingCard waiting={waiting} className="order-0" />}
          {showSprint && <SprintCard work={work} className="order-2" />}
          {schedule && work.timeOff.length > 0 && <TimeOffCard work={work} className="order-3" />}
          <ProjectsCard work={work} className="order-4" />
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
          <h2 className="font-display text-base font-semibold">My open issues</h2>
          {featureOn('issues') && (
            <Link to="/issues" className="text-sm text-div-blue-deep hover:underline dark:text-div-blue">
              All issues
            </Link>
          )}
        </div>
        <div role="tablist" aria-label="Which issues" className="-mx-1 flex w-full gap-0.5 overflow-x-auto rounded-lg border p-0.5 sm:mx-0 sm:w-fit">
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
                to={`/projects/${i.projectId}/issues/${i.id}`}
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
          <Link to="/issues" className="text-div-blue-deep hover:underline dark:text-div-blue">
            {rows.length - ISSUE_LIMIT} more in All issues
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

function BookingRow({ b }: { b: MyBooking }) {
  return (
    <li className="py-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="min-w-0 truncate text-sm font-medium">{b.project ? b.project.name : b.title}</span>
        <span className="shrink-0 text-xs font-semibold tabular-nums">{b.allocation}%</span>
      </div>
      <div className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
        <span>{span(b.start, b.end)}</span>
        {b.project && b.title !== b.project.name && <span className="truncate">{b.title}</span>}
        {b.onSite && <span>On site</span>}
      </div>
    </li>
  )
}

function SprintCard({ work, className }: { work: MyWork; className?: string }) {
  return (
    <Card className={cn('gap-3', className)}>
      <CardHeader className="flex items-baseline justify-between gap-2">
        <CardTitle>{work.sprint ? `Sprint ${work.sprint.number}` : 'Next 2 weeks'}</CardTitle>
        {work.sprint && <span className="text-xs text-muted-foreground">{span(work.sprint.start, work.sprint.end)}</span>}
      </CardHeader>
      <CardContent>
        {work.sprintBookings.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing booked this sprint.</p>
        ) : (
          <ul className="divide-y">
            {work.sprintBookings.map((b) => (
              <BookingRow key={b.id} b={b} />
            ))}
          </ul>
        )}
        {work.nextBookings.length > 0 && (
          <>
            <div className="mt-3 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Coming up</div>
            <ul className="divide-y">
              {work.nextBookings.map((b) => (
                <BookingRow key={b.id} b={b} />
              ))}
            </ul>
          </>
        )}
        <Link to="/schedule" className="mt-2 inline-block text-sm text-div-blue-deep hover:underline dark:text-div-blue">
          Team schedule
        </Link>
      </CardContent>
    </Card>
  )
}

function TimeOffCard({ work, className }: { work: MyWork; className?: string }) {
  const shown = work.timeOff.slice(0, 5)
  return (
    <Card className={cn('gap-3', className)}>
      <CardHeader>
        <CardTitle>Time off coming up</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="divide-y">
          {shown.map((t) => (
            <li key={t.id} className="flex items-baseline justify-between gap-2 py-2 text-sm">
              <span className="min-w-0 truncate">{t.label || t.type}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{span(t.start, t.end)}</span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}

function ProjectsCard({ work, className }: { work: MyWork; className?: string }) {
  return (
    <Card className={cn('gap-3', className)}>
      <CardHeader className="flex items-baseline justify-between gap-2">
        <CardTitle>My projects</CardTitle>
        <span className="text-xs text-muted-foreground tabular-nums">{work.projects.length}</span>
      </CardHeader>
      <CardContent>
        {work.projects.length === 0 ? (
          <p className="text-sm text-muted-foreground">You are not on a project team yet. An admin adds you to one.</p>
        ) : (
          <ul className="divide-y">
            {work.projects.slice(0, 8).map((p) => (
              <li key={p.id}>
                <Link to={`/projects/${p.id}`} className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-muted">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{p.name}</span>
                    <span className="block truncate font-mono text-xs text-muted-foreground">
                      {p.code} · {p.roleLabel}
                    </span>
                  </span>
                  <span className="shrink-0 text-right text-xs tabular-nums">
                    <span className="block text-muted-foreground">{p.openIssues} open</span>
                    {p.pastDueIssues > 0 && <span className="block font-semibold text-div-red">{p.pastDueIssues} past due</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {work.projects.length > 8 && (
          <Link to="/projects" className="mt-2 inline-block text-sm text-div-blue-deep hover:underline dark:text-div-blue">
            All {work.projects.length} projects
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
          <p className="text-sm text-muted-foreground">No changes by others on your issues or projects in the last 2 weeks.</p>
        ) : (
          <ul className="divide-y">
            {work.activity.map((a) => (
              <li key={a.id}>
                <Link to={`/projects/${a.projectId}/issues/${a.issueId}`} className="-mx-2 block rounded-lg px-2 py-2 hover:bg-muted">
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
