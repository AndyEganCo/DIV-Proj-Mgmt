import { AlertTriangle, CalendarClock, CalendarMinus, CalendarPlus, ChevronLeft, ChevronRight, CopyPlus, GanttChart, Plus, Search, Table2, UserRound, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Skeleton } from '@/components/ui/skeleton'
import {
  defaultBookingRange,
  findConflicts,
  getCurrentUser,
  overbookedWeeks,
  overbookingMessage,
  rollup,
  utilizationFor,
  VIEW_SCOPE_MINE,
  type Conflict,
  type ScheduledAssignment,
  type Utilization,
} from '@/data/api'
import { WORK_TYPE_GROUP, WORK_TYPES, type ISODate, type Sprint, type User, type ViewScope, type WorkType } from '@/data/types'
import { formatDate, todayISO } from '@/lib/dates'
import { cn } from '@/lib/utils'
import type { AssignmentDraft } from './AssignmentForm'
import { AssignmentSheet, type SheetState } from './AssignmentSheet'
import { useBoardEdits, useMyBookingRights, useMyViewScope, useScheduleBoard } from './hooks'
import { TimeOffDialog, type TimeOffDraft } from './TimeOffDialog'
import { dayOffset, DAY_PX, nearestScale, WORK_TYPE_COLOR, ZOOM_SCALES } from './layout'
import { Segmented, UtilBar, UtilPill } from './parts'
import { ScheduleTabs } from './ScheduleTabs'
import { ScheduleTable, type TableGroup } from './ScheduleTable'
import { Timeline, type TimelineEditHandlers, type TimelineGroup } from './Timeline'
import { useStoredState } from './useStoredState'

type View = 'timeline' | 'grid'
type ColorBy = 'project' | 'workType'

const OTHER = 'other'

function Stat({ label, value, tone, children }: { label: string; value: string | number; tone?: string; children?: React.ReactNode }) {
  return (
    <Card className="gap-0 rounded-xl py-0">
      <CardContent className="px-4 py-2.5 sm:py-3">
        <div className="flex items-center gap-2">
          <span className={cn('font-display text-xl font-bold tabular-nums sm:text-2xl', tone)}>{value}</span>
          {children}
        </div>
        <div className="text-xs text-muted-foreground">{label}</div>
      </CardContent>
    </Card>
  )
}

export function SchedulePage() {
  const { data: board, isLoading } = useScheduleBoard()
  const [params, setParams] = useSearchParams()
  const me = getCurrentUser()
  const today = todayISO()

  // Global search links a person here as /schedule?q=<name>
  const linkedQuery = params.get('q')
  const [search, setSearch] = useState(() => linkedQuery ?? '')
  useEffect(() => {
    if (linkedQuery !== null) setSearch(linkedQuery)
  }, [linkedQuery])
  const view: View = params.get('view') === 'grid' ? 'grid' : 'timeline'
  const setView = (v: View) =>
    setParams(
      (p) => {
        const q = new URLSearchParams(p)
        if (v === 'grid') q.set('view', 'grid')
        else q.delete('view')
        return q
      },
      { replace: true },
    )
  const [teamId, setTeamId] = useState('')
  const [projectId, setProjectId] = useState('')
  const [workType, setWorkType] = useState<WorkType | ''>('')
  const { data: myScope } = useMyViewScope()
  const [scopePick, setScopePick] = useState<ViewScope | null>(null)
  const [conflictsOnly, setConflictsOnly] = useState(false)
  const [colorBy, setColorBy] = useStoredState<ColorBy>('schedule.colorBy', 'project')
  const [dayPx, setDayPx] = useStoredState('schedule.dayPx', DAY_PX)
  const [collapsedList, setCollapsedList] = useStoredState<string[]>('schedule.collapsed', [])
  const collapsed = useMemo(() => new Set(collapsedList), [collapsedList])
  const toggleGroup = useCallback(
    (id: string) => setCollapsedList((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id])),
    [setCollapsedList],
  )
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [creating, setCreating] = useState<AssignmentDraft | null>(null)
  const [editing, setEditing] = useState(false)
  const [timeOff, setTimeOff] = useState<TimeOffDraft | null>(null)
  const edits = useBoardEdits()
  // Managers book and move work. Everyone else adds their own time off and asks to move their bookings.
  const { data: rights } = useMyBookingRights()
  const manager = !!rights?.manager
  const canEdit = useCallback((userId: string) => !!rights && (rights.all || rights.people.includes(userId)), [rights])
  const scrollerRef = useRef<HTMLDivElement>(null)

  // ---------- The sprint in focus ----------
  const sprints = useMemo(() => board?.sprints ?? [], [board])
  const currentIdx = Math.max(
    0,
    sprints.findIndex((s, i) => s.start <= today && today < (sprints[i + 1]?.start ?? '9999')),
  )
  // The capacity heat map links here as /schedule?sprint=<start>&person=<id>
  const linkedSprint = params.get('sprint')
  const linkedIdx = linkedSprint ? sprints.findIndex((s) => s.start === linkedSprint) : -1
  const [focusIdx, setFocusIdx] = useState<number | null>(null)
  const fi = focusIdx ?? (linkedIdx >= 0 ? linkedIdx : currentIdx)
  const focus: Sprint | undefined = sprints[fi]
  const nextSprint: Sprint | undefined = sprints[fi + 1]

  // ---------- Live math: everything below recalculates on every change ----------
  const people = useMemo(() => board?.people ?? [], [board])
  const util = useMemo(() => {
    const m = new Map<string, Utilization>()
    if (!board || !focus) return m
    for (const p of people) m.set(p.id, utilizationFor(p, focus, board.assignments, board.timeOff))
    return m
  }, [board, focus, people])

  const conflicts = useMemo<Conflict[]>(() => {
    if (!board) return []
    return findConflicts(people, { start: today, end: board.end }, board.assignments, board.timeOff)
  }, [board, people, today])
  const flags = useMemo(() => {
    const m = new Map<string, string>()
    for (const c of conflicts) for (const id of c.assignmentIds) if (!m.has(id)) m.set(id, c.message)
    return m
  }, [conflicts])
  const focusConflicts = useMemo(() => (focus ? conflicts.filter((c) => c.start <= focus.end && focus.start <= c.end) : []), [conflicts, focus])

  // ---------- Filters ----------

  const personId = params.get('person')
  const onlyPerson = personId ? people.find((p) => p.id === personId) : undefined
  const showEveryone = useCallback(
    () =>
      setParams(
        (p) => {
          const q = new URLSearchParams(p)
          q.delete('person')
          return q
        },
        { replace: true },
      ),
    [setParams],
  )

  // What the admin set this person to see by default. They can switch between their choices.
  const scope: ViewScope | null = myScope ? (scopePick && myScope.choices.includes(scopePick) ? scopePick : myScope.scope) : null
  const scopeIds = useMemo(() => {
    // A person link from the heat map always shows that person
    if (!myScope || !scope || onlyPerson) return null
    const ids = myScope.people[scope]
    return ids ? new Set(ids) : null
  }, [myScope, scope, onlyPerson])
  const visibleTasks = useMemo(() => {
    if (!board) return []
    return board.assignments.filter(
      (a) =>
        (!projectId || a.projectId === projectId) &&
        (!workType || a.workType === workType),
    )
  }, [board, projectId, workType])

  const visiblePeople = useMemo(() => {
    const q = search.trim().toLowerCase()
    const taskFilter = !!(projectId || workType)
    const withTasks = new Set(visibleTasks.map((a) => a.userId))
    const flagged = new Set(conflicts.map((c) => c.userId))
    return people.filter(
      (p) =>
        (!onlyPerson || p.id === onlyPerson.id) &&
        (!teamId || (teamId === OTHER ? !p.teamId : p.teamId === teamId)) &&
        (!q || p.name.toLowerCase().includes(q) || p.title.toLowerCase().includes(q)) &&
        (!scopeIds || scopeIds.has(p.id)) &&
        (!taskFilter || withTasks.has(p.id)) &&
        (!conflictsOnly || flagged.has(p.id)),
    )
  }, [people, onlyPerson, search, teamId, scopeIds, projectId, workType, visibleTasks, conflictsOnly, conflicts])

  const teamGroups = useMemo(() => {
    if (!board) return []
    const teams = [...board.teams.map((t) => ({ id: t.id, title: t.name, focus: t.focus, leadId: t.leadId })), { id: OTHER, title: 'Not on a team', focus: '', leadId: null }]
    return teams
      .map((t) => {
        const members = visiblePeople
          .filter((p) => (t.id === OTHER ? !p.teamId : p.teamId === t.id))
          .sort((a, b) => (a.id === t.leadId ? -1 : b.id === t.leadId ? 1 : a.name.localeCompare(b.name)))
        return { ...t, members, util: rollup(members.map((m) => util.get(m.id)).filter((u): u is Utilization => !!u)) }
      })
      .filter((t) => t.members.length)
  }, [board, visiblePeople, util])

  // ---------- Timeline ----------
  const timelineGroups = useMemo<TimelineGroup[]>(() => {
    if (!board) return []
    return teamGroups.map((t) => ({
      id: t.id,
      title: t.title,
      subtitle: t.focus || undefined,
      badge: <UtilPill util={t.util} showOpen className="ml-1" />,
      rows: t.members.map((p) => ({
        id: p.id,
        user: p,
        subtitle: p.id === t.leadId ? `${p.title}, team lead` : p.title,
        meta: <UtilPill util={util.get(p.id)} />,
        highlight: p.id === me?.id,
        items: visibleTasks
          .filter((a) => a.userId === p.id)
          .map((a) => ({
            id: a.id,
            start: a.start,
            end: a.end,
            label: a.title,
            color: colorBy === 'project' ? (a.project?.color ?? '#6B7A99') : WORK_TYPE_COLOR[a.workType],
            progress: a.percentComplete,
            allocation: a.allocation,
            onSite: a.onSite,
            flag: flags.get(a.id) ?? null,
            faded: a.end < today,
            ariaLabel: `${a.title} for ${p.name}, ${formatDate(a.start, 'MMM d')} to ${formatDate(a.end, 'MMM d')}`,
          })),
        off: board.timeOff.filter((x) => x.userId === p.id),
      })),
    }))
  }, [board, teamGroups, util, visibleTasks, colorBy, flags, today, me])

  // ---------- Grid ----------
  const tableGroups = useMemo<TableGroup[]>(() => {
    if (!board || !focus) return []
    const inSprint = (r: { start: ISODate; end: ISODate }) => r.start <= focus.end && focus.start <= r.end
    return teamGroups.map((t) => {
      const ids = new Set(t.members.map((m) => m.id))
      return {
        id: t.id,
        title: t.title,
        people: t.members,
        util: t.util,
        tasks: visibleTasks.filter((a) => ids.has(a.userId) && inSprint(a)),
        timeOff: board.timeOff.filter((x) => ids.has(x.userId) && x.type !== 'Holiday' && inSprint(x)),
      }
    })
  }, [board, focus, teamGroups, visibleTasks])
  const holidays = useMemo(() => {
    if (!board || !focus) return []
    const seen = new Map<string, (typeof board.timeOff)[number]>()
    for (const t of board.timeOff) if (t.type === 'Holiday' && t.start <= focus.end && focus.start <= t.end) seen.set(t.id.split(':')[0], t)
    return [...seen.values()].sort((a, b) => a.start.localeCompare(b.start))
  }, [board, focus])

  // ---------- Rollups for the sprint in focus ----------
  const stats = useMemo(() => {
    const all = rollup(visiblePeople.map((p) => util.get(p.id)).filter((u): u is Utilization => !!u))
    const out = visiblePeople.filter((p) => (util.get(p.id)?.daysOff ?? 0) > 0).length
    return { all, out }
  }, [visiblePeople, util])

  // ---------- Scrolling ----------
  const scrollToDate = useCallback(
    (date: ISODate, behavior: ScrollBehavior = 'smooth') => {
      const el = scrollerRef.current
      if (!el || !board) return
      const lead = Math.min(dayPx * 3, el.clientWidth * 0.1)
      el.scrollTo?.({ left: Math.max(0, dayOffset(board.start, date) * dayPx - lead), behavior })
    },
    [board, dayPx],
  )
  const opened = useRef(false)
  useEffect(() => {
    if (!board || opened.current || view !== 'timeline') return
    opened.current = true
    const linked = params.get('assignment') && board.assignments.find((a) => a.id === params.get('assignment'))
    scrollToDate(linked ? linked.start : (focus?.start ?? today), 'auto')
  }, [board, params, scrollToDate, focus, today, view])
  const goSprint = (idx: number) => {
    const s = sprints[idx]
    if (!s) return
    setFocusIdx(idx)
    setSelected(new Set())
    if (view === 'timeline') scrollToDate(s.start)
  }

  // ---------- Sheet ----------
  const openId = params.get('assignment')
  const sheet: SheetState = creating ? { kind: 'create', draft: creating } : openId ? { kind: editing ? 'edit' : 'view', id: openId } : null
  const setSheet = useCallback(
    (next: SheetState) => {
      setCreating(next?.kind === 'create' ? next.draft : null)
      setEditing(next?.kind === 'edit')
      setParams(
        (p) => {
          const q = new URLSearchParams(p)
          if (next && next.kind !== 'create') q.set('assignment', next.id)
          else q.delete('assignment')
          return q
        },
        { replace: true },
      )
    },
    [setParams],
  )

  const newDraft = useCallback(
    (person: User | undefined, day: ISODate): AssignmentDraft | null => {
      const who = person ?? visiblePeople[0] ?? board?.people[0]
      if (!who || !board) return null
      const project = projectId ? board.projects.find((p) => p.id === projectId) : undefined
      const type: WorkType = workType || (who.skills[0] as WorkType | undefined) || 'CD DI'
      return {
        userId: who.id,
        projectId: project?.id ?? (WORK_TYPE_GROUP[type] === 'Internal' ? null : (board.projects[0]?.id ?? null)),
        workType: type,
        ...defaultBookingRange(day),
        allocation: 100,
        onSite: false,
        title: '',
        notes: '',
      }
    },
    [board, projectId, workType, visiblePeople],
  )
  const create = useCallback(
    (person: User | undefined, day: ISODate) => {
      if (person && !canEdit(person.id)) {
        if (person.id === me?.id) setTimeOff({ userId: person.id, start: day })
        return
      }
      const d = newDraft(person, day)
      if (d) setSheet({ kind: 'create', draft: d })
    },
    [newDraft, setSheet, canEdit, me],
  )
  const timeOffPeople = useMemo(() => {
    if (!board || !me) return []
    const mine = board.people.filter((p) => p.id !== me.id && canEdit(p.id)).sort((a, b) => a.name.localeCompare(b.name))
    return [me, ...mine]
  }, [board, me, canEdit])
  const canAskMove = useCallback(
    (a: ScheduledAssignment) => !!me && (a.userId === me.id || (!!a.projectId && board?.projects.find((p) => p.id === a.projectId)?.pmId === me.id)),
    [me, board],
  )

  const byId = useMemo(() => new Map((board?.assignments ?? []).map((a) => [a.id, a])), [board])
  const edit = useMemo<TimelineEditHandlers | undefined>(() => {
    if (!board) return undefined
    return {
      onDrop: (id, mode, days) => {
        const a = byId.get(id)
        if (a) edits.drop(a, mode, days)
      },
      onCreate: (userId, day) => create(board.people.find((p) => p.id === userId), day),
      canDrag: canEdit,
      canCreate: (userId) => canEdit(userId) || userId === me?.id,
      checkRange: (id, range) => {
        const a = byId.get(id)
        const person = a && board.people.find((p) => p.id === a.userId)
        if (!a || !person) return null
        const off = board.timeOff.filter((t) => t.userId === person.id)
        const pto = off.find((t) => t.type !== 'Holiday' && t.start <= range.end && range.start <= t.end)
        if (pto) return `Runs into ${person.name.split(' ')[0]}'s ${pto.label}`
        return overbookingMessage(overbookedWeeks(person, { ...a, ...range }, board.assignments, off))
      },
    }
  }, [board, byId, edits, create, canEdit, me])

  const copyForward = (ids: string[]) => {
    edits.copyForward(ids).then(() => setSelected(new Set()), () => undefined)
  }

  const legend =
    colorBy === 'project'
      ? (board?.projects ?? [])
          .filter((p) => visibleTasks.some((a) => a.projectId === p.id))
          .map((p) => ({ key: p.id, label: p.code, title: p.name, color: p.color }))
          .concat(visibleTasks.some((a) => !a.projectId) ? [{ key: 'internal', label: 'Internal', title: 'Training, bids and support', color: '#6B7A99' }] : [])
      : WORK_TYPES.filter((w) => visibleTasks.some((a) => a.workType === w)).map((w) => ({ key: w, label: w, title: WORK_TYPE_GROUP[w], color: WORK_TYPE_COLOR[w] }))

  const scale = nearestScale(dayPx)
  const filtersOn = !!(search || teamId || projectId || workType || conflictsOnly || onlyPerson)

  return (
    <div className="space-y-4">
      <PageHeader
        title="Team schedule"
        description={
          manager
            ? 'Who is working on what, sprint by sprint. Drag a bar to move it (press and hold on a phone), drag an edge to change dates, click an open day to add work. Utilization and conflicts update as you go.'
            : 'Who is working on what, sprint by sprint. Managers book and move work. Add your time off here, and open one of your bookings to ask for a move.'
        }
        actions={
          <>
            {manager && (
              <Button variant="outline" onClick={() => me && setTimeOff({ userId: me.id, start: today })}>
                <CalendarMinus /> Add time off
              </Button>
            )}
            <Button variant="outline" asChild>
              <Link to="/settings/calendars">
                <CalendarPlus /> Add to my calendar
              </Link>
            </Button>
          </>
        }
      />
      <ScheduleTabs />

      {/* Sprint in focus and its rollup */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-stretch">
        <Card className="gap-0 rounded-xl py-0 lg:w-80">
          <CardContent className="flex items-center gap-2 px-3 py-2.5">
            <Button size="icon" variant="ghost" aria-label="Previous sprint" disabled={fi <= 0} onClick={() => goSprint(fi - 1)}>
              <ChevronLeft />
            </Button>
            <div className="min-w-0 flex-1 text-center">
              <div className="font-display text-lg font-bold" aria-live="polite">
                {focus ? `Sprint ${focus.number}` : 'No sprint'}
                {fi === currentIdx && <span className="ml-2 align-middle text-xs font-semibold text-div-blue-deep dark:text-div-blue">Now</span>}
              </div>
              <div className="text-xs text-muted-foreground tabular-nums">{focus && `${formatDate(focus.start, 'MMM d')} to ${formatDate(focus.end, 'MMM d, yyyy')}`}</div>
            </div>
            <Button size="icon" variant="ghost" aria-label="Next sprint" disabled={fi >= sprints.length - 1} onClick={() => goSprint(fi + 1)}>
              <ChevronRight />
            </Button>
          </CardContent>
        </Card>
        <div className="grid flex-1 grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Utilization this sprint" value={`${stats.all.pct}%`} tone={stats.all.pct > 100 ? 'text-div-red' : undefined}>
            <UtilBar pct={stats.all.pct} />
          </Stat>
          <Stat label="Open days to book" value={stats.all.openDays} tone="text-div-blue-deep dark:text-div-blue" />
          <Stat label="Conflicts this sprint" value={focusConflicts.length} tone={focusConflicts.length ? 'text-div-red' : undefined} />
          <Stat label="People out at least a day" value={stats.out} />
        </div>
      </div>

      {focusConflicts.length > 0 && (
        <Card className="gap-0 rounded-xl border-div-red/30 py-0">
          <CardContent className="px-4 py-3">
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
              <AlertTriangle className="size-4 text-div-red" />
              {focusConflicts.length === 1 ? '1 conflict needs a look' : `${focusConflicts.length} conflicts need a look`} in Sprint {focus?.number}
            </div>
            <ul className="flex flex-wrap gap-2">
              {focusConflicts.map((c) => {
                const p = people.find((x) => x.id === c.userId)
                return (
                  <li key={`${c.userId}-${c.kind}-${c.start}`}>
                    <button
                      type="button"
                      onClick={() => setSheet({ kind: 'view', id: c.assignmentIds[0] })}
                      className="rounded-md border border-div-red/30 bg-div-red/5 px-2.5 py-1 text-xs hover:bg-div-red/10"
                    >
                      <span className="font-semibold">{p?.name}</span> <span className="text-muted-foreground">{c.message}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </CardContent>
        </Card>
      )}

      {/* Filters and view controls */}
      <div className="flex flex-wrap items-center gap-2 [&>[data-slot=native-select-wrapper]]:w-[calc(50%-0.25rem)] sm:[&>[data-slot=native-select-wrapper]]:w-fit">
        <div className="relative w-full sm:w-52">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search people" aria-label="Search people" className="pl-9" />
        </div>
        <NativeSelect aria-label="Team" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
          <NativeSelectOption value="">All teams</NativeSelectOption>
          {board?.teams.map((t) => (
            <NativeSelectOption key={t.id} value={t.id}>
              {t.name}
            </NativeSelectOption>
          ))}
          <NativeSelectOption value={OTHER}>Not on a team</NativeSelectOption>
        </NativeSelect>
        <NativeSelect aria-label="Project" value={projectId} onChange={(e) => setProjectId(e.target.value)} className="sm:max-w-56">
          <NativeSelectOption value="">All projects</NativeSelectOption>
          {board?.projects.map((p) => (
            <NativeSelectOption key={p.id} value={p.id}>
              {p.code} {p.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Work type" value={workType} onChange={(e) => setWorkType(e.target.value as WorkType | '')}>
          <NativeSelectOption value="">All work types</NativeSelectOption>
          {WORK_TYPES.map((w) => (
            <NativeSelectOption key={w} value={w}>
              {w}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        {onlyPerson && (
          <Button variant="secondary" onClick={showEveryone} aria-label={`Showing only ${onlyPerson.name}. Show everyone`}>
            <UserRound /> Only {onlyPerson.name} <X />
          </Button>
        )}
        {myScope && !onlyPerson && myScope.choices.length > 1 && (
          <NativeSelect aria-label="Show" value={scope ?? ''} onChange={(e) => setScopePick(e.target.value as ViewScope)}>
            {myScope.choices.map((c) => (
              <NativeSelectOption key={c} value={c}>
                {VIEW_SCOPE_MINE[c]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        )}
        <Button variant={conflictsOnly ? 'secondary' : 'outline'} aria-pressed={conflictsOnly} onClick={() => setConflictsOnly(!conflictsOnly)}>
          <AlertTriangle /> Conflicts
        </Button>
        {filtersOn && (
          <Button
            variant="ghost"
            onClick={() => {
              setSearch('')
              setTeamId('')
              setProjectId('')
              setWorkType('')
              setConflictsOnly(false)
              showEveryone()
            }}
          >
            <X /> Clear
          </Button>
        )}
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
          <>
            <Segmented
              label="Zoom"
              value={scale.key}
              onChange={(k) => setDayPx(ZOOM_SCALES.find((s) => s.key === k)!.dayPx)}
              options={ZOOM_SCALES.map((s) => ({ value: s.key, label: s.label }))}
            />
            <Segmented
              label="Color bars by"
              value={colorBy}
              onChange={setColorBy}
              options={[
                { value: 'project', label: 'By project' },
                { value: 'workType', label: 'By work type' },
              ]}
            />
          </>
        )}
        <div className="ml-auto flex flex-wrap gap-2">
          {selected.size > 0 && nextSprint && (
            <Button variant="outline" onClick={() => copyForward([...selected])} disabled={edits.copying}>
              <CopyPlus /> Copy {selected.size} to Sprint {nextSprint.number}
            </Button>
          )}
          <Button variant="outline" onClick={() => goSprint(currentIdx)}>
            <CalendarClock /> This sprint
          </Button>
          {manager ? (
            <Button onClick={() => create(undefined, focus && focus.start > today ? focus.start : today)} disabled={!board}>
              <Plus /> New task
            </Button>
          ) : (
            <Button onClick={() => me && setTimeOff({ userId: me.id, start: focus && focus.start > today ? focus.start : today })} disabled={!me}>
              <CalendarMinus /> Add time off
            </Button>
          )}
        </div>
      </div>

      {view === 'timeline' && (
        <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs" aria-label="Legend">
          {legend.map((l) => (
            <span key={l.key} className="inline-flex items-center gap-1.5" title={l.title}>
              <span className="size-2.5 rounded-full" style={{ backgroundColor: l.color }} />
              {l.label}
            </span>
          ))}
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <span className="h-2.5 w-4 rounded-sm border border-dashed border-muted-foreground/50" /> PTO or holiday
          </span>
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <span className="h-2.5 w-4 rounded-full ring-2 ring-div-red" /> Conflict
          </span>
          <span className="hidden text-muted-foreground md:inline">Drag any sprint line left or right to zoom, or hold Ctrl and scroll.</span>
          {manager && <span className="text-muted-foreground md:hidden">Press and hold a bar to move it.</span>}
        </div>
      )}

      {isLoading || !board ? (
        <Skeleton className="h-[28rem] rounded-xl" />
      ) : teamGroups.length === 0 ? (
        <Card className="rounded-xl border-dashed">
          <CardContent className="py-12 text-center text-sm text-muted-foreground">No one matches these filters.</CardContent>
        </Card>
      ) : view === 'timeline' ? (
        <Timeline
          start={board.start}
          days={board.weeks.length * 7}
          dayPx={dayPx}
          onZoom={setDayPx}
          today={today}
          sprints={board.sprints}
          focus={focus}
          groups={timelineGroups}
          collapsed={collapsed}
          onToggleGroup={toggleGroup}
          onSelect={(id) => setSheet({ kind: 'view', id })}
          edit={edit}
          scrollerRef={scrollerRef}
          nameLabel={focus ? `Engineer · Sprint ${focus.number}` : 'Engineer'}
          ariaLabel="Team schedule timeline"
        />
      ) : (
        focus && (
          <ScheduleTable
            sprint={focus}
            groups={tableGroups}
            holidays={holidays}
            collapsed={collapsed}
            onToggleGroup={toggleGroup}
            flags={flags}
            selected={selected}
            onSelectChange={setSelected}
            onOpen={(id) => setSheet({ kind: 'view', id })}
            onPatch={(a: ScheduledAssignment, patch) => edits.patch(a, patch)}
            onAdd={(groupId) => {
              const g = teamGroups.find((t) => t.id === groupId)
              const lead = g?.members.find((m) => canEdit(m.id))
              create(lead, focus.start > today ? focus.start : today)
            }}
            onCopyForward={copyForward}
            canEdit={canEdit}
            meId={me?.id}
          />
        )
      )}

      <AssignmentSheet
        state={sheet}
        board={board}
        saving={edits.saving}
        onStateChange={setSheet}
        onCreate={(d) => edits.book(d).then((r) => setSheet({ kind: 'view', id: r.assignment.id }), () => undefined)}
        onSave={(id, d) => edits.save(id, d).then(() => setSheet({ kind: 'view', id }), () => undefined)}
        onDelete={(id) => edits.unbook(id).then(() => setSheet(null), () => undefined)}
        onCopyForward={(id) => copyForward([id])}
        canEdit={canEdit}
        canAskMove={canAskMove}
      />
      <TimeOffDialog draft={timeOff} people={timeOffPeople} onClose={() => setTimeOff(null)} />
    </div>
  )
}
