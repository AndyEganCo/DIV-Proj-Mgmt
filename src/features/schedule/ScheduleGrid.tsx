import { addDays, parseISO } from 'date-fns'
import { MapPin, Plus } from 'lucide-react'
import { Fragment, memo, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type Ref } from 'react'
import { UserAvatar } from '@/components/UserAvatar'
import { resizeRange, shiftRange, type ScheduleBoard, type ScheduledAssignment, type WeekLoad } from '@/data/api'
import type { ISODate, Region, TimeOff, User } from '@/data/types'
import { formatDate, isoDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { DAY_PX, dayOffset, LANE_GAP, LANE_PX, packLanes, ROW_PAD, rowHeight, spanPx, WEEK_PX, WORK_TYPE_COLOR } from './layout'

export type ColorBy = 'project' | 'workType'

export interface PersonRowData {
  person: User
  assignments: ScheduledAssignment[]
  timeOff: (TimeOff & { userId: string })[]
  loads: Record<ISODate, WeekLoad>
}

export interface GroupData {
  region: Region
  rows: PersonRowData[]
}

interface Geometry {
  start: ISODate
  days: number
  weeks: ISODate[]
  today: ISODate
  thisWeek: ISODate
}

/** Week lines and shaded weekends, drawn as one background per row. */
const TRACK_BG: CSSProperties = {
  backgroundImage: `linear-gradient(to right, var(--border) 1px, transparent 1px), linear-gradient(to right, transparent ${5 * DAY_PX}px, color-mix(in oklab, var(--muted) 70%, transparent) ${5 * DAY_PX}px)`,
  backgroundSize: `${WEEK_PX}px 100%`,
}

/** Hatched block for PTO and holidays. */
const OFF_BG: CSSProperties = {
  backgroundImage: 'repeating-linear-gradient(135deg, color-mix(in oklab, var(--muted-foreground) 18%, transparent) 0 4px, transparent 4px 9px)',
  backgroundColor: 'color-mix(in oklab, var(--card) 70%, transparent)',
}

const barColor = (a: ScheduledAssignment, colorBy: ColorBy) => (colorBy === 'project' ? a.project.color : WORK_TYPE_COLOR[a.workType])

function loadText(load: WeekLoad | undefined) {
  if (!load) return null
  if (load.availableDays === 0) return { label: 'Out', className: 'text-muted-foreground' }
  if (load.loadPct === 0)
    return {
      label: 'Free',
      className: 'text-div-blue-deep dark:text-div-blue',
    }
  if (load.loadPct > 100) return { label: `${load.loadPct}%`, className: 'text-div-red font-bold' }
  return { label: `${load.loadPct}%`, className: 'text-muted-foreground' }
}

export type DragMode = 'move' | 'start' | 'end'

export interface BoardEditHandlers {
  /** Commit a drag. days is the whole day shift for the bar or the dragged edge. */
  onDrop: (a: ScheduledAssignment, mode: DragMode, days: number) => void
  /** Click on an empty day in a person's row */
  onCreate: (person: User, day: ISODate) => void
  /** Live over booking check while dragging. Returns a warning or null. */
  checkRange: (a: ScheduledAssignment, range: { start: ISODate; end: ISODate }) => string | null
}

interface DragState {
  id: string
  mode: DragMode
  originX: number
  days: number
  moved: boolean
}

/** Pixels a pointer must travel before a press becomes a drag, so taps still open the sheet. */
const DRAG_SLOP = 4

function dragRange(a: ScheduledAssignment, mode: DragMode, days: number) {
  return mode === 'move' ? shiftRange(a, days) : resizeRange(a, mode, days)
}

const PersonRow = memo(function PersonRow({
  row,
  geo,
  colorBy,
  onSelect,
  edit,
}: {
  row: PersonRowData
  geo: Geometry
  colorBy: ColorBy
  onSelect: (a: ScheduledAssignment) => void
  edit?: BoardEditHandlers
}) {
  const { lanes, count } = packLanes(row.assignments)
  const height = rowHeight(count)
  const load = loadText(row.loads[geo.thisWeek])
  const [drag, setDrag] = useState<DragState | null>(null)
  const [hoverDay, setHoverDay] = useState<number | null>(null)
  const justDragged = useRef(false)

  const dayAt = (e: { clientX: number; currentTarget: Element }) => {
    const rect = e.currentTarget.getBoundingClientRect()
    return Math.floor((e.clientX - rect.left) / DAY_PX)
  }

  const startDrag = (e: ReactPointerEvent, a: ScheduledAssignment, mode: DragMode) => {
    if (!edit || e.button !== 0) return
    e.stopPropagation()
    try {
      ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    } catch {
      // older browsers and test DOMs: the bar still gets its own move events
    }
    setDrag({ id: a.id, mode, originX: e.clientX, days: 0, moved: false })
  }

  const onDragMove = (e: ReactPointerEvent) => {
    if (!drag) return
    const dx = e.clientX - drag.originX
    const moved = drag.moved || Math.abs(dx) > DRAG_SLOP
    const days = Math.round(dx / DAY_PX)
    if (moved !== drag.moved || days !== drag.days) setDrag({ ...drag, moved, days })
  }

  const endDrag = (a: ScheduledAssignment) => {
    if (!drag) return
    if (drag.moved) {
      justDragged.current = true
      setTimeout(() => (justDragged.current = false), 0)
      if (drag.days !== 0) edit?.onDrop(a, drag.mode, drag.days)
    }
    setDrag(null)
  }

  const dragging = drag?.moved ? row.assignments.find((a) => a.id === drag.id) : undefined
  const preview = dragging && drag ? dragRange(dragging, drag.mode, drag.days) : null
  const warning = dragging && preview && edit ? edit.checkRange(dragging, preview) : null

  return (
    <div className="flex border-b last:border-b-0" data-testid="schedule-row">
      <div className="sticky left-0 z-10 flex w-(--name-w) shrink-0 items-center gap-3 border-r bg-card px-2 sm:px-4" style={{ height }}>
        <UserAvatar user={row.person} className="size-8" />
        <div className="hidden min-w-0 flex-1 sm:block">
          <div className="truncate text-sm font-semibold">{row.person.name}</div>
          <div className="truncate text-xs text-muted-foreground">{row.person.title}</div>
        </div>
        {load && (
          <span className={cn('hidden text-xs tabular-nums sm:inline', load.className)} title="Load this week">
            {load.label}
          </span>
        )}
      </div>
      <div
        className={cn('relative shrink-0', edit && 'cursor-cell')}
        style={{ ...TRACK_BG, width: geo.days * DAY_PX, height }}
        data-testid="schedule-track"
        onClick={(e) => {
          if (!edit || (e.target as Element).closest('button')) return
          const day = dayAt(e)
          if (day >= 0 && day < geo.days) edit.onCreate(row.person, isoDate(addDays(parseISO(geo.start), day)))
        }}
        onPointerMove={(e) => {
          if (!edit || e.pointerType !== 'mouse' || drag) return
          const over = (e.target as Element).closest('button') ? null : dayAt(e)
          if (over !== hoverDay) setHoverDay(over)
        }}
        onPointerLeave={() => setHoverDay(null)}
      >
        {row.timeOff.map((t) => {
          const { left, width } = spanPx(geo.start, geo.days, t.start, t.end)
          if (!width) return null
          return (
            <div
              key={t.id}
              title={`${t.label}, ${formatDate(t.start, 'MMM d')}${t.end !== t.start ? ` to ${formatDate(t.end, 'MMM d')}` : ''}`}
              className="absolute inset-y-1 flex items-start overflow-hidden rounded-md border border-dashed border-muted-foreground/30 px-1 pt-0.5"
              style={{ ...OFF_BG, left, width }}
            >
              {width >= 48 && <span className="truncate text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">{t.label}</span>}
            </div>
          )
        })}
        {hoverDay != null && !drag && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-1 flex items-center justify-center rounded-md border border-dashed border-div-blue/60 bg-div-blue/10 text-div-blue-deep dark:text-div-blue"
            style={{ left: hoverDay * DAY_PX, width: DAY_PX }}
          >
            <Plus className="size-3" />
          </div>
        )}
        {geo.weeks.map((w, i) => {
          const l = row.loads[w]
          if (!l || l.loadPct <= 100) return null
          return (
            <div
              key={w}
              title={`Over booked ${l.loadPct}% the week of ${formatDate(w, 'MMM d')}`}
              className="absolute bottom-0 h-1 rounded-full bg-div-red"
              style={{ left: i * WEEK_PX + 2, width: 5 * DAY_PX - 4 }}
            />
          )
        })}
        {row.assignments.map((a) => {
          const isDragging = dragging?.id === a.id && preview
          const span = isDragging ? preview : a
          const { left, width } = spanPx(geo.start, geo.days, span.start, span.end)
          if (!width) return null
          const past = a.end < geo.today
          const top = ROW_PAD + (lanes.get(a.id) ?? 0) * (LANE_PX + LANE_GAP)
          return (
            <Fragment key={a.id}>
              {isDragging && (
                <>
                  <div
                    aria-hidden
                    className="pointer-events-none absolute rounded-full border-2 border-dashed border-muted-foreground/40"
                    style={{ ...spanPx(geo.start, geo.days, a.start, a.end), top, height: LANE_PX }}
                  />
                  <div
                    role="status"
                    className={cn(
                      'pointer-events-none absolute z-30 -translate-y-full rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap shadow-md',
                      warning ? 'bg-div-red text-white' : 'bg-div-navy text-white dark:bg-white dark:text-div-navy',
                    )}
                    style={{ left: left + 1, top: Math.max(0, top - 4) }}
                  >
                    {formatDate(span.start, 'MMM d')} to {formatDate(span.end, 'MMM d')}
                    {warning && <span className="font-normal">, {warning.charAt(0).toLowerCase() + warning.slice(1)}</span>}
                  </div>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  if (!justDragged.current) onSelect(a)
                }}
                onPointerDown={(e) => startDrag(e, a, 'move')}
                onPointerMove={onDragMove}
                onPointerUp={() => endDrag(a)}
                onPointerCancel={() => setDrag(null)}
                aria-label={`${a.title} for ${row.person.name}, ${formatDate(a.start, 'MMM d')} to ${formatDate(a.end, 'MMM d')}`}
                className={cn(
                  'group/bar absolute z-[1] flex items-center gap-1 overflow-hidden rounded-full px-2 text-left text-[11px] font-semibold whitespace-nowrap text-white shadow-sm ring-offset-1 ring-offset-card transition-[box-shadow,opacity] outline-none hover:ring-2 hover:ring-div-blue focus-visible:ring-2 focus-visible:ring-div-blue',
                  edit && 'cursor-grab touch-none select-none',
                  past && !isDragging && 'opacity-50',
                  isDragging && 'z-20 cursor-grabbing shadow-lg ring-2',
                  isDragging && (warning ? 'ring-div-red' : 'ring-div-blue'),
                )}
                style={{ left: left + 1, width: width - 2, top, height: LANE_PX, backgroundColor: barColor(a, colorBy) }}
              >
                {edit &&
                  (['start', 'end'] as const).map((edge) => (
                    <span
                      key={edge}
                      aria-hidden
                      data-edge={edge}
                      onPointerDown={(e) => startDrag(e, a, edge)}
                      className={cn(
                        'absolute inset-y-0 z-[2] w-2.5 cursor-ew-resize touch-none pointer-coarse:w-4',
                        edge === 'start' ? 'left-0' : 'right-0',
                        'after:absolute after:inset-y-1.5 after:w-0.5 after:rounded-full after:bg-white/70 after:opacity-0 after:transition group-hover/bar:after:opacity-100 pointer-coarse:after:opacity-100',
                        edge === 'start' ? 'after:left-1' : 'after:right-1',
                      )}
                    />
                  ))}
                {a.onSite && <MapPin className="size-3 shrink-0" aria-label="On site" />}
                <span className="truncate">
                  {a.project.code} · {a.workType}
                </span>
                {a.allocation < 100 && <span className="ml-auto shrink-0 rounded-full bg-white/25 px-1.5 text-[10px]">{a.allocation}%</span>}
              </button>
            </Fragment>
          )
        })}
      </div>
    </div>
  )
})

export function ScheduleGrid({
  board,
  groups,
  colorBy,
  today,
  thisWeek,
  onSelect,
  scrollerRef,
  edit,
}: {
  board: ScheduleBoard
  groups: GroupData[]
  colorBy: ColorBy
  today: ISODate
  thisWeek: ISODate
  onSelect: (a: ScheduledAssignment) => void
  scrollerRef: Ref<HTMLDivElement>
  edit?: BoardEditHandlers
}) {
  const days = board.weeks.length * 7
  const geo = useMemo<Geometry>(() => ({ start: board.start, days, weeks: board.weeks, today, thisWeek }), [board.start, days, board.weeks, today, thisWeek])
  const trackWidth = days * DAY_PX
  const todayIdx = dayOffset(board.start, today)
  const showToday = todayIdx >= 0 && todayIdx < days
  const sprintSpans = board.sprints.map((s, i) => {
    const next = board.sprints[i + 1]
    const { left } = spanPx(board.start, days, s.start, s.start)
    const width = (next ? dayOffset(s.start, next.start) : 14) * DAY_PX
    const current = s.start <= today && (next ? today < next.start : today <= s.end)
    return { ...s, left, width, current }
  })

  return (
    <div
      ref={scrollerRef}
      className="schedule-board relative max-h-[calc(100dvh-20rem)] min-h-96 overflow-auto rounded-3xl border bg-card [--name-w:3.5rem] sm:[--name-w:16rem]"
      role="region"
      aria-label="People board"
      tabIndex={0}
    >
      <div className="relative" style={{ width: `calc(var(--name-w) + ${trackWidth}px)` }}>
        {/* Header: sprints then weeks */}
        <div className="sticky top-0 z-20 border-b bg-card">
          <div className="flex h-8 border-b">
            <div className="sticky left-0 z-30 flex w-(--name-w) shrink-0 items-center border-r bg-card px-2 text-xs font-semibold text-muted-foreground sm:px-4">
              <span className="hidden sm:inline">Sprint</span>
            </div>
            <div className="relative shrink-0" style={{ width: trackWidth }}>
              {sprintSpans.map((s) => (
                <div
                  key={s.id}
                  className={cn(
                    'absolute inset-y-0 flex items-center gap-2 overflow-hidden border-l-2 border-div-blue/40 px-2 text-xs whitespace-nowrap',
                    s.current && 'bg-div-blue/10',
                  )}
                  style={{ left: s.left, width: s.width }}
                >
                  <span className={cn('font-display font-bold', s.current ? 'text-div-blue-deep dark:text-div-blue' : 'text-foreground')}>
                    Sprint {s.number}
                  </span>
                  <span className="text-muted-foreground">
                    {formatDate(s.start, 'MMM d')} to {formatDate(s.end, 'MMM d')}
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className="flex h-8">
            <div className="sticky left-0 z-30 flex w-(--name-w) shrink-0 items-center border-r bg-card px-2 text-xs font-semibold text-muted-foreground sm:px-4">
              <span className="hidden sm:inline">Engineer · this week</span>
            </div>
            <div className="relative flex shrink-0" style={{ width: trackWidth }}>
              {board.weeks.map((w) => (
                <div
                  key={w}
                  className={cn(
                    'flex shrink-0 items-center border-l px-2 text-xs tabular-nums text-muted-foreground',
                    w === thisWeek && 'bg-div-blue/10 font-semibold text-div-blue-deep dark:text-div-blue',
                  )}
                  style={{ width: WEEK_PX }}
                >
                  {formatDate(w, 'MMM d')}
                </div>
              ))}
              {showToday && (
                <span
                  className="absolute bottom-0 z-10 -translate-x-1/2 translate-y-1/2 rounded-full bg-div-blue px-1.5 text-[10px] leading-4 font-bold text-div-navy"
                  style={{ left: todayIdx * DAY_PX + DAY_PX / 2 }}
                >
                  Today
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="relative">
          {groups.map((g) => (
            <section key={g.region} aria-label={g.region}>
              <div className="flex border-b bg-muted/60">
                <div className="sticky left-0 z-10 w-max px-3 py-1.5 text-xs font-bold tracking-wider text-div-navy uppercase dark:text-white">
                  {g.region} <span className="font-normal text-muted-foreground">· {g.rows.length}</span>
                </div>
              </div>
              {g.rows.map((row) => (
                <PersonRow key={row.person.id} row={row} geo={geo} colorBy={colorBy} onSelect={onSelect} edit={edit} />
              ))}
            </section>
          ))}

          {/* Sprint boundaries and today line */}
          <div className="pointer-events-none absolute inset-y-0 right-0" style={{ left: 'var(--name-w)' }} aria-hidden>
            {sprintSpans.map((s) => (
              <div key={s.id} className="absolute inset-y-0 w-0.5 bg-div-blue/25" style={{ left: s.left }} />
            ))}
            {showToday && <div className="absolute inset-y-0 z-[2] w-0.5 bg-div-blue" style={{ left: todayIdx * DAY_PX + DAY_PX / 2 - 1 }} />}
          </div>
        </div>
      </div>
    </div>
  )
}
