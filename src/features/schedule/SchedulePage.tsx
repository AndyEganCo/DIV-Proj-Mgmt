import { featureOn } from '@/app/features'
import { AlertTriangle, ArrowUpDown, CalendarClock, EyeOff, CalendarMinus, ChevronDown, SlidersHorizontal, CalendarPlus, ChevronLeft, ChevronRight, CopyPlus, GanttChart, Plus, Search, Table2, UserRound, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import {
  defaultBookingRange,
  findConflicts,
  isNoTravel,
  getCurrentUser,
  isAdmin,
  overbookedWeeks,
  overbookingMessage,
  rollup,
  utilizationFor,
  VIEW_SCOPE_MINE,
  type Conflict,
  type ScheduledAssignment,
  type Utilization,
  projectOptionLabel,
} from '@/data/api'
import { WORK_TYPE_GROUP, WORK_TYPES, type ISODate, type Sprint, type User, type ViewScope, type WorkType } from '@/data/types'
import { addDays, parseISO } from 'date-fns'
import { formatDate, isoDate, todayISO } from '@/lib/dates'
import { cn } from '@/lib/utils'
import type { AssignmentDraft } from './AssignmentForm'
import { AssignmentSheet, type InsertState, type SheetState } from './AssignmentSheet'
import { BoardMenu } from './BoardMenu'
import { PersonSheet } from './PersonSheet'
import { useBoardEdits, useMyBookingRights, useMyViewScope, useReorderTeams, useScheduleBoard, useSetTeamMemberOrder } from './hooks'
import { TimeOffDialog, type TimeOffDraft } from './TimeOffDialog'
import { glide } from './glide'
import { dayOffset, DAY_PX, leadDays, leftAlignedScroll, nearestScale, ROW_SIZES, scaleDayPx, viewWidthOf, WORK_TYPE_COLOR, ZOOM_SCALES } from './layout'
import { Segmented, UtilPill } from './parts'
import { ScheduleHeader } from './ScheduleTabs'
import { ScheduleTable, type TableGroup } from './ScheduleTable'
import { Timeline, type PickedRange, type TimelineArrange, type TimelineEditHandlers, type TimelineGroup } from './Timeline'
import { useStoredState } from './useStoredState'

type View = 'timeline' | 'grid'
type ColorBy = 'plain' | 'project' | 'workType'

const OTHER = 'other'

const fieldLabel = 'grid gap-1.5 text-sm font-medium'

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
  // Hiding people is my own view; the order of teams and people is shared and set by admins
  const [hiddenList, setHiddenList] = useStoredState<string[]>('schedule.hidden', [])
  const hidden = useMemo(() => new Set(hiddenList), [hiddenList])
  const [arranging, setArranging] = useState(false)
  const canReorder = isAdmin(me)
  const reorderTeams = useReorderTeams()
  const setMemberOrder = useSetTeamMemberOrder()
  const [colorBy, setColorBy] = useStoredState<ColorBy>('schedule.barColor', 'workType')
  const [dayPx, setDayPx] = useStoredState('schedule.dayPx', DAY_PX)
  // Bar height in px: the Filters presets set it, and so does dragging the line under a name or team
  const [lanePx, setLanePx] = useStoredState<number>('schedule.lanePx', 32)
  const [collapsedList, setCollapsedList] = useStoredState<string[]>('schedule.collapsed', [])
  const collapsed = useMemo(() => new Set(collapsedList), [collapsedList])
  const toggleGroup = useCallback(
    (id: string) => setCollapsedList((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id])),
    [setCollapsedList],
  )
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [creating, setCreating] = useState<AssignmentDraft | null>(null)
  const [inserting, setInserting] = useState<InsertState | null>(null)
  const [editing, setEditing] = useState(false)
  const [timeOff, setTimeOff] = useState<TimeOffDraft | null>(null)
  const [controlsOpen, setControlsOpen] = useState(false)
  const [showConflicts, setShowConflicts] = useState(false)
  const [personOpen, setPersonOpen] = useState<string | null>(null)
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
  // A sprint someone chose (header click, stepper or link), not one reached by scrolling. Zoom anchors on it.
  const [chosenIdx, setChosenIdx] = useState<number | null>(null)
  const fi = focusIdx ?? (linkedIdx >= 0 ? linkedIdx : currentIdx)
  const focus: Sprint | undefined = sprints[fi]
  const chosen = chosenIdx ?? (linkedIdx >= 0 ? linkedIdx : null)
  const chosenSprint: Sprint | undefined = chosen === null ? undefined : sprints[chosen]
  const nextSprint: Sprint | undefined = sprints[fi + 1]
  // A day or week clicked in the timeline header: the % by each name shows that time frame
  const [picked, setPicked] = useState<PickedRange | null>(null)
  const range = picked ?? focus
  const rangeLabel = picked
    ? picked.start === picked.end
      ? formatDate(picked.start, 'EEE MMM d')
      : `${formatDate(picked.start, 'MMM d')} to ${formatDate(picked.end, 'MMM d')}`
    : focus
      ? `Sprint ${focus.number}`
      : ''

  // ---------- Live math: everything below recalculates on every change ----------
  const people = useMemo(() => board?.people ?? [], [board])
  const util = useMemo(() => {
    const m = new Map<string, Utilization>()
    if (!board || !range) return m
    for (const p of people) m.set(p.id, utilizationFor(p, range, board.assignments, board.timeOff))
    return m
  }, [board, range, people])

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
  const meOnBoard = !!me && people.some((p) => p.id === me.id)
  const justMe = !!me && onlyPerson?.id === me.id
  const toggleJustMe = () => {
    if (justMe || !me) return showEveryone()
    setParams(
      (p) => {
        const q = new URLSearchParams(p)
        q.set('person', me.id)
        return q
      },
      { replace: true },
    )
  }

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
        (!conflictsOnly || flagged.has(p.id)) &&
        (arranging || !!onlyPerson || !hidden.has(p.id)),
    )
  }, [people, onlyPerson, search, teamId, scopeIds, projectId, workType, visibleTasks, conflictsOnly, conflicts, arranging, hidden])
  const hiddenCount = useMemo(() => people.filter((p) => hidden.has(p.id)).length, [people, hidden])

  const teamGroups = useMemo(() => {
    if (!board) return []
    const teams = [
      ...board.teams.map((t) => ({ id: t.id, title: t.name, focus: t.focus, leadId: t.leadId, order: t.memberOrder ?? [] })),
      { id: OTHER, title: 'Not on a team', focus: '', leadId: null, order: [] as string[] },
    ]
    return teams
      .map((t) => {
        const rank = (id: string) => {
          const i = t.order.indexOf(id)
          return i === -1 ? Infinity : i
        }
        const members = visiblePeople
          .filter((p) => (t.id === OTHER ? !p.teamId : p.teamId === t.id))
          .sort((a, b) => rank(a.id) - rank(b.id) || (a.id === t.leadId ? -1 : b.id === t.leadId ? 1 : a.name.localeCompare(b.name)))
        return { ...t, members, util: rollup(members.map((m) => util.get(m.id)).filter((u): u is Utilization => !!u)) }
      })
      .filter((t) => t.members.length)
  }, [board, visiblePeople, util])

  // ---------- Timeline ----------
  // Who each holiday applies to on this board, for the holiday details popover
  const holidayPeople = useMemo(() => {
    const m = new Map<string, string[]>()
    if (!board) return m
    const names = new Map(board.people.map((p) => [p.id, p.name]))
    for (const t of board.timeOff) {
      if (t.type !== 'Holiday') continue
      const id = t.id.split(':')[0]
      const name = names.get(t.userId)
      if (!name) continue
      const list = m.get(id) ?? []
      if (!list.includes(name)) list.push(name)
      m.set(id, list)
    }
    for (const list of m.values()) list.sort((a, b) => a.localeCompare(b))
    return m
  }, [board])

  // No travel blocks open their booking; setSheet is declared further down
  const openBookingRef = useRef<(id: string) => void>(() => undefined)
  const timelineGroups = useMemo<TimelineGroup[]>(() => {
    if (!board) return []
    return teamGroups.map((t) => ({
      id: t.id,
      title: t.title,
      subtitle: t.focus || undefined,
      badge: <UtilPill util={t.util} showOpen className="ml-1" />,
      movable: t.id !== OTHER,
      rows: t.members.map((p) => ({
        id: p.id,
        user: p,
        hidden: hidden.has(p.id),
        subtitle: p.id === t.leadId ? (p.title ? `${p.title}, team lead` : 'Team lead') : p.title || undefined,
        meta: <UtilPill util={util.get(p.id)} />,
        highlight: p.id === me?.id,
        items: visibleTasks
          .filter((a) => a.userId === p.id && !isNoTravel(a))
          .map((a) => ({
            id: a.id,
            start: a.start,
            end: a.end,
            label: a.title,
            color:
              colorBy === 'plain'
                ? 'var(--schedule-bar)'
                : colorBy === 'project'
                  ? (a.project?.color ?? WORK_TYPE_COLOR[a.workType])
                  : WORK_TYPE_COLOR[a.workType],
            progress: a.percentComplete,
            allocation: a.allocation,
            onSite: a.onSite,
            flag: flags.get(a.id) ?? null,
            faded: a.end < today,
            ariaLabel: `${a.title} for ${p.name}, ${formatDate(a.start, 'MMM d')} to ${formatDate(a.end, 'MMM d')}`,
          })),
        off: [
          ...board.timeOff
            .filter((x) => x.userId === p.id)
            .map((x) => ({
              ...x,
              holiday: x.type === 'Holiday' ? { set: x.holidaySet, people: holidayPeople.get(x.id.split(':')[0]) ?? [] } : undefined,
              onOpen:
                x.type !== 'Holiday' && (canEdit(p.id) || p.id === me?.id)
                  ? () => setTimeOff({ id: x.id.split(':')[0], userId: p.id, start: x.start, end: x.end, type: x.type, label: x.label })
                  : undefined,
            })),
          // No travel is a booking in the data but reads like time off: same band, under holidays and PTO
          ...visibleTasks
            .filter((a) => a.userId === p.id && isNoTravel(a))
            .map((a) => ({ id: a.id, start: a.start, end: a.end, label: a.title, type: 'NoTravel' as const, onOpen: () => openBookingRef.current(a.id) })),
        ],
      })),
    }))
  }, [board, teamGroups, util, visibleTasks, colorBy, flags, today, me, canEdit, hidden, holidayPeople])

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
      const left = leftAlignedScroll(dayOffset(board.start, date), dayPx, viewWidthOf(el))
      // Glide by hand: the header and body keep each other in step on every scroll
      // event, which stops the browser's own smooth scrolling after a pixel or two
      if (behavior === 'smooth') glide(el, left)
      else el.scrollLeft = left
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
  const goSprint = (idx: number, scroll = true) => {
    const s = sprints[idx]
    if (!s) return
    setFocusIdx(idx)
    setChosenIdx(idx)
    setPicked(null)
    setSelected(new Set())
    if (scroll && view === 'timeline') scrollToDate(s.start)
  }
  const goToday = () => {
    goSprint(currentIdx, false)
    setChosenIdx(null)
    if (view === 'timeline') scrollToDate(today)
  }
  const pick = (r: PickedRange) => {
    if (r.sprint) {
      const idx = sprints.findIndex((s) => s.start === r.sprint)
      if (idx >= 0) goSprint(idx, false)
      return
    }
    setPicked((p) => (p && p.start === r.start && p.end === r.end ? null : r))
  }

  // Scrolling the timeline moves the sprint in focus along with it, so the numbers follow what is on screen
  useEffect(() => {
    const el = scrollerRef.current
    if (!el || !board || view !== 'timeline' || !sprints.length) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const onScroll = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        const lead = leadDays(dayPx, viewWidthOf(el))
        const day = Math.floor(el.scrollLeft / dayPx + lead + 0.5)
        const date = isoDate(addDays(parseISO(board.start), day))
        let idx = sprints.findIndex((s, i) => s.start <= date && date < (sprints[i + 1]?.start ?? '9999'))
        if (idx < 0) idx = date < sprints[0].start ? 0 : sprints.length - 1
        setFocusIdx((cur) => (cur === idx ? cur : idx))
      }, 150)
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      clearTimeout(timer)
      el.removeEventListener('scroll', onScroll)
    }
  }, [board, view, sprints, dayPx])

  // ---------- Sheet ----------
  const openId = params.get('assignment')
  const sheet: SheetState = creating ? { kind: 'create', draft: creating, insert: inserting ?? undefined } : openId ? { kind: editing ? 'edit' : 'view', id: openId } : null
  const setSheet = useCallback(
    (next: SheetState) => {
      setCreating(next?.kind === 'create' ? next.draft : null)
      setInserting(next?.kind === 'create' ? (next.insert ?? null) : null)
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
  useEffect(() => {
    openBookingRef.current = (id) => setSheet({ kind: 'view', id })
  }, [setSheet])

  const newDraft = useCallback(
    (person: User | undefined, day: ISODate, end?: ISODate): AssignmentDraft | null => {
      const who = person ?? visiblePeople[0] ?? board?.people[0]
      if (!who || !board) return null
      const project = projectId ? board.projects.find((p) => p.id === projectId) : undefined
      const type: WorkType = workType || (who.skills[0] as WorkType | undefined) || 'CD DI'
      return {
        userId: who.id,
        projectId: project?.id ?? (WORK_TYPE_GROUP[type] === 'Internal' ? null : (board.projects[0]?.id ?? null)),
        workType: type,
        ...(end ? { start: day, end } : defaultBookingRange(day)),
        allocation: 100,
        onSite: false,
        title: '',
        notes: '',
      }
    },
    [board, projectId, workType, visiblePeople],
  )
  const create = useCallback(
    (person: User | undefined, day: ISODate, end?: ISODate) => {
      if (person && !canEdit(person.id)) {
        if (person.id === me?.id) setTimeOff({ userId: person.id, start: day, ...(end ? { end } : {}) })
        return
      }
      const d = newDraft(person, day, end)
      if (d) setSheet({ kind: 'create', draft: d })
    },
    [newDraft, setSheet, canEdit, me],
  )
  /** New task in the middle of someone's work: splits the booking it lands in and pushes later work out */
  const insertAt = useCallback(
    (userId: string, day: ISODate, split: ScheduledAssignment | null) => {
      const d = newDraft(board?.people.find((p) => p.id === userId), day)
      if (!d) return
      setSheet({ kind: 'create', draft: d, insert: { splitId: split?.id ?? null } })
    },
    [newDraft, board, setSheet],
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
      onDrop: (id, mode, days, toUserId) => {
        const a = byId.get(id)
        if (a) edits.drop(a, mode, days, toUserId)
      },
      onCreate: (userId, start, end) => create(board.people.find((p) => p.id === userId), start, end),
      canDrag: canEdit,
      canCreate: (userId) => canEdit(userId) || userId === me?.id,
      checkRange: (id, range, userId) => {
        const a = byId.get(id)
        const person = a && board.people.find((p) => p.id === (userId ?? a.userId))
        if (!a || !person) return null
        const off = board.timeOff.filter((t) => t.userId === person.id)
        const pto = off.find((t) => t.type !== 'Holiday' && t.start <= range.end && range.start <= t.end)
        if (pto) return `Runs into ${person.name.split(' ')[0]}'s ${pto.label}`
        return overbookingMessage(overbookedWeeks(person, { ...a, ...range }, board.assignments, off))
      },
    }
  }, [board, byId, edits, create, canEdit, me])

  const arrange = useMemo<TimelineArrange | undefined>(() => {
    if (!arranging || !board) return undefined
    const toggle = (id: string) => setHiddenList((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]))
    if (!canReorder) return { onToggleHidden: toggle }
    return {
      onToggleHidden: toggle,
      // Filters can leave teams or people off screen: they keep their places
      onReorderGroups: (ids) => reorderTeams.mutate(fillSlots(board.teams.map((t) => t.id), ids)),
      onReorderRows: (teamId, ids) => {
        const team = board.teams.find((t) => t.id === teamId)
        if (!team) return
        const order = team.memberOrder ?? []
        const rank = (id: string) => (order.includes(id) ? order.indexOf(id) : Infinity)
        const all = board.people
          .filter((p) => p.teamId === teamId)
          .sort((a, b) => rank(a.id) - rank(b.id) || (a.id === team.leadId ? -1 : b.id === team.leadId ? 1 : a.name.localeCompare(b.name)))
          .map((p) => p.id)
        setMemberOrder.mutate({ teamId, ids: fillSlots(all, ids) })
      },
    }
  }, [arranging, board, canReorder, setHiddenList, reorderTeams, setMemberOrder])

  const copyForward = (ids: string[]) => {
    edits.copyForward(ids).then(() => setSelected(new Set()), () => undefined)
  }

  const legend =
    colorBy === 'plain'
      ? []
      : colorBy === 'project'
      ? (board?.projects ?? [])
          .filter((p) => visibleTasks.some((a) => a.projectId === p.id))
          .map((p) => ({ key: p.id, label: p.code, title: p.name, color: p.color }))
          // Bookings with no project yet take their work type color
          .concat(
            WORK_TYPES.filter((w) => visibleTasks.some((a) => !a.projectId && a.workType === w)).map((w) => ({
              key: `wt-${w}`,
              label: w,
              title: 'No project linked',
              color: WORK_TYPE_COLOR[w],
            })),
          )
      : WORK_TYPES.filter((w) => visibleTasks.some((a) => a.workType === w)).map((w) => ({ key: w, label: w, title: WORK_TYPE_GROUP[w], color: WORK_TYPE_COLOR[w] }))

  const scale = nearestScale(dayPx, viewWidthOf(scrollerRef.current))
  const filtersOn = !!(search || teamId || projectId || workType || conflictsOnly || onlyPerson)
  const activeFilters = [teamId, projectId, workType, conflictsOnly].filter(Boolean).length
  const clearFilters = () => {
    setSearch('')
    setTeamId('')
    setProjectId('')
    setWorkType('')
    setConflictsOnly(false)
    showEveryone()
  }
  const myUtil = me ? util.get(me.id) : undefined

  return (
    <div className="space-y-4">
      <ScheduleHeader
        actions={
          <>
            {featureOn('calendarSync') && (
              <Button variant="outline" className="max-sm:hidden" asChild>
                <Link to="/settings/calendars" aria-label="Add to my calendar" title="Add to my calendar">
                  <CalendarPlus /> <span className="hidden sm:inline">Add to my calendar</span>
                </Link>
              </Button>
            )}
            {manager && (
              <Button variant="outline" onClick={() => me && setTimeOff({ userId: me.id, start: today })}>
                <CalendarMinus /> <span className="hidden sm:inline">Add time off</span>
                <span className="sr-only sm:hidden">Add time off</span>
              </Button>
            )}
            {manager ? (
              <Button onClick={() => create(undefined, focus && focus.start > today ? focus.start : today)} disabled={!board}>
                {/* Icon only on phones, so Undo fits on the title row */}
                <Plus /> <span className="max-sm:sr-only">New booking</span>
              </Button>
            ) : (
              <Button onClick={() => me && setTimeOff({ userId: me.id, start: focus && focus.start > today ? focus.start : today })} disabled={!me}>
                <CalendarMinus /> Add time off
              </Button>
            )}
          </>
        }
      >
      {/* One compact toolbar: sprint, search, filters, view. Everything else lives in the Filters sheet. */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex h-9 items-center justify-between rounded-lg border bg-card max-sm:min-w-0 max-sm:flex-1 max-sm:basis-0">
          <Button size="icon" variant="ghost" className="size-8" aria-label="Previous sprint" disabled={fi <= 0} onClick={() => goSprint(fi - 1)}>
            <ChevronLeft />
          </Button>
          <div className="min-w-0 px-1 text-center leading-tight whitespace-nowrap" aria-live="polite">
            <span className="font-display text-sm font-bold">{focus ? `Sprint ${focus.number}` : 'No sprint'}</span>
            {fi === currentIdx && <span className="ml-1.5 text-xs font-semibold text-div-blue-deep dark:text-div-blue">Now</span>}
            <span className="ml-1.5 text-xs text-muted-foreground tabular-nums max-2xl:hidden">{focus && `${formatDate(focus.start, 'MMM d')} to ${formatDate(focus.end, 'MMM d')}`}</span>
          </div>
          <Button size="icon" variant="ghost" className="size-8" aria-label="Next sprint" disabled={fi >= sprints.length - 1} onClick={() => goSprint(fi + 1)}>
            <ChevronRight />
          </Button>
        </div>
        <Button variant="outline" size="sm" className="h-9" onClick={goToday} aria-label="Today">
          <CalendarClock /> <span className="max-sm:sr-only">Today</span>
        </Button>
        {view === 'timeline' && (
          <Button
            variant={arranging ? 'secondary' : 'outline'}
            size="sm"
            className="h-9"
            aria-pressed={arranging}
            onClick={() => setArranging(!arranging)}
            title={canReorder ? 'Reorder teams and people, hide people' : 'Hide people on your schedule'}
          >
            <ArrowUpDown /> <span className="max-sm:sr-only">Arrange</span>
          </Button>
        )}
        <Segmented
          label="View"
          value={view}
          onChange={setView}
          itemClassName="max-sm:px-2"
          options={[
            { value: 'timeline', label: (<><GanttChart className="size-3.5" /> <span className="max-sm:sr-only">Timeline</span></>) },
            { value: 'grid', label: (<><Table2 className="size-3.5" /> <span className="max-sm:sr-only">Grid</span></>) },
          ]}
        />
        {/* On a phone the toolbar is two rows: sprint and views, then zoom, search and Filters */}
        <div aria-hidden className="h-0 basis-full sm:hidden" />
        {view === 'timeline' && (
          <div>
            <Segmented
              label="Zoom"
              value={scale.key}
              onChange={(k) => setDayPx(scaleDayPx(k, viewWidthOf(scrollerRef.current)))}
              options={ZOOM_SCALES.map((s) => ({ value: s.key, label: s.label }))}
              itemClassName="max-sm:px-1.5"
            />
          </div>
        )}
        <div className="flex items-center gap-2 max-sm:min-w-0 max-sm:flex-1 sm:ml-auto">
          <div className="relative min-w-0 flex-1 sm:w-44 sm:flex-none 2xl:w-52">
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
              onClick={toggleJustMe}
            >
              <UserRound />
            </Button>
          )}
          <Button variant={activeFilters ? 'secondary' : 'outline'} onClick={() => setControlsOpen(true)} aria-label={activeFilters ? `Filters, ${activeFilters} on` : 'Filters'}>
            <SlidersHorizontal /> <span className="max-sm:sr-only">Filters</span>
            {activeFilters > 0 && (
              <span aria-hidden className="inline-flex min-w-4 items-center justify-center rounded-full bg-div-blue px-1 text-[10px] leading-4 font-bold text-white">
                {activeFilters}
              </span>
            )}
          </Button>
        </div>
      </div>

      {arranging && view === 'timeline' && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border bg-card px-3 py-2 text-sm" role="status">
          <p className="min-w-0 flex-1 text-muted-foreground">
            {canReorder
              ? 'Drag the handles to reorder teams and people for everyone. The eye hides a person on your screen only.'
              : 'The eye hides a person on your screen only. Admins set the order of teams and people.'}
          </p>
          {hiddenCount > 0 && (
            <Button variant="ghost" size="sm" onClick={() => setHiddenList([])}>
              Show all {hiddenCount}
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={() => setArranging(false)}>
            Done
          </Button>
        </div>
      )}

      {(onlyPerson || selected.size > 0 || (hiddenCount > 0 && !arranging)) && (
        <div className="flex flex-wrap items-center gap-2">
          {hiddenCount > 0 && !arranging && view === 'timeline' && (
            <Button variant="ghost" size="sm" onClick={() => setArranging(true)} aria-label={`${hiddenCount} hidden. Show or change`}>
              <EyeOff /> {hiddenCount} hidden
            </Button>
          )}
          {onlyPerson && (
            <Button variant="secondary" size="sm" onClick={showEveryone} aria-label={`Showing only ${onlyPerson.name}. Show everyone`}>
              <UserRound /> Only {onlyPerson.name} <X />
            </Button>
          )}
          {selected.size > 0 && nextSprint && (
            <Button variant="outline" size="sm" onClick={() => copyForward([...selected])} disabled={edits.copying}>
              <CopyPlus /> Copy {selected.size} to Sprint {nextSprint.number}
            </Button>
          )}
        </div>
      )}

      {/* Sprint numbers: managers see the team rollup and conflicts, everyone else sees their own load */}
      {manager ? (
        <div className="flex items-center gap-x-4 gap-y-1 overflow-x-auto text-xs whitespace-nowrap text-muted-foreground [scrollbar-width:none] sm:flex-wrap" aria-label="Sprint summary">
          {picked && (
            <Button variant="secondary" size="sm" className="h-6 px-2 text-xs" onClick={() => setPicked(null)} aria-label={`Showing ${rangeLabel}. Back to Sprint ${focus?.number}`}>
              {rangeLabel} <X />
            </Button>
          )}
          <span className="inline-flex items-center gap-1.5">
            <span className={cn('font-semibold text-foreground tabular-nums', stats.all.pct > 100 && 'text-div-red')}>{stats.all.pct}%</span> utilized
          </span>
          <span>
            <span className="font-semibold text-foreground tabular-nums">{stats.all.openDays}</span> open days
          </span>
          <span>
            <span className="font-semibold text-foreground tabular-nums">{stats.out}</span> out at least a day
          </span>
          {focusConflicts.length > 0 && (
            <button
              type="button"
              aria-expanded={showConflicts}
              onClick={() => setShowConflicts(!showConflicts)}
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-div-red/30 bg-div-red/5 px-2 py-0.5 font-semibold text-foreground hover:bg-div-red/10"
            >
              <AlertTriangle className="size-3.5 text-div-red" />
              {focusConflicts.length === 1 ? '1 conflict' : `${focusConflicts.length} conflicts`}
              <ChevronDown className={cn('size-3.5 transition-transform', showConflicts && 'rotate-180')} />
            </button>
          )}
        </div>
      ) : (
        myUtil && (
          <p className="text-xs text-muted-foreground">
            You are <span className={cn('font-semibold text-foreground tabular-nums', myUtil.pct > 100 && 'text-div-red')}>{myUtil.pct}%</span> booked {picked ? (picked.start === picked.end ? 'on' : 'for') : 'in'} {rangeLabel}
            {myUtil.daysOff > 0 && `, ${myUtil.daysOff} ${myUtil.daysOff === 1 ? 'day' : 'days'} off`}. Open one of your bookings to ask for a move.
          </p>
        )
      )}

      {manager && showConflicts && focusConflicts.length > 0 && (
        <ul className="flex max-h-28 flex-wrap gap-2 overflow-y-auto" aria-label={`Conflicts in Sprint ${focus?.number}`}>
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
      )}

      </ScheduleHeader>

      <Sheet open={controlsOpen} onOpenChange={setControlsOpen}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-sm">
          <SheetHeader>
            <SheetTitle className="font-display">Filters and view</SheetTitle>
            <SheetDescription className="sr-only">Narrow who shows on the schedule and how it looks.</SheetDescription>
          </SheetHeader>
          <div className="grid gap-5 px-4 pb-6">
            <section className="grid gap-2.5" aria-label="Filters">
              {myScope && myScope.choices.length > 1 && (
                <label className={fieldLabel}>
                  Show
                  <SearchSelect aria-label="Show" value={scope ?? ''} onChange={(e) => setScopePick(e.target.value as ViewScope)} className="w-full">
                    {myScope.choices.map((c) => (
                      <SearchSelectOption key={c} value={c}>
                        {VIEW_SCOPE_MINE[c]}
                      </SearchSelectOption>
                    ))}
                  </SearchSelect>
                </label>
              )}
              <label className={fieldLabel}>
                Team
                <SearchSelect aria-label="Team" value={teamId} onChange={(e) => setTeamId(e.target.value)} className="w-full">
                  <SearchSelectOption value="">All teams</SearchSelectOption>
                  {board?.teams.map((t) => (
                    <SearchSelectOption key={t.id} value={t.id}>
                      {t.name}
                    </SearchSelectOption>
                  ))}
                  <SearchSelectOption value={OTHER}>Not on a team</SearchSelectOption>
                </SearchSelect>
              </label>
              <label className={fieldLabel}>
                Project
                <SearchSelect aria-label="Project" value={projectId} onChange={(e) => setProjectId(e.target.value)} className="w-full">
                  <SearchSelectOption value="">All projects</SearchSelectOption>
                  {board?.projects.map((p) => (
                    <SearchSelectOption key={p.id} value={p.id}>
                      {projectOptionLabel(p)}
                    </SearchSelectOption>
                  ))}
                </SearchSelect>
              </label>
              <label className={fieldLabel}>
                Work type
                <SearchSelect aria-label="Work type" value={workType} onChange={(e) => setWorkType(e.target.value as WorkType | '')} className="w-full">
                  <SearchSelectOption value="">All work types</SearchSelectOption>
                  {WORK_TYPES.map((w) => (
                    <SearchSelectOption key={w} value={w}>
                      {w}
                    </SearchSelectOption>
                  ))}
                </SearchSelect>
              </label>
              <div className="flex flex-wrap gap-2">
                <Button variant={conflictsOnly ? 'secondary' : 'outline'} size="sm" aria-pressed={conflictsOnly} onClick={() => setConflictsOnly(!conflictsOnly)}>
                  <AlertTriangle /> Conflicts only
                </Button>
                {filtersOn && (
                  <Button variant="ghost" size="sm" onClick={clearFilters}>
                    <X /> Clear
                  </Button>
                )}
              </div>
            </section>

            {view === 'timeline' && (
              <section className="grid gap-2.5" aria-label="Timeline view">
                <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Timeline</h3>
                <Segmented
                  label="Row height"
                  value={ROW_SIZES.find((r) => r.lanePx === lanePx)?.key ?? ''}
                  onChange={(key) => setLanePx(ROW_SIZES.find((r) => r.key === key)?.lanePx ?? 32)}
                  options={ROW_SIZES.map((r) => ({ value: r.key, label: r.label }))}
                />
                <Segmented
                  label="Color bars by"
                  value={colorBy}
                  onChange={setColorBy}
                  options={[
                    { value: 'plain', label: 'One color' },
                    { value: 'project', label: 'By project' },
                    { value: 'workType', label: 'By work type' },
                  ]}
                />
                <div className="grid grid-cols-1 gap-1.5 text-xs" aria-label="Legend">
                  {legend.map((l) => (
                    <span key={l.key} className="inline-flex min-w-0 items-center gap-1.5" title={l.title}>
                      <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: l.color }} />
                      <span className="shrink-0">{l.label}</span>
                      {l.title !== l.label && <span className="truncate text-muted-foreground">{l.title}</span>}
                    </span>
                  ))}
                  <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                    <span className="h-2.5 w-4 rounded-sm border border-dashed border-muted-foreground/50" /> PTO
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                    <span className="h-2.5 w-4 rounded-sm border border-l-2 border-muted-foreground/40 border-l-muted-foreground bg-muted" /> Holiday, click for details
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                    <span className="h-2.5 w-4 rounded-full ring-2 ring-div-red" /> Conflict
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">
                  Drag any sprint line left or right to zoom, or hold Ctrl and scroll.
                  {manager && ' Drag a bar to move it, or press and hold it on a phone. Drag an edge to change dates. Click an open day to add work.'}
                  {!manager && ' Tap an open day on your row to add time off.'}
                </p>
              </section>
            )}
          </div>
        </SheetContent>
      </Sheet>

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
          nameLabel={rangeLabel ? `Engineer · ${rangeLabel}` : 'Engineer'}
          ariaLabel="Team schedule timeline"
          onPick={pick}
          onOpenPerson={setPersonOpen}
          rowSize={lanePx}
          onRowZoom={setLanePx}
          arrange={arrange}
          picked={picked ?? (focus ? { start: focus.start, end: focus.end, sprint: focus.start } : null)}
          zoomAnchor={picked ?? chosenSprint ?? null}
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
        onCreate={(d, plan) =>
          (plan ? edits.insert(d, plan).then((c) => c.created[0].id) : edits.book(d).then((r) => r.assignment.id)).then(
            (id) => setSheet({ kind: 'view', id }),
            () => undefined,
          )
        }
        onSplit={(a, day) => edits.split(a, day).catch(() => undefined)}
        onInsertAt={(a, day) => insertAt(a.userId, day, a)}
        onDuplicate={(a) => edits.duplicate(a).catch(() => undefined)}
        onDelete={(id) => edits.unbook(id).then(() => setSheet(null), () => undefined)}
        onCopyForward={(id) => copyForward([id])}
        canEdit={canEdit}
        onPatch={(a, p) => edits.patch(a, p)}
        canEditProgress={(a) => a.userId === me?.id}
        canAskMove={canAskMove}
      />
      {view === 'timeline' && (
        <BoardMenu
          board={board}
          manager={manager}
          canEdit={canEdit}
          edits={edits}
          openId={openId}
          onOpen={(id) => setSheet({ kind: 'view', id })}
          onNew={(userId, day) => create(board?.people.find((p) => p.id === userId), day)}
          onInsert={insertAt}
        />
      )}
      <PersonSheet
        person={personOpen ? (people.find((p) => p.id === personOpen) ?? null) : null}
        board={board}
        util={personOpen ? util.get(personOpen) : undefined}
        rangeLabel={rangeLabel}
        today={today}
        canAddTimeOff={!!personOpen && (canEdit(personOpen) || personOpen === me?.id)}
        isAdmin={me?.appRole === 'admin'}
        onClose={() => setPersonOpen(null)}
        onOpenBooking={(id) => {
          setPersonOpen(null)
          setSheet({ kind: 'view', id })
        }}
        onAddTimeOff={(userId) => {
          setPersonOpen(null)
          setTimeOff({ userId, start: today })
        }}
      />
      <TimeOffDialog draft={timeOff} people={timeOffPeople} onClose={() => setTimeOff(null)} />
    </div>
  )
}

/** Puts the items shown, in their new order, back into the full list in the places they held */
export function fillSlots(all: string[], shown: string[]): string[] {
  const set = new Set(shown)
  const queue = [...shown]
  return all.map((id) => (set.has(id) ? (queue.shift() ?? id) : id))
}
