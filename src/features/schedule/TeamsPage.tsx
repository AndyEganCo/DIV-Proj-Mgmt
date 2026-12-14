import { useMutation } from '@tanstack/react-query'
import { addDays, differenceInCalendarWeeks, parseISO, startOfWeek } from 'date-fns'
import { AlertTriangle, CalendarClock, ChevronDown, GanttChart, Search, Table2 } from 'lucide-react'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { PageHeader } from '@/components/PageHeader'
import { UserAvatar } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Skeleton } from '@/components/ui/skeleton'
import { projectShortName, updateMemberDates, type RoleBooking, type RoleTimeline } from '@/data/api'
import type { ISODate, ProjectRole, Sprint } from '@/data/types'
import { formatDate, isoDate, todayISO } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { useRoleTimeline, useScheduleBoard } from './hooks'
import { dayOffset, nearestScale, ZOOM_SCALES } from './layout'
import { featureOn } from '@/app/features'
import { EditCell, Segmented } from './parts'
import { ScheduleTabs } from './ScheduleTabs'
import { Timeline, type TimelineGroup } from './Timeline'
import { useStoredState } from './useStoredState'

/**
 * Teams by role: which projects each PM, DE, programmer, onsite lead and
 * installer is on, with their expected first and last day, on the same
 * timeline as the team schedule.
 */

const FIELD_ROLES: ProjectRole[] = ['lead', 'installer']

type Phase = 'Done' | 'Active' | 'Upcoming'
const phaseOf = (b: Pick<RoleBooking, 'start' | 'end'>, today: ISODate): Phase => (b.end < today ? 'Done' : b.start <= today ? 'Active' : 'Upcoming')
const PHASE_STYLE: Record<Phase, string> = {
  Done: 'bg-muted text-muted-foreground',
  Active: 'bg-div-blue/15 text-div-blue-deep dark:text-div-blue',
  Upcoming: 'bg-background border text-foreground',
}

/** Field people can only be on one job site at a time: flag overlapping field roles. */
export function fieldOverlaps(bookings: RoleBooking[], today: ISODate) {
  const flags = new Map<string, string>()
  const field = bookings.filter((b) => FIELD_ROLES.includes(b.role) && b.end >= today)
  for (const a of field)
    for (const b of field) {
      if (a.id === b.id || a.userId !== b.userId || a.projectId === b.projectId) continue
      if (a.start <= b.end && b.start <= a.end) {
        const from = a.start > b.start ? a.start : b.start
        const to = a.end < b.end ? a.end : b.end
        flags.set(a.id, `Also on site for another job ${formatDate(from, 'MMM d')} to ${formatDate(to, 'MMM d')}`)
      }
    }
  return flags
}

function weeksBetween(start: ISODate, end: ISODate) {
  return Math.max(1, differenceInCalendarWeeks(parseISO(end), parseISO(start)) + 1)
}

export function TeamsPage() {
  const { data, isLoading } = useRoleTimeline()
  const { data: board } = useScheduleBoard()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const today = todayISO()
  const view = params.get('view') === 'grid' ? 'grid' : 'timeline'
  const setView = (v: 'timeline' | 'grid') =>
    setParams(
      (p) => {
        const q = new URLSearchParams(p)
        if (v === 'grid') q.set('view', 'grid')
        else q.delete('view')
        return q
      },
      { replace: true },
    )
  const [role, setRole] = useState<ProjectRole | ''>('')
  const [projectId, setProjectId] = useState('')
  const [search, setSearch] = useState('')
  const [hideDone, setHideDone] = useStoredState('teams.hideDone', true)
  const [dayPx, setDayPx] = useStoredState('teams.dayPx', 4)
  const [collapsedList, setCollapsedList] = useStoredState<string[]>('teams.collapsed', [])
  const collapsed = useMemo(() => new Set(collapsedList), [collapsedList])
  const toggleGroup = useCallback(
    (id: string) => setCollapsedList((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id])),
    [setCollapsedList],
  )
  const scrollerRef = useRef<HTMLDivElement>(null)
  const { mutate: saveDates } = useMutation({
    mutationFn: (v: { b: RoleBooking; start: ISODate; end: ISODate }) => updateMemberDates(v.b.projectId, v.b.userId, v.b.role, { start: v.start, end: v.end }),
    onSuccess: () => toast.success('Dates saved'),
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Something went wrong'),
  })

  const range = useMemo(() => {
    if (!data?.bookings.length) return null
    const first = data.bookings.reduce((m, b) => (b.start < m ? b.start : m), today)
    const last = data.bookings.reduce((m, b) => (b.end > m ? b.end : m), today)
    const start = isoDate(startOfWeek(addDays(parseISO(first), -14), { weekStartsOn: 1 }))
    return { start, days: Math.ceil((dayOffset(start, last) + 30) / 7) * 7 }
  }, [data, today])

  const flags = useMemo(() => fieldOverlaps(data?.bookings ?? [], today), [data, today])
  const projects = useMemo(() => new Map((data?.projects ?? []).map((p) => [p.id, p])), [data])

  const filtered = useMemo<RoleTimeline['roles']>(() => {
    if (!data) return []
    const q = search.trim().toLowerCase()
    return data.roles
      .filter((r) => !role || r.role === role)
      .map((r) => ({
        ...r,
        people: r.people.filter((u) => {
          if (q && !u.name.toLowerCase().includes(q)) return false
          const mine = data.bookings.filter((b) => b.userId === u.id && b.role === r.role && (!projectId || b.projectId === projectId) && (!hideDone || b.end >= today))
          return mine.length > 0
        }),
      }))
      .filter((r) => r.people.length)
  }, [data, role, search, projectId, hideDone, today])

  const bookingsFor = useCallback(
    (userId: string, r: ProjectRole) =>
      (data?.bookings ?? []).filter((b) => b.userId === userId && b.role === r && (!projectId || b.projectId === projectId) && (!hideDone || b.end >= today)),
    [data, projectId, hideDone, today],
  )

  const groups = useMemo<TimelineGroup[]>(
    () =>
      filtered.map((r) => ({
        id: r.role,
        title: r.plural,
        rows: r.people.map((u) => {
          const mine = bookingsFor(u.id, r.role)
          const active = mine.filter((b) => phaseOf(b, today) === 'Active').length
          return {
            id: `${r.role}:${u.id}`,
            user: u,
            subtitle: u.title,
            meta: (
              <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-semibold tabular-nums" title="Projects active today">
                {active} active
              </span>
            ),
            items: mine.map((b) => {
              const p = projects.get(b.projectId)!
              return {
                id: b.id,
                start: b.start,
                end: b.end,
                label: `${p.code} ${projectShortName(p)}`,
                color: p.color,
                flag: flags.get(b.id) ?? null,
                faded: b.end < today,
                ariaLabel: `${u.name}, ${r.label.toLowerCase()} on ${p.code} ${p.name}, ${formatDate(b.start, 'MMM d')} to ${formatDate(b.end, 'MMM d, yyyy')}`,
              }
            }),
            off: (data?.timeOff ?? []).filter((t) => t.userId === u.id && t.type !== 'Holiday'),
          }
        }),
      })),
    [filtered, bookingsFor, projects, flags, today, data],
  )

  // The Teams view uses the same sprints as the schedule, generated on the same cadence
  const sprints: Sprint[] = board?.sprints ?? []

  const opened = useRef(false)
  useEffect(() => {
    const el = scrollerRef.current
    if (!range || !el || opened.current || view !== 'timeline') return
    opened.current = true
    el.scrollTo?.({ left: Math.max(0, (dayOffset(range.start, today) - 60) * dayPx) })
  }, [range, today, dayPx, view])

  const scale = nearestScale(dayPx)
  const totals = useMemo(() => {
    const active = (data?.bookings ?? []).filter((b) => phaseOf(b, today) === 'Active')
    const count = (r: ProjectRole) => new Set(active.filter((b) => b.role === r).map((b) => b.userId)).size
    return { pm: count('pm'), lead: count('lead'), installer: count('installer'), overlaps: new Set([...flags.keys()].map((k) => k.split(':')[1])).size }
  }, [data, today, flags])

  return (
    <div className="space-y-4">
      <PageHeader
        title="Project teams"
        description="Who is on which project, by role, with the dates they are expected on it. Drag the divider by the timeline header to zoom."
      />
      <ScheduleTabs />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { label: 'PMs on active jobs', value: totals.pm },
          { label: 'Onsite leads on a job', value: totals.lead },
          { label: 'Installers on a job', value: totals.installer },
          { label: 'Field people on two jobs', value: totals.overlaps, tone: totals.overlaps ? 'text-div-red' : undefined },
        ].map((s) => (
          <Card key={s.label} className="gap-0 rounded-xl py-0">
            <CardContent className="px-4 py-2.5 sm:py-3">
              <div className={cn('font-display text-xl font-bold tabular-nums sm:text-2xl', s.tone)}>{s.value}</div>
              <div className="text-xs text-muted-foreground">{s.label}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 [&>[data-slot=native-select-wrapper]]:w-[calc(50%-0.25rem)] sm:[&>[data-slot=native-select-wrapper]]:w-fit">
        <div className="relative w-full sm:w-52">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search people" aria-label="Search people" className="pl-9" />
        </div>
        <NativeSelect aria-label="Role" value={role} onChange={(e) => setRole(e.target.value as ProjectRole | '')}>
          <NativeSelectOption value="">All roles</NativeSelectOption>
          {data?.roles.map((r) => (
            <NativeSelectOption key={r.role} value={r.role}>
              {r.plural}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Project" value={projectId} onChange={(e) => setProjectId(e.target.value)} className="sm:max-w-56">
          <NativeSelectOption value="">All projects</NativeSelectOption>
          {data?.projects.map((p) => (
            <NativeSelectOption key={p.id} value={p.id}>
              {p.code} {p.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <Button variant={hideDone ? 'secondary' : 'outline'} aria-pressed={hideDone} onClick={() => setHideDone(!hideDone)}>
          Hide finished
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Segmented
          label="View"
          value={view}
          onChange={setView}
          options={[
            { value: 'timeline', label: (<><GanttChart className="size-3.5" /> Timeline</>) },
            { value: 'grid', label: (<><Table2 className="size-3.5" /> Grid</>) },
          ]}
        />
        {view === 'timeline' && (
          <Segmented label="Zoom" value={scale.key} onChange={(k) => setDayPx(ZOOM_SCALES.find((s) => s.key === k)!.dayPx)} options={ZOOM_SCALES.map((s) => ({ value: s.key, label: s.label }))} />
        )}
        {view === 'timeline' && range && (
          <Button
            variant="outline"
            className="ml-auto"
            onClick={() => scrollerRef.current?.scrollTo?.({ left: Math.max(0, (dayOffset(range.start, today) - 30) * dayPx), behavior: 'smooth' })}
          >
            <CalendarClock /> Today
          </Button>
        )}
      </div>

      {isLoading || !data || !range ? (
        <Skeleton className="h-[28rem] rounded-xl" />
      ) : groups.length === 0 ? (
        <Card className="rounded-xl border-dashed">
          <CardContent className="py-12 text-center text-sm text-muted-foreground">No one matches these filters.</CardContent>
        </Card>
      ) : view === 'timeline' ? (
        <Timeline
          start={range.start}
          days={range.days}
          dayPx={dayPx}
          onZoom={setDayPx}
          today={today}
          sprints={sprints}
          groups={groups}
          collapsed={collapsed}
          onToggleGroup={toggleGroup}
          onSelect={(id) => featureOn('projects') && navigate(`/projects/${id.split(':')[0]}`)}
          scrollerRef={scrollerRef}
          nameLabel="Person"
          ariaLabel="Project teams timeline"
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full min-w-[860px] border-collapse text-sm" aria-label="Project teams">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="px-3 py-2 font-semibold">Person</th>
                <th className="px-2 py-2 font-semibold">Project</th>
                <th className="w-32 px-2 py-2 font-semibold">Stage</th>
                <th className="w-36 px-2 py-2 font-semibold">Expected start</th>
                <th className="w-36 px-2 py-2 font-semibold">Expected end</th>
                <th className="w-20 px-2 py-2 font-semibold">Weeks</th>
                <th className="w-28 px-2 py-2 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => {
                const isCollapsed = collapsed.has(r.role)
                const rows = r.people.flatMap((u) => bookingsFor(u.id, r.role).map((b) => ({ u, b }))).sort((a, b) => a.u.name.localeCompare(b.u.name) || a.b.start.localeCompare(b.b.start))
                return (
                  <Fragment key={r.role}>
                    <tr className="border-b bg-muted/50">
                      <td colSpan={7} className="px-2 py-1.5">
                        <button type="button" onClick={() => toggleGroup(r.role)} aria-expanded={!isCollapsed} className="flex items-center gap-1.5 font-display font-bold text-div-navy dark:text-white">
                          <ChevronDown className={cn('size-4 text-muted-foreground transition-transform', isCollapsed && '-rotate-90')} />
                          {r.plural}
                          <span className="font-sans text-xs font-normal text-muted-foreground">
                            {r.people.length} people, {rows.length} assignments
                          </span>
                        </button>
                      </td>
                    </tr>
                    {!isCollapsed &&
                      rows.map(({ u, b }) => {
                        const p = projects.get(b.projectId)!
                        const phase = phaseOf(b, today)
                        const flag = flags.get(b.id)
                        return (
                          <tr key={b.id} className="border-b hover:bg-muted/30">
                            <td className="px-3 py-1.5">
                              <span className="flex items-center gap-2">
                                <UserAvatar user={u} className="size-6 text-[10px]" />
                                <span className="truncate">{u.name}</span>
                                {flag && (
                                  <span title={flag} aria-label={flag} className="text-div-red">
                                    <AlertTriangle className="size-4" />
                                  </span>
                                )}
                              </span>
                            </td>
                            <td className="px-2">
                              {featureOn('projects') ? (
                                <Link to={`/projects/${p.id}`} className="inline-flex items-center gap-1.5 font-semibold text-div-blue-deep hover:underline dark:text-div-blue">
                                  <span className="size-2 rounded-full" style={{ backgroundColor: p.color }} />
                                  {p.code} <span className="font-normal text-foreground">{p.name}</span>
                                </Link>
                              ) : (
                                <span className="inline-flex items-center gap-1.5 font-semibold">
                                  <span className="size-2 rounded-full" style={{ backgroundColor: p.color }} />
                                  {p.code} <span className="font-normal text-foreground">{p.name}</span>
                                </span>
                              )}
                            </td>
                            <td className="px-2 text-xs capitalize text-muted-foreground">{p.stage}</td>
                            <td className="px-1">
                              <EditCell
                                label={`Expected start for ${u.name} on ${p.code}`}
                                type="date"
                                value={b.start}
                                validate={(v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && v <= b.end}
                                onCommit={(v) => saveDates({ b, start: v, end: b.end })}
                              />
                            </td>
                            <td className="px-1">
                              <EditCell
                                label={`Expected end for ${u.name} on ${p.code}`}
                                type="date"
                                value={b.end}
                                validate={(v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && v >= b.start}
                                onCommit={(v) => saveDates({ b, start: b.start, end: v })}
                              />
                            </td>
                            <td className="px-2 tabular-nums">{weeksBetween(b.start, b.end)}</td>
                            <td className="px-2">
                              <span className={cn('inline-flex rounded-md px-1.5 py-0.5 text-xs font-medium', PHASE_STYLE[phase])}>{phase}</span>
                              {b.custom && <span className="ml-1.5 text-[11px] text-muted-foreground" title="Dates set by hand">set</span>}
                            </td>
                          </tr>
                        )
                      })}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
