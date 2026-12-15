import { useMutation } from '@tanstack/react-query'
import { addDays, differenceInCalendarWeeks, parseISO, startOfWeek } from 'date-fns'
import { AlertTriangle, CalendarClock, ChevronDown, GanttChart, Search, Table2, UserRound } from 'lucide-react'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { UserAvatar } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Skeleton } from '@/components/ui/skeleton'
import { getCurrentUserId, projectShortName, updateMemberDates, type RoleBooking, type RoleTimeline } from '@/data/api'
import type { ISODate, ProjectRole, Sprint } from '@/data/types'
import { formatDate, isoDate, todayISO } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { useRoleTimeline, useScheduleBoard } from './hooks'
import { DAY_PX, dayOffset, leftAlignedScroll, viewWidthOf } from './layout'
import { glide } from './glide'
import { EditCell, Segmented } from './parts'
import { ProjectTeamCard } from './ProjectTeamCard'
import { ScheduleHeader } from './ScheduleTabs'
import { Timeline, type TimelineGroup } from './Timeline'
import { useStoredState } from './useStoredState'

/**
 * Teams by role: which projects each PM, DE, programmer, onsite lead and
 * installer is on, with their expected first and last day, on the same
 * timeline as the team schedule.
 */

const FIELD_ROLES: ProjectRole[] = ['lead', 'installer']

type Phase = 'Done' | 'Active' | 'Upcoming'
/** D365 decides done when it has a say; otherwise the dates do */
const phaseOf = (b: Pick<RoleBooking, 'start' | 'end' | 'finished'>, today: ISODate): Phase =>
  b.finished || b.end < today ? 'Done' : b.start <= today ? 'Active' : 'Upcoming'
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
  const [role, setRole] = useState<string>('')
  const [projectId, setProjectId] = useState('')
  const [search, setSearch] = useState('')
  const [hideDone, setHideDone] = useStoredState('teams.hideDone', true)
  const [justMeOn, setJustMe] = useStoredState('teams.justMe', false)
  const meId = getCurrentUserId()
  const meOnBoard = !!meId && !!data?.bookings.some((b) => b.userId === meId)
  const justMe = justMeOn && meOnBoard
  // Same zoom and row height as the Schedule tab, so both timelines look the same
  const [dayPx, setDayPx] = useStoredState('schedule.dayPx', DAY_PX)
  const [lanePx, setLanePx] = useStoredState<number>('schedule.lanePx', 32)
  const [collapsedList, setCollapsedList] = useStoredState<string[]>('teams.collapsed', [])
  const collapsed = useMemo(() => new Set(collapsedList), [collapsedList])
  const toggleGroup = useCallback(
    (id: string) => setCollapsedList((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id])),
    [setCollapsedList],
  )
  const scrollerRef = useRef<HTMLDivElement>(null)
  // The bar that was clicked: its project opens in a card
  const [openId, setOpenId] = useState<string | null>(null)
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
      .filter((r) => (!role || r.key === role) && (!r.own || justMe))
      .map((r) => ({
        ...r,
        people: r.people.filter((u) => {
          if (justMe && u.id !== meId) return false
          if (q && !u.name.toLowerCase().includes(q)) return false
          const mine = data.bookings.filter((b) => b.userId === u.id && b.group === r.key && (!projectId || b.projectId === projectId) && (!hideDone || phaseOf(b, today) !== 'Done'))
          return mine.length > 0
        }),
      }))
      .filter((r) => r.people.length)
  }, [data, role, search, projectId, hideDone, today, justMe, meId])

  const bookingsFor = useCallback(
    (userId: string, group: string) =>
      (data?.bookings ?? []).filter((b) => b.userId === userId && b.group === group && (!projectId || b.projectId === projectId) && (!hideDone || phaseOf(b, today) !== 'Done')),
    [data, projectId, hideDone, today],
  )

  const groups = useMemo<TimelineGroup[]>(
    () =>
      filtered.map((r) => ({
        id: r.key,
        title: r.plural,
        rows: r.people.map((u) => {
          const mine = bookingsFor(u.id, r.key)
          const active = mine.filter((b) => phaseOf(b, today) === 'Active').length
          return {
            id: `${r.key}:${u.id}`,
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
                label: `${p.code} ${projectShortName(p)}${b.undated ? ', no dates yet' : ''}`,
                color: p.color,
                flag: flags.get(b.id) ?? null,
                faded: phaseOf(b, today) === 'Done' || b.undated,
                ariaLabel: b.undated
                  ? `${u.name}, ${r.role ? r.label.toLowerCase() : r.label} on ${p.code} ${p.name}, no dates yet`
                  : `${u.name}, ${r.role ? r.label.toLowerCase() : r.label} on ${p.code} ${p.name}, ${formatDate(b.start, 'MMM d')} to ${formatDate(b.end, 'MMM d, yyyy')}`,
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

  // Same as the Schedule tab: today two days in from the left. Glide by hand, since the
  // header and body keep each other in step on every scroll event, which stops the
  // browser's own smooth scrolling after a pixel or two.
  const scrollToToday = useCallback(
    (smooth: boolean) => {
      const el = scrollerRef.current
      if (!range || !el) return
      const left = leftAlignedScroll(dayOffset(range.start, today), dayPx, viewWidthOf(el))
      if (smooth) glide(el, left)
      else el.scrollLeft = left
    },
    [range, today, dayPx],
  )
  const opened = useRef(false)
  useEffect(() => {
    if (!range || !scrollerRef.current || opened.current || view !== 'timeline') return
    opened.current = true
    scrollToToday(false)
  }, [range, view, scrollToToday])

  const totals = useMemo(() => {
    const active = (data?.bookings ?? []).filter((b) => phaseOf(b, today) === 'Active')
    const count = (r: ProjectRole) => new Set(active.filter((b) => b.role === r).map((b) => b.userId)).size
    return { pm: count('pm'), lead: count('lead'), installer: count('installer'), overlaps: new Set([...flags.keys()].map((k) => k.split(':')[1])).size }
  }, [data, today, flags])

  // Grouped by department (the beta): one count per group, plus projects still waiting on dates
  const summary = useMemo<{ label: string; value: number; tone?: string }[]>(() => {
    const bookings = data?.bookings ?? []
    if (data && data.roles.some((r) => !r.role)) {
      const active = bookings.filter((b) => phaseOf(b, today) === 'Active')
      const undated = new Set(bookings.filter((b) => b.undated && !b.finished && b.group !== 'me').map((b) => b.projectId)).size
      return [
        ...data.roles.filter((r) => !r.own).map((r) => ({ label: `${r.plural.toLowerCase()} on active jobs`, value: new Set(active.filter((b) => b.group === r.key).map((b) => b.userId)).size })),
        ...(undated ? [{ label: undated === 1 ? 'open project with no dates yet' : 'open projects with no dates yet', value: undated, tone: 'text-[#a35a00] dark:text-div-orange' }] : []),
      ]
    }
    return [
      { label: 'PMs on active jobs', value: totals.pm },
      { label: 'onsite leads on a job', value: totals.lead },
      { label: 'installers on a job', value: totals.installer },
      { label: 'field people on two jobs', value: totals.overlaps, tone: totals.overlaps ? 'text-div-red' : undefined },
    ]
  }, [data, today, totals])

  const openBooking = openId ? (data?.bookings.find((b) => b.id === openId) ?? null) : null
  const openPerson = openBooking ? data?.roles.flatMap((r) => r.people).find((u) => u.id === openBooking.userId) : undefined

  return (
    <div className="space-y-4">
      <ProjectTeamCard
        project={openBooking ? (projects.get(openBooking.projectId) ?? null) : null}
        booking={openBooking}
        personName={openPerson?.name ?? 'Dates'}
        onClose={() => setOpenId(null)}
      />
      <ScheduleHeader>
      {/* Same toolbar as the Schedule tab: Today and the view on the left, search and filters on the right */}
      <div className="flex flex-wrap items-center gap-2">
        {view === 'timeline' && range && (
          <Button
            variant="outline"
            size="sm"
            className="h-9"
            onClick={() => scrollToToday(true)}
          >
            <CalendarClock /> Today
          </Button>
        )}
        <Segmented
          label="View"
          value={view}
          onChange={setView}
          options={[
            { value: 'timeline', label: (<><GanttChart className="size-3.5" /> <span className="max-sm:sr-only">Timeline</span></>) },
            { value: 'grid', label: (<><Table2 className="size-3.5" /> <span className="max-sm:sr-only">Grid</span></>) },
          ]}
        />
        <div className="flex w-full flex-wrap items-center gap-2 sm:ml-auto sm:w-auto [&>[data-slot=search-select]]:h-9">
          <div className="relative min-w-0 flex-1 sm:w-52 sm:flex-none">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search people" aria-label="Search people" className="h-9 pl-9" />
          </div>
          {meOnBoard && (
            <Button
              size="icon"
              variant={justMe ? 'secondary' : 'outline'}
              className={cn('size-9 shrink-0', justMe && 'border-div-blue text-div-blue-deep dark:text-div-blue')}
              aria-pressed={justMe}
              aria-label="Just me"
              title={justMe ? 'Show everyone' : 'Show just me'}
              onClick={() => setJustMe(!justMe)}
            >
              <UserRound />
            </Button>
          )}
          <SearchSelect aria-label="Role" value={role} onChange={(e) => setRole(e.target.value)}>
            <SearchSelectOption value="">All roles</SearchSelectOption>
            {data?.roles.filter((r) => !r.own).map((r) => (
              <SearchSelectOption key={r.key} value={r.key}>
                {r.plural}
              </SearchSelectOption>
            ))}
          </SearchSelect>
          <SearchSelect aria-label="Project" value={projectId} onChange={(e) => setProjectId(e.target.value)} className="sm:max-w-56">
            <SearchSelectOption value="">All projects</SearchSelectOption>
            {data?.projects.map((p) => (
              <SearchSelectOption key={p.id} value={p.id}>
                {p.code} {p.name}
              </SearchSelectOption>
            ))}
          </SearchSelect>
          <Button variant={hideDone ? 'secondary' : 'outline'} className="h-9" aria-pressed={hideDone} onClick={() => setHideDone(!hideDone)}>
            Hide finished
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Project teams summary">
        {summary.map((s) => (
          <span key={s.label}>
            <span className={cn('font-semibold text-foreground tabular-nums', s.tone)}>{s.value}</span> {s.label}
          </span>
        ))}
      </div>
      </ScheduleHeader>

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
          onSelect={setOpenId}
          scrollerRef={scrollerRef}
          rowSize={lanePx}
          onRowZoom={setLanePx}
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
                const isCollapsed = collapsed.has(r.key)
                const rows = r.people.flatMap((u) => bookingsFor(u.id, r.key).map((b) => ({ u, b }))).sort((a, b) => a.u.name.localeCompare(b.u.name) || a.b.start.localeCompare(b.b.start))
                return (
                  <Fragment key={r.key}>
                    <tr className="border-b bg-muted/50">
                      <td colSpan={7} className="px-2 py-1.5">
                        <button type="button" onClick={() => toggleGroup(r.key)} aria-expanded={!isCollapsed} className="flex items-center gap-1.5 font-display font-bold text-div-navy dark:text-white">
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
                              <button
                                type="button"
                                onClick={() => setOpenId(b.id)}
                                className="inline-flex items-center gap-1.5 text-left font-semibold text-div-blue-deep hover:underline dark:text-div-blue"
                              >
                                <span className="size-2 rounded-full" style={{ backgroundColor: p.color }} />
                                {p.code} <span className="font-normal text-foreground">{p.name}</span>
                              </button>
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
                              {b.undated && <span className="ml-1.5 text-[11px] text-muted-foreground" title="No dates in D365 or on the team schedule yet">no dates</span>}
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
