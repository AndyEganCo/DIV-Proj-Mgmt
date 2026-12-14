import { addDays, eachMonthOfInterval, parseISO } from 'date-fns'
import { AlertTriangle, ChevronDown, Eye, EyeOff, GripVertical, MapPin, Plus } from 'lucide-react'
import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { UserAvatar } from '@/components/UserAvatar'
import { resizeRange, shiftRange } from '@/data/api'
import type { ISODate, Sprint, User } from '@/data/types'
import { formatDate, isoDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import {
  clampDayPx,
  dayOffset,
  headerMode,
  LANE_GAP,
  nearestScale,
  viewWidthOf,
  packLanesInView,
  viewDays,
  type DayRange,
  freeLane,
  ROW_PAD,
  readableBarColor,
  rowHeight,
  nameColumnPx,
  rowSizeOf,
  clampLanePx,
  spanPx,
  zoomFromDrag,
  zoomAnchorDay,
  sprintSpan,
  dayLabelFormat,
  MIN_DAY_PX,
  MAX_DAY_PX,
  type RowSize,
} from './layout'
import { textWidth } from './holidayTheme'
import { OffBlocks, roomRight } from './OffBlocks'

/**
 * The shared timeline: groups of people, one row each, bars for their work,
 * hatched blocks for time off. The team schedule and the Teams view
 * both draw with it. Every sprint line in the header zooms it like a column
 * edge, and so does the divider beside the Sprint header: drag it
 * right for wider days, left for tighter. Ctrl or Cmd with the wheel, or a
 * trackpad pinch, zooms around the pointer.
 */

export interface TimelineItem {
  id: string
  start: ISODate
  end: ISODate
  label: string
  color: string
  /** 0 to 100, drawn as a thin line inside the bar */
  progress?: number
  /** Under 100 shows as a small chip */
  allocation?: number
  onSite?: boolean
  /** A conflict to call out on the bar */
  flag?: string | null
  /** Dim finished work */
  faded?: boolean
  ariaLabel: string
}

export interface TimelineOff {
  id: string
  start: ISODate
  end: ISODate
  label: string
  /**
   * PTO, Comp, Holiday or NoTravel. They share one band behind the work bars,
   * holidays over PTO over No travel.
   */
  type?: 'PTO' | 'Comp' | 'Holiday' | 'NoTravel'
  /** For holidays: the holiday set and the people here it applies to, for the details popover */
  holiday?: { set: 'US' | 'IN' | null; people: string[] }
  /** Clicking it opens it to change or remove */
  onOpen?: () => void
}

export interface TimelineRow {
  id: string
  user: User
  /** Second line under the name */
  subtitle?: string
  /** Right side of the name column: utilization and the like */
  meta?: ReactNode
  items: TimelineItem[]
  off: TimelineOff[]
  highlight?: boolean
  /** Hidden on my view, shown dimmed while arranging */
  hidden?: boolean
}

export interface TimelineGroup {
  id: string
  title: string
  subtitle?: string
  /** Rollup on the group header */
  badge?: ReactNode
  rows: TimelineRow[]
  /** Can be dragged to another place (not the catch all group) */
  movable?: boolean
}

/** Arrange mode: drag handles to reorder teams and people, an eye button to hide people on my view */
export interface TimelineArrange {
  /** New order of the groups on screen. Leave out when the person may not reorder. */
  onReorderGroups?: (ids: string[]) => void
  /** New order of the rows on screen in one group */
  onReorderRows?: (groupId: string, ids: string[]) => void
  onToggleHidden: (userId: string) => void
}

type ReorderDrag = {
  kind: 'group' | 'row'
  groupId: string
  id: string
  ids: string[]
  to: number
  line: number
}

function moveTo(ids: string[], id: string, to: number) {
  const rest = ids.filter((x) => x !== id)
  rest.splice(Math.max(0, Math.min(to, rest.length)), 0, id)
  return rest
}

export type DragMode = 'move' | 'start' | 'end'

export interface TimelineEditHandlers {
  /**
   * Commit a drag. days is the whole day shift for the bar or the dragged edge.
   * toUserId is set when a moved bar was dropped on another person's row.
   */
  onDrop: (itemId: string, mode: DragMode, days: number, toUserId?: string) => void
  /** Click on an empty day in a row, or press and drag across days. end is set when days were dragged over. */
  onCreate: (userId: string, start: ISODate, end?: ISODate) => void
  /** Live check while dragging. Returns a warning or null. userId is the person it would land on, when not its own. */
  checkRange: (itemId: string, range: { start: ISODate; end: ISODate }, userId?: string) => string | null
  /** Rows whose bars can be dragged. Leave out to allow every row. */
  canDrag?: (userId: string) => boolean
  /** Rows where a click on an empty day calls onCreate. Leave out to allow every row. */
  canCreate?: (userId: string) => boolean
}

interface Geometry {
  start: ISODate
  days: number
  dayPx: number
  today: ISODate
  /** Scroll position of the track, so labels of long bars stay readable */
  viewLeft: number
  /** Bar height and text size, from the row size setting */
  lanePx: number
  textPx: number
  /** Days on screen once scrolling settled: rows size to the bars in it (null packs the whole board) */
  view: DayRange | null
  /** Days on screen right now, so a stack scrolling in grows the row at once */
  live: DayRange | null
  /** Ease row height and bar position changes (off while the row height is dragged) */
  animate: boolean
}

const DRAG_SLOP = 4
/** How long the board has to sit still before rows shrink to what is on screen */
export const SETTLE_MS = 250
/** On touch screens a bar has to be held this long before it moves, so a swipe scrolls the board instead */
export const HOLD_MS = 400

/** Hard edge between the names column and the timeline: a solid line plus a soft shadow the bars slide under */
const NAME_EDGE = 'border-r border-r-foreground/35 shadow-[5px_0_6px_-4px_rgb(0_0_0/0.28)]'

/** Week lines and shaded weekends at day and week scales, nothing at month scale. */
function trackBackground(start: ISODate, dayPx: number): CSSProperties {
  if (dayPx < 6) return {}
  const week = dayPx * 7
  // The board starts on a Monday, so Saturday is day 5
  const offset = (((dayOffset('2026-01-05', start) % 7) + 7) % 7) * dayPx
  const dayLines = dayPx >= 22 ? `, linear-gradient(to right, color-mix(in oklab, var(--border) 30%, transparent) 1px, transparent 1px)` : ''
  return {
    backgroundImage: `linear-gradient(to right, color-mix(in oklab, var(--border) 75%, transparent) 1px, transparent 1px), linear-gradient(to right, transparent ${5 * dayPx}px, var(--schedule-weekend) ${5 * dayPx}px)${dayLines}`,
    backgroundSize: `${week}px 100%, ${week}px 100%${dayPx >= 22 ? `, ${dayPx}px 100%` : ''}`,
    backgroundPosition: `-${offset}px 0`,
  }
}

/** Only the Saturday and Sunday bands, for team header rows so the weekend columns run unbroken */
function weekendBackground(start: ISODate, dayPx: number): CSSProperties {
  if (dayPx < 6) return {}
  const offset = (((dayOffset('2026-01-05', start) % 7) + 7) % 7) * dayPx
  return {
    backgroundImage: `linear-gradient(to right, transparent ${5 * dayPx}px, var(--schedule-weekend) ${5 * dayPx}px)`,
    backgroundSize: `${dayPx * 7}px 100%`,
    backgroundPosition: `-${offset}px 0`,
  }
}

/**
 * Scroll a timeline to a spot over about 300ms. Done by hand because the header
 * and body keep each other in step on every scroll event, which cancels the
 * browser's own smooth scrolling part way.
 */
function glide(el: HTMLElement, to: number) {
  const from = el.scrollLeft
  const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (from === to || reduce || typeof requestAnimationFrame !== 'function') {
    el.scrollLeft = to
    return
  }
  let t0 = -1
  const step = (now: number) => {
    if (t0 < 0) t0 = now
    const t = Math.min(1, Math.max(0, (now - t0) / 300))
    el.scrollLeft = from + (to - from) * (1 - (1 - t) ** 3)
    if (t < 1) requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
}

function dragRange(item: TimelineItem, mode: DragMode, days: number) {
  return mode === 'move' ? shiftRange(item, days) : resizeRange(item, mode, days)
}

interface DragState {
  id: string
  mode: DragMode
  originX: number
  originY: number
  days: number
  moved: boolean
  /** Picked up by press and hold on a touch screen */
  touch?: boolean
  /** The row under the pointer while moving a bar, when it is not the bar's own */
  to?: { rowId: string; userId: string; name: string }
}

/** A bar carried onto another person's row: that row draws where it would land */
export interface CrossDrop {
  rowId: string
  userId: string
  name: string
  item: TimelineItem
  range: { start: ISODate; end: ISODate }
  /** False when the person dragging cannot book work for this person */
  allowed: boolean
  warning: string | null
}

/** The row track under a point on screen, for moving a bar to another person */
function rowAt(x: number, y: number): DragState['to'] | undefined {
  const els = typeof document.elementsFromPoint === 'function' ? document.elementsFromPoint(x, y) : []
  const track = els.find((el): el is HTMLElement => el instanceof HTMLElement && !!el.dataset.dropRow)
  if (!track) return undefined
  return { rowId: track.dataset.dropRow!, userId: track.dataset.dropUser!, name: track.dataset.dropName ?? '' }
}

/** While carrying a bar near the top or bottom of the window, scroll so far away rows can be reached */
function edgeScroll(y: number) {
  const edge = 56
  if (y < edge + 56) window.scrollBy(0, -16)
  else if (y > window.innerHeight - edge) window.scrollBy(0, 16)
}

/** Days painted by pressing on an empty day and dragging: a new task across them */
interface PaintState {
  from: number
  to: number
  /** Picked up by press and hold on a touch screen */
  touch?: boolean
}

/** Painted day indexes in order, clamped to the board */
export function paintSpan(from: number, to: number, days: number) {
  const clamp = (d: number) => Math.max(0, Math.min(days - 1, d))
  return { first: clamp(Math.min(from, to)), last: clamp(Math.max(from, to)) }
}

/** The line under a name or team: drag it up or down to change the height of every row */
function RowResizeHandle({ onPointerDown }: { onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => void }) {
  return (
    <div
      aria-hidden
      data-testid="row-resize"
      title="Drag to make rows taller or shorter"
      onPointerDown={onPointerDown}
      className="group/rz absolute inset-x-0 bottom-0 z-20 flex h-1.5 cursor-row-resize items-end touch-none"
    >
      <span className="h-0.5 w-full bg-transparent transition-colors group-hover/rz:bg-div-blue" />
    </div>
  )
}

const Row = memo(function Row({
  row,
  geo,
  onSelect,
  edit,
  onOpenPerson,
  grip,
  hideButton,
  onResizeStart,
  onCrossDrag,
  ghost,
}: {
  row: TimelineRow
  geo: Geometry
  onSelect: (id: string) => void
  edit?: TimelineEditHandlers
  onOpenPerson?: (userId: string) => void
  /** Arrange mode: drag handle and hide button in the name column */
  grip?: ReactNode
  hideButton?: ReactNode
  /** Pointer down on the line under the row: vertical zoom */
  onResizeStart?: (e: ReactPointerEvent<HTMLDivElement>, lanes: number) => void
  /** A bar from this row is over another person's row (null when it is back or dropped) */
  onCrossDrag?: (drop: CrossDrop | null) => void
  /** A bar from another row would land here */
  ghost?: CrossDrop
}) {
  const { dayPx } = geo
  const { lanes, count } = useMemo(() => packLanesInView(row.items, geo.view, geo.live), [row.items, geo.view, geo.live])
  const { lanePx: LANE_PX, textPx } = geo
  const ease = geo.animate && 'transition-[height] duration-200 ease-out motion-reduce:transition-none'
  const height = rowHeight(count, LANE_PX)
  // Where each bar sits, for labels that spill right into empty space
  const barSpans = useMemo(
    () => row.items.map((i) => ({ id: i.id, lane: lanes.get(i.id) ?? 0, ...spanPx(geo.start, geo.days, i.start, i.end, dayPx) })).filter((b) => b.width > 0),
    [row.items, lanes, geo.start, geo.days, dayPx],
  )
  const [drag, setDrag] = useState<DragState | null>(null)
  const [hoverDay, setHoverDay] = useState<number | null>(null)
  const [paint, setPaint] = useState<PaintState | null>(null)
  const justDragged = useRef(false)
  const hold = useRef<{
    timer: ReturnType<typeof setTimeout>
    x: number
    y: number
  } | null>(null)
  const dragEdit = edit && (edit.canDrag?.(row.user.id) ?? true) ? edit : undefined
  const createEdit = edit && (edit.canCreate?.(row.user.id) ?? true) ? edit : undefined

  const cancelHold = () => {
    if (hold.current) clearTimeout(hold.current.timer)
    hold.current = null
  }
  useEffect(() => cancelHold, [])

  // While a bar is held on a touch screen, the finger moves the bar, not the page
  const touchDrag = !!drag?.touch || !!paint?.touch
  useEffect(() => {
    if (!touchDrag) return
    const stop = (e: TouchEvent) => e.cancelable && e.preventDefault()
    window.addEventListener('touchmove', stop, { passive: false })
    return () => window.removeEventListener('touchmove', stop)
  }, [touchDrag])

  const dayAt = (e: { clientX: number; currentTarget: Element }) => {
    const rect = e.currentTarget.getBoundingClientRect()
    return Math.floor((e.clientX - rect.left) / dayPx)
  }

  const startDrag = (e: ReactPointerEvent, item: TimelineItem, mode: DragMode) => {
    if (!dragEdit || e.button !== 0) return
    e.stopPropagation()
    if (e.pointerType === 'touch' || e.pointerType === 'pen') {
      // Touch and pen: press and hold to pick the bar up. A quick swipe scrolls.
      cancelHold()
      const target = e.currentTarget as Element
      const { pointerId, clientX: x, clientY: y } = e
      hold.current = {
        x,
        y,
        timer: setTimeout(() => {
          hold.current = null
          try {
            target.setPointerCapture(pointerId)
          } catch {
            // the pointer may already be gone
          }
          navigator.vibrate?.(10)
          setDrag({
            id: item.id,
            mode,
            originX: x,
            originY: y,
            days: 0,
            moved: false,
            touch: true,
          })
        }, HOLD_MS),
      }
      return
    }
    try {
      ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    } catch {
      // test DOMs: the bar still gets its own move events
    }
    setDrag({ id: item.id, mode, originX: e.clientX, originY: e.clientY, days: 0, moved: false })
  }

  /** Can this bar land on that person: the same rights as dragging their own bars */
  const canLand = (userId: string) => edit?.canDrag?.(userId) ?? true

  const onDragMove = (e: ReactPointerEvent) => {
    if (hold.current && Math.hypot(e.clientX - hold.current.x, e.clientY - hold.current.y) > DRAG_SLOP) cancelHold()
    if (!drag) return
    const dx = e.clientX - drag.originX
    const dy = e.clientY - drag.originY
    // A whole bar can also go up or down to another person. Edges only change dates.
    const vertical = drag.mode === 'move'
    const moved = drag.moved || Math.abs(dx) > DRAG_SLOP || (vertical && Math.abs(dy) > DRAG_SLOP)
    const days = Math.round(dx / dayPx)
    let to = drag.to
    if (vertical && moved) {
      edgeScroll(e.clientY)
      const over = rowAt(e.clientX, e.clientY)
      // Over a team header or the column of names: keep the last row so the preview does not flicker
      if (over) to = over.rowId === row.id ? undefined : over
    }
    if (moved === drag.moved && days === drag.days && to?.rowId === drag.to?.rowId) return
    setDrag({ ...drag, moved, days, to })
    const item = row.items.find((a) => a.id === drag.id)
    if (!onCrossDrag || !item) return
    if (!to) return onCrossDrag(null)
    const range = shiftRange(item, days)
    const allowed = canLand(to.userId)
    onCrossDrag({ ...to, item, range, allowed, warning: allowed ? (dragEdit?.checkRange(item.id, range, to.userId) ?? null) : null })
  }

  const endDrag = (item: TimelineItem) => {
    cancelHold()
    if (!drag) return
    onCrossDrag?.(null)
    if (drag.moved || drag.touch) {
      justDragged.current = true
      setTimeout(() => (justDragged.current = false), 0)
      if (drag.moved && drag.to) {
        // Dropped on someone else. Without rights there it snaps back.
        if (canLand(drag.to.userId)) dragEdit?.onDrop(item.id, 'move', drag.days, drag.to.userId)
      } else if (drag.moved && drag.days !== 0) dragEdit?.onDrop(item.id, drag.mode, drag.days)
    }
    setDrag(null)
  }

  const dayISO = (day: number) => isoDate(addDays(parseISO(geo.start), day))

  // Press on an empty day and drag to paint a new task across days. Touch needs a hold first, so a swipe still scrolls.
  const startPaint = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!createEdit || e.button !== 0 || (e.target as Element).closest('button')) return
    const day = dayAt(e)
    if (day < 0 || day >= geo.days) return
    const target = e.currentTarget
    const { pointerId, clientX: x, clientY: y } = e
    if (e.pointerType === 'touch' || e.pointerType === 'pen') {
      cancelHold()
      hold.current = {
        x,
        y,
        timer: setTimeout(() => {
          hold.current = null
          try {
            target.setPointerCapture(pointerId)
          } catch {
            // the pointer may already be gone
          }
          navigator.vibrate?.(10)
          setPaint({ from: day, to: day, touch: true })
        }, HOLD_MS),
      }
      return
    }
    try {
      target.setPointerCapture(pointerId)
    } catch {
      // test DOMs: the track still gets its own move events
    }
    setPaint({ from: day, to: day })
  }

  const movePaint = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (hold.current && Math.hypot(e.clientX - hold.current.x, e.clientY - hold.current.y) > DRAG_SLOP) cancelHold()
    if (!paint) return
    const to = Math.max(0, Math.min(geo.days - 1, dayAt(e)))
    if (to !== paint.to) setPaint({ ...paint, to })
  }

  const endPaint = () => {
    cancelHold()
    if (!paint || !createEdit) return setPaint(null)
    const { first, last } = paintSpan(paint.from, paint.to, geo.days)
    setPaint(null)
    // A plain click on one day is left to onClick. A drag, or a touch hold, creates here.
    if (first === last && !paint.touch) return
    justDragged.current = true
    setTimeout(() => (justDragged.current = false), 0)
    if (first === last) createEdit.onCreate(row.user.id, dayISO(first))
    else createEdit.onCreate(row.user.id, dayISO(first), dayISO(last))
  }

  const painted = paint ? paintSpan(paint.from, paint.to, geo.days) : null
  const showPaint = painted && (painted.last > painted.first || paint?.touch) ? painted : null

  // Carried onto another row: that row draws the preview, this one keeps a dim bar where it was
  const leaving = drag?.moved && drag.to ? drag.id : undefined
  const dragging = drag?.moved && !leaving ? row.items.find((a) => a.id === drag.id) : undefined
  const preview = dragging && drag ? dragRange(dragging, drag.mode, drag.days) : null
  const warning = dragging && preview && dragEdit ? dragEdit.checkRange(dragging.id, preview) : null
  const ghostPos = ghost && spanPx(geo.start, geo.days, ghost.range.start, ghost.range.end, dayPx)
  const ghostTop = ghost ? ROW_PAD + freeLane(row.items, lanes, ghost.range) * (LANE_PX + LANE_GAP) : 0

  return (
    <div className={cn('flex border-b border-foreground/15 last:border-b-0', row.highlight && 'bg-muted/40')} data-testid="schedule-row" data-reorder-row={row.id}>
      <div className={cn(`sticky left-0 z-10 flex w-(--name-w) shrink-0 items-center gap-2.5 ${NAME_EDGE} bg-card px-2 sm:px-3`, ease)} style={{ height }}>
        {grip}
        {onOpenPerson ? (
          <button
            type="button"
            onClick={() => onOpenPerson(row.user.id)}
            aria-label={`Open ${row.user.name}`}
            className={cn(
              '-mx-1 flex min-w-0 flex-1 items-center gap-2.5 rounded-md px-1 py-1 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-div-blue',
              row.hidden && 'opacity-50',
            )}
          >
            <UserAvatar user={row.user} className="size-7" />
            <div className="hidden min-w-0 flex-1 sm:block">
              <div className="truncate font-semibold" style={{ fontSize: Math.max(14, textPx + 1) }}>
                {row.user.name}
              </div>
              {row.subtitle && <div className="truncate text-[13px] text-muted-foreground">{row.subtitle}</div>}
            </div>
          </button>
        ) : (
          <>
            <UserAvatar user={row.user} className="size-7" />
            <div className="hidden min-w-0 flex-1 sm:block">
              <div className="truncate font-semibold" style={{ fontSize: Math.max(14, textPx + 1) }}>
                {row.user.name}
              </div>
              {row.subtitle && <div className="truncate text-[13px] text-muted-foreground">{row.subtitle}</div>}
            </div>
          </>
        )}
        {row.meta && !hideButton && <div className="hidden shrink-0 sm:block">{row.meta}</div>}
        {hideButton}
        {onResizeStart && <RowResizeHandle onPointerDown={(e) => onResizeStart(e, count)} />}
      </div>
      <div
        className={cn('relative isolate shrink-0', ease, createEdit && 'cursor-cell select-none', row.hidden && 'opacity-40', ghost && (ghost.allowed ? 'bg-div-blue/5' : 'bg-div-red/5'))}
        style={{
          ...trackBackground(geo.start, dayPx),
          width: geo.days * dayPx,
          height,
        }}
        data-testid="schedule-track"
        data-drop-row={row.id}
        data-drop-user={row.user.id}
        data-drop-name={row.user.name}
        // Read by BoardMenu: right click and paste find the person and day under the pointer
        data-user-id={row.user.id}
        data-track-start={geo.start}
        data-day-px={dayPx}
        onClick={(e) => {
          if (!createEdit || justDragged.current || (e.target as Element).closest('button')) return
          const day = dayAt(e)
          if (day >= 0 && day < geo.days) createEdit.onCreate(row.user.id, dayISO(day))
        }}
        onPointerDown={startPaint}
        onPointerUp={endPaint}
        onPointerCancel={() => {
          cancelHold()
          setPaint(null)
        }}
        onContextMenu={(e) => {
          if (hold.current || paint?.touch) e.preventDefault()
        }}
        onPointerMove={(e) => {
          movePaint(e)
          if (!createEdit || e.pointerType !== 'mouse' || drag || paint || dayPx < 6) return
          const over = (e.target as Element).closest('button') ? null : dayAt(e)
          if (over !== hoverDay) setHoverDay(over)
        }}
        onPointerLeave={() => setHoverDay(null)}
      >
        <OffBlocks off={row.off} start={geo.start} days={geo.days} dayPx={dayPx} textPx={textPx} height={height} obstacles={barSpans} />
        {showPaint && (
          <>
            <div
              aria-hidden
              data-testid="schedule-paint"
              className="pointer-events-none absolute inset-y-1 z-10 flex items-center justify-center rounded-md border-2 border-dashed border-div-blue bg-div-blue/15 text-div-blue-deep dark:text-div-blue"
              style={{ left: showPaint.first * dayPx + 1, width: (showPaint.last - showPaint.first + 1) * dayPx - 2 }}
            >
              {dayPx >= 12 && <Plus className="size-3.5" />}
            </div>
            <div
              role="status"
              className="pointer-events-none absolute top-0 z-30 -translate-y-full rounded-full bg-div-navy px-2 py-0.5 text-xs font-semibold whitespace-nowrap text-white shadow-md dark:bg-white dark:text-div-navy"
              style={{ left: Math.max(showPaint.first * dayPx + 1, geo.viewLeft + 24) }}
            >
              New task, {formatDate(dayISO(showPaint.first), 'MMM d')}
              {showPaint.last > showPaint.first && <> to {formatDate(dayISO(showPaint.last), 'MMM d')}</>}
            </div>
          </>
        )}
        {hoverDay != null && !drag && !paint && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-1 flex items-center justify-center rounded-md border border-dashed border-div-blue/60 bg-div-blue/10 text-div-blue-deep dark:text-div-blue"
            style={{ left: hoverDay * dayPx, width: dayPx }}
          >
            {dayPx >= 12 && <Plus className="size-3" />}
          </div>
        )}
        {row.items.map((item) => {
          const isDragging = dragging?.id === item.id && preview
          const isLeaving = leaving === item.id
          const span = isDragging ? preview : item
          const { left, width } = spanPx(geo.start, geo.days, span.start, span.end, dayPx)
          if (!width) return null
          const top = ROW_PAD + (lanes.get(item.id) ?? 0) * (LANE_PX + LANE_GAP)
          const roomy = width >= 36
          // Too narrow for its name: show it in the empty space right of the bar, when there is some
          const lane = lanes.get(item.id) ?? 0
          const wants = textWidth(item.label, textPx) + (roomy ? 16 : 0)
          const room =
            !isDragging && !isLeaving && wants > width
              ? roomRight(left + width, barSpans.filter((b) => b.lane === lane && b.id !== item.id), geo.days * dayPx)
              : 0
          const spill = room >= 40 ? Math.min(textWidth(item.label, textPx) + 8, room - 4) : 0
          // Keep the label in view when the bar starts off screen to the left
          const labelShift = Math.max(0, Math.min(geo.viewLeft - left, width - 120))
          return (
            <Fragment key={item.id}>
              {isLeaving && (
                <div
                  aria-hidden
                  className="pointer-events-none absolute rounded-full border-2 border-dashed border-muted-foreground/40"
                  style={{ left, width, top, height: LANE_PX }}
                />
              )}
              {isDragging && (
                <>
                  <div
                    aria-hidden
                    className="pointer-events-none absolute rounded-full border-2 border-dashed border-muted-foreground/40"
                    style={{
                      ...spanPx(geo.start, geo.days, item.start, item.end, dayPx),
                      top,
                      height: LANE_PX,
                    }}
                  />
                  <div
                    role="status"
                    className={cn(
                      'pointer-events-none absolute z-30 -translate-y-full rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap shadow-md',
                      warning ? 'bg-div-red text-white' : 'bg-div-navy text-white dark:bg-white dark:text-div-navy',
                      drag?.mode === 'end' && '-translate-x-full',
                    )}
                    style={{
                      // Above the bar. Dragging the end: right aligned to that edge. Otherwise at the start, kept in view when the bar starts off screen.
                      left: drag?.mode === 'end' ? Math.max(left + width - 1, geo.viewLeft + 160) : Math.max(left + 1, geo.viewLeft + 24),
                      top: Math.max(0, top - 4),
                    }}
                  >
                    {formatDate(span.start, 'MMM d')} to {formatDate(span.end, 'MMM d')}
                    {warning && <span className="font-normal">, {warning.charAt(0).toLowerCase() + warning.slice(1)}</span>}
                  </div>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  if (!justDragged.current) onSelect(item.id)
                }}
                onPointerDown={(e) => startDrag(e, item, 'move')}
                onPointerMove={onDragMove}
                onPointerUp={() => endDrag(item)}
                onPointerCancel={() => {
                  cancelHold()
                  setDrag(null)
                }}
                onContextMenu={(e) => {
                  if (hold.current || drag?.touch) e.preventDefault()
                }}
                data-item-id={item.id}
                aria-label={item.flag ? `${item.ariaLabel}. ${item.flag}` : item.ariaLabel}
                title={item.flag ? `${item.label}\n${item.flag}` : item.label}
                className={cn(
                  'group/bar absolute z-[1] flex items-center gap-1 overflow-hidden rounded-full text-left font-semibold whitespace-nowrap ring-offset-1 ring-offset-card outline-none hover:ring-2 hover:ring-div-blue focus-visible:ring-2 focus-visible:ring-div-blue',
                  roomy ? 'px-2' : 'px-0.5',
                  // Bars glide to a new lane when the row repacks for what is on screen
                  geo.animate ? 'transition-[box-shadow,opacity,top] duration-200 ease-out motion-reduce:transition-[box-shadow,opacity]' : 'transition-[box-shadow,opacity]',
                  dragEdit && 'cursor-grab select-none [-webkit-touch-callout:none] pointer-fine:touch-none',
                  drag?.touch && drag.id === item.id && !drag.moved && 'z-20 shadow-lg ring-2 ring-div-blue',
                  // Finished work: a light tint of its color with dark text, so it stays readable
                  item.faded && !isDragging ? 'text-foreground' : 'text-white',
                  item.flag && 'ring-2 ring-div-red ring-offset-0',
                  isDragging && 'z-20 cursor-grabbing shadow-lg ring-2',
                  isDragging && (warning ? 'ring-div-red' : 'ring-div-blue'),
                  isLeaving && 'opacity-30',
                )}
                style={{
                  left: left + 1,
                  width: Math.max(2, width - 2),
                  top,
                  height: LANE_PX,
                  fontSize: textPx,
                  backgroundColor: item.faded && !isDragging ? `color-mix(in oklab, ${item.color} 28%, var(--card))` : readableBarColor(item.color),
                  boxShadow: item.faded && !isDragging ? `inset 0 0 0 1px color-mix(in oklab, ${item.color} 55%, transparent)` : undefined,
                }}
              >
                {dragEdit &&
                  (['start', 'end'] as const).map((edge) => (
                    <span
                      key={edge}
                      aria-hidden
                      data-edge={edge}
                      onPointerDown={(e) => startDrag(e, item, edge)}
                      className={cn(
                        'absolute inset-y-0 z-[2] w-2 cursor-ew-resize pointer-coarse:w-4 pointer-fine:touch-none',
                        edge === 'start' ? 'left-0' : 'right-0',
                        'after:absolute after:inset-y-1.5 after:w-0.5 after:rounded-full after:bg-white/70 after:opacity-0 after:transition group-hover/bar:after:opacity-100 pointer-coarse:after:opacity-100',
                        edge === 'start' ? 'after:left-1' : 'after:right-1',
                      )}
                    />
                  ))}
                {item.progress != null && item.progress > 0 && item.progress < 100 && (
                  <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 bg-black/20" style={{ width: `${item.progress}%` }} />
                )}
                {roomy && item.flag && <AlertTriangle className="size-3 shrink-0" aria-hidden />}
                {roomy && item.onSite && <MapPin className="size-3 shrink-0" aria-hidden />}
                {roomy && !spill && (
                  <span className="relative truncate" style={labelShift > 0 ? { paddingLeft: labelShift } : undefined}>
                    {item.label}
                  </span>
                )}
                {roomy && item.allocation != null && item.allocation < 100 && width >= 90 && (
                  <span className="ml-auto shrink-0 rounded-full bg-white/25 px-1.5 text-[10px]">{item.allocation}%</span>
                )}
              </button>
              {spill > 0 && (
                <span
                  aria-hidden
                  data-testid="bar-spill-label"
                  className="pointer-events-none absolute z-[1] flex items-center font-medium whitespace-nowrap text-foreground/80"
                  style={{ left: left + width + 4, top, height: LANE_PX, width: spill, fontSize: textPx }}
                >
                  <span className="truncate">{item.label}</span>
                </span>
              )}
            </Fragment>
          )
        })}
        {ghost && ghostPos && ghostPos.width > 0 && (
          <>
            <div
              role="status"
              className={cn(
                'pointer-events-none absolute z-30 -translate-y-full rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap shadow-md',
                !ghost.allowed || ghost.warning ? 'bg-div-red text-white' : 'bg-div-navy text-white dark:bg-white dark:text-div-navy',
              )}
              style={{ left: Math.max(ghostPos.left + 1, geo.viewLeft + 24), top: Math.max(0, ghostTop - 4) }}
            >
              {ghost.allowed ? (
                <>
                  To {ghost.name.split(' ')[0]}, {formatDate(ghost.range.start, 'MMM d')} to {formatDate(ghost.range.end, 'MMM d')}
                  {ghost.warning && <span className="font-normal">, {ghost.warning.charAt(0).toLowerCase() + ghost.warning.slice(1)}</span>}
                </>
              ) : (
                <>You can't move work to {ghost.name}</>
              )}
            </div>
            <div
              aria-hidden
              data-testid="drop-preview"
              className={cn(
                'pointer-events-none absolute z-20 flex items-center overflow-hidden rounded-full px-2 font-semibold whitespace-nowrap text-white shadow-lg ring-2',
                !ghost.allowed || ghost.warning ? 'ring-div-red' : 'ring-div-blue',
                !ghost.allowed && 'opacity-50',
              )}
              style={{
                left: ghostPos.left + 1,
                width: Math.max(2, ghostPos.width - 2),
                top: ghostTop,
                height: LANE_PX,
                fontSize: textPx,
                backgroundColor: readableBarColor(ghost.item.color),
              }}
            >
              {ghostPos.width >= 36 && <span className="truncate">{ghost.item.label}</span>}
            </div>
          </>
        )}
      </div>
    </div>
  )
})

/** A time frame picked in the header: the % next to each name shows capacity for it */
export interface PickedRange {
  start: ISODate
  end: ISODate
  /** Set when a whole sprint was picked */
  sprint?: ISODate
}

/** A header cell. With onPick it is a button that shows capacity for its day, week or sprint. */
function PickCell({
  onPick,
  label,
  className,
  style,
  children,
}: {
  onPick?: () => void
  label: string
  className: string
  style: CSSProperties
  children: ReactNode
}) {
  if (!onPick)
    return (
      <div className={className} style={style}>
        {children}
      </div>
    )
  return (
    <button
      type="button"
      onClick={onPick}
      aria-label={label}
      title={label}
      className={cn(
        className,
        'cursor-pointer hover:bg-accent focus-visible:ring-2 focus-visible:ring-div-blue focus-visible:outline-none focus-visible:ring-inset',
      )}
      style={style}
    >
      {children}
    </button>
  )
}

function Header({
  geo,
  sprints,
  focus,
  nameLabel,
  onZoomDrag,
  onLineDrag,
  onZoomKey,
  zoomLabel,
  dragging,
  onPick,
  picked,
}: {
  geo: Geometry
  sprints: Sprint[]
  focus?: { start: ISODate; end: ISODate } | null
  nameLabel: string
  onPick?: (range: PickedRange) => void
  picked?: PickedRange | null
  onZoomDrag: (e: ReactPointerEvent<HTMLDivElement>) => void
  onLineDrag: (e: ReactPointerEvent<HTMLDivElement>, anchorLeft: number, spanDays: number) => void
  onZoomKey: (e: ReactKeyboardEvent<HTMLDivElement>) => void
  zoomLabel: string
  dragging: boolean
}) {
  const { start, days, dayPx, today } = geo
  const width = days * dayPx
  const mode = headerMode(dayPx)
  const todayIdx = dayOffset(start, today)
  const sprintCells = sprints.map((s, i) => {
    const next = sprints[i + 1]
    const { left, width: w } = sprintSpan(start, days, s.start, next?.start, dayPx)
    const current = s.start <= today && today <= (next ? isoDate(addDays(parseISO(next.start), -1)) : s.end)
    const focused = !!focus && focus.start === s.start
    return { ...s, left, width: w, current, focused }
  })
  const end = isoDate(addDays(parseISO(start), days - 1))
  const months = eachMonthOfInterval({
    start: parseISO(start),
    end: parseISO(end),
  }).map((m) => {
    const ms = isoDate(m)
    const from = Math.max(0, dayOffset(start, ms))
    const nextMonth = isoDate(new Date(m.getFullYear(), m.getMonth() + 1, 1))
    const to = Math.min(days, dayOffset(start, nextMonth))
    return {
      key: ms,
      label: formatDate(ms, dayPx >= 3 ? 'MMMM yyyy' : 'MMM yy'),
      left: from * dayPx,
      width: (to - from) * dayPx,
    }
  })
  const weeks = Array.from({ length: Math.ceil(days / 7) }, (_, i) => isoDate(addDays(parseISO(start), i * 7)))

  const cell = 'absolute inset-y-0 flex items-center overflow-hidden border-l px-1.5 text-sm whitespace-nowrap'

  return (
    <div className="sticky top-0 z-20 border-b bg-card">
      {/* The zoom divider: the line between the names and the timeline */}
      <div className="pointer-events-none sticky left-0 z-40 h-0 w-(--name-w)">
        <div
          role="slider"
          aria-label="Zoom the timeline. Drag right for wider days, left for tighter."
          aria-valuemin={MIN_DAY_PX}
          aria-valuemax={MAX_DAY_PX}
          aria-valuenow={Math.round(dayPx)}
          aria-valuetext={zoomLabel}
          tabIndex={0}
          onPointerDown={onZoomDrag}
          onKeyDown={onZoomKey}
          data-testid="zoom-divider"
          className={cn(
            'group/zoom pointer-events-auto absolute top-0 right-0 flex h-[3.75rem] w-4 translate-x-1/2 cursor-col-resize touch-none items-center justify-center outline-none',
          )}
        >
          <span
            className={cn(
              'h-full w-0.5 bg-border transition-colors group-hover/zoom:bg-div-blue group-focus-visible/zoom:bg-div-blue',
              dragging && 'bg-div-blue',
            )}
          />
          <span
            className={cn(
              'absolute flex h-7 w-3.5 items-center justify-center rounded-full border bg-card text-muted-foreground shadow-sm transition group-hover/zoom:border-div-blue group-hover/zoom:text-div-blue-deep dark:group-hover/zoom:text-div-blue',
              dragging && 'border-div-blue text-div-blue-deep dark:text-div-blue',
            )}
          >
            <GripVertical className="size-3" />
          </span>
          {dragging && (
            <span className="absolute top-full mt-1 rounded-full bg-div-navy px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap text-white shadow-md dark:bg-white dark:text-div-navy">
              {zoomLabel}
            </span>
          )}
        </div>
      </div>
      <div className="flex h-8 border-b">
        <div className={`sticky left-0 z-30 flex w-(--name-w) shrink-0 items-center ${NAME_EDGE} bg-card px-2 text-xs font-semibold text-muted-foreground sm:px-3`}>
          <span className="hidden sm:inline">{mode.top === 'months' ? 'Month' : 'Sprint'}</span>
        </div>
        <div className="relative shrink-0" style={{ width }}>
          {/* Every sprint line is a zoom handle: drag it like a column edge. The sprint to its left stretches or squeezes and the rest follow. */}
          {sprintCells.slice(1).map((s, i) => {
            const prev = sprintCells[i]
            return (
              <div
                key={`line-${s.id}`}
                aria-hidden
                title="Drag to zoom"
                data-testid="sprint-line"
                onPointerDown={(e) => onLineDrag(e, prev.left, Math.max(1, (s.left - prev.left) / dayPx))}
                className="group/line absolute top-0 z-20 flex h-[3.75rem] w-3 -translate-x-1/2 cursor-col-resize touch-none justify-center"
                style={{ left: s.left }}
              >
                <span className="h-full w-0.5 transition-colors group-hover/line:bg-div-blue" />
              </div>
            )
          })}
          {mode.top === 'sprints'
            ? sprintCells.map((s) => (
                <PickCell
                  key={s.id}
                  onPick={onPick && (() => onPick({ start: s.start, end: s.end, sprint: s.start }))}
                  label={`Capacity for Sprint ${s.number}`}
                  className={cn(cell, 'overflow-clip border-l-2 border-div-blue/40', s.focused && 'bg-muted')}
                  style={{ left: s.left, width: s.width }}
                >
                  {/* Sticks beside the names so the sprint stays labeled when zoomed in close */}
                  <span className="sticky left-[calc(var(--name-w)+0.375rem)] flex gap-2">
                    <span className={cn('font-display font-bold', s.current ? 'text-div-blue-deep dark:text-div-blue' : 'text-foreground')}>
                      {s.width >= 60 ? `Sprint ${s.number}` : s.number}
                    </span>
                    {s.width >= 170 && (
                      <span className="text-muted-foreground">
                        {formatDate(s.start, 'MMM d')} to {formatDate(s.end, 'MMM d')}
                      </span>
                    )}
                  </span>
                </PickCell>
              ))
            : months.map((m) => (
                <div key={m.key} className={cn(cell, 'font-display font-bold')} style={{ left: m.left, width: m.width }}>
                  {m.width >= 40 ? m.label : ''}
                </div>
              ))}
        </div>
      </div>
      <div className="flex h-7">
        <div className={`sticky left-0 z-30 flex w-(--name-w) shrink-0 items-center ${NAME_EDGE} bg-card px-2 text-xs font-semibold text-muted-foreground sm:px-3`}>
          <span className="hidden truncate sm:inline">{nameLabel}</span>
        </div>
        <div className="relative shrink-0" style={{ width }}>
          {mode.bottom === 'days' &&
            Array.from({ length: days }, (_, i) => {
              const d = isoDate(addDays(parseISO(start), i))
              const weekend = i % 7 >= 5
              const on = !!picked && !picked.sprint && picked.start <= d && d <= picked.end
              return (
                <PickCell
                  key={d}
                  onPick={onPick && (() => onPick({ start: d, end: d }))}
                  label={`Capacity on ${formatDate(d, 'EEEE, MMM d')}`}
                  className={cn(
                    cell,
                    'justify-center px-0 tabular-nums text-muted-foreground',
                    weekend && 'bg-schedule-weekend',
                    d === today && 'font-bold text-div-blue-deep dark:text-div-blue',
                    on && 'bg-div-blue font-bold text-white hover:bg-div-blue dark:text-white',
                  )}
                  style={{ left: i * dayPx, width: dayPx }}
                >
                  {formatDate(d, dayLabelFormat(dayPx))}
                </PickCell>
              )
            })}
          {mode.bottom === 'weeks' &&
            weeks.map((w, i) => {
              const friday = isoDate(addDays(parseISO(w), 4))
              const on = !!picked && !picked.sprint && picked.start === w && picked.end === friday
              return (
                <PickCell
                  key={w}
                  onPick={onPick && (() => onPick({ start: w, end: friday }))}
                  label={`Capacity for the week of ${formatDate(w, 'MMM d')}`}
                  className={cn(cell, 'tabular-nums text-muted-foreground', on && 'bg-div-blue font-bold text-white hover:bg-div-blue dark:text-white')}
                  style={{ left: i * 7 * dayPx, width: 7 * dayPx }}
                >
                  {7 * dayPx >= 44 ? formatDate(w, 'MMM d') : ''}
                </PickCell>
              )
            })}
          {mode.bottom === 'sprints' &&
            sprintCells.map((s) => (
              <PickCell
                key={s.id}
                onPick={onPick && (() => onPick({ start: s.start, end: s.end, sprint: s.start }))}
                label={`Capacity for Sprint ${s.number}`}
                className={cn(cell, 'border-div-blue/30 text-muted-foreground', s.current && 'font-bold text-div-blue-deep dark:text-div-blue')}
                style={{ left: s.left, width: s.width }}
              >
                {s.width >= 22 ? s.number : ''}
              </PickCell>
            ))}
          {todayIdx >= 0 && todayIdx < days && mode.bottom !== 'days' && (
            <span
              className="absolute bottom-0 z-10 -translate-x-1/2 translate-y-1/2 rounded-full bg-div-blue px-1.5 text-[10px] leading-4 font-bold text-div-navy"
              style={{ left: todayIdx * dayPx + dayPx / 2 }}
            >
              Today
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

export function Timeline({
  start,
  days,
  dayPx,
  onZoom,
  today,
  sprints,
  focus,
  groups,
  collapsed,
  onToggleGroup,
  onSelect,
  edit,
  scrollerRef,
  nameLabel,
  ariaLabel,
  onPick,
  picked,
  onOpenPerson,
  zoomAnchor,
  rowSize,
  onRowZoom,
  arrange,
}: {
  start: ISODate
  days: number
  dayPx: number
  onZoom: (dayPx: number) => void
  today: ISODate
  sprints: Sprint[]
  focus?: { start: ISODate; end: ISODate } | null
  groups: TimelineGroup[]
  collapsed: Set<string>
  onToggleGroup: (id: string) => void
  onSelect: (id: string) => void
  edit?: TimelineEditHandlers
  scrollerRef: RefObject<HTMLDivElement | null>
  nameLabel: string
  ariaLabel: string
  /** Click a day, week or sprint in the header */
  onPick?: (range: PickedRange) => void
  picked?: PickedRange | null
  /** Click a name to open the person */
  onOpenPerson?: (userId: string) => void
  /** The day, week or sprint someone picked: zooming keeps it still on screen (else today) */
  zoomAnchor?: { start: ISODate; end: ISODate } | null
  /** Vertical zoom: bar height and text size */
  rowSize?: RowSize | number
  /** Drag the line under a name or team to make every row taller or shorter */
  onRowZoom?: (lanePx: number) => void
  /** Arrange mode */
  arrange?: TimelineArrange
}) {
  const [viewLeft, setViewLeft] = useState(0)
  /** A bar being moved onto another person's row */
  const [cross, setCross] = useState<CrossDrop | null>(null)
  // The body's scroll before the browser clamps it to a narrower board, for zoom anchoring
  const lastScroll = useRef(0)
  const { lanePx, textPx } = rowSizeOf(rowSize)
  // Width of the bars area, so rows can size to what is on screen
  const [viewWidth, setViewWidth] = useState(0)
  const [rowZooming, setRowZooming] = useState(false)
  const live = useMemo(() => (viewWidth > 0 ? viewDays(start, days, viewLeft, viewWidth, dayPx) : null), [start, days, viewLeft, viewWidth, dayPx])
  // Rows shrink only once scrolling stops, so they do not bob up and down while the board moves
  const [view, setView] = useState<DayRange | null>(live)
  useEffect(() => {
    if (!live) return
    const t = setTimeout(() => setView(live), SETTLE_MS)
    return () => clearTimeout(t)
  }, [live])
  const geo = useMemo<Geometry>(
    // Before the first settle, size to what is on screen now
    () => ({ start, days, dayPx, today, viewLeft, lanePx, textPx, view: live && (view ?? live), live, animate: !rowZooming }),
    [start, days, dayPx, today, viewLeft, lanePx, textPx, view, live, rowZooming],
  )
  // Layout effect: the first paint already knows the view width, so rows start at the right height
  useLayoutEffect(() => {
    const el = scrollerRef.current
    if (!el) return
    let frame = 0
    const onScroll = () => {
      lastScroll.current = el.scrollLeft
      cancelAnimationFrame(frame)
      // Round to a few days so rows only re-render when it matters
      frame = requestAnimationFrame(() => setViewLeft(Math.round(el.scrollLeft / 40) * 40))
    }
    const measure = () => {
      const nameW = (el.querySelector('[data-name-col]') as HTMLElement | null)?.offsetWidth ?? 0
      setViewWidth(Math.max(0, el.clientWidth - nameW))
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    onScroll()
    measure()
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    resize?.observe(el)
    return () => {
      cancelAnimationFrame(frame)
      el.removeEventListener('scroll', onScroll)
      resize?.disconnect()
    }
  }, [scrollerRef])
  // ---------- Arrange: drag handles reorder teams and people ----------
  const listRef = useRef<HTMLDivElement>(null)
  const [reorder, setReorder] = useState<ReorderDrag | null>(null)
  const siblings = (kind: ReorderDrag['kind'], groupId: string) => {
    const box = listRef.current
    if (!box) return []
    const sel = kind === 'group' ? '[data-reorder-group]' : `section[data-group-id="${CSS.escape(groupId)}"] [data-reorder-row]`
    return [...box.querySelectorAll<HTMLElement>(sel)]
  }
  const targetAt = (kind: ReorderDrag['kind'], groupId: string, id: string, y: number) => {
    const box = listRef.current
    const els = siblings(kind, groupId)
    if (!box || !els.length) return null
    const top = box.getBoundingClientRect().top
    const others = els.filter((el) => (kind === 'group' ? el.dataset.reorderGroup : el.dataset.reorderRow) !== id)
    let to = 0
    for (const el of others) {
      const r = el.getBoundingClientRect()
      if (y > r.top + r.height / 2) to++
    }
    const ref = others[to] ?? others[others.length - 1]
    const r = ref?.getBoundingClientRect()
    const line = !r ? 0 : to < others.length ? r.top - top : r.bottom - top
    return { to, line }
  }
  const startReorder = (e: ReactPointerEvent, kind: ReorderDrag['kind'], groupId: string, id: string, ids: string[]) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    try {
      ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    } catch {
      // test DOMs
    }
    const t = targetAt(kind, groupId, id, e.clientY)
    setReorder({
      kind,
      groupId,
      id,
      ids,
      to: t?.to ?? ids.indexOf(id),
      line: t?.line ?? 0,
    })
  }
  const moveReorder = (e: ReactPointerEvent) => {
    if (!reorder) return
    const t = targetAt(reorder.kind, reorder.groupId, reorder.id, e.clientY)
    if (t && (t.to !== reorder.to || t.line !== reorder.line)) setReorder({ ...reorder, ...t })
  }
  const commitReorder = (kind: ReorderDrag['kind'], groupId: string, ids: string[], id: string, to: number) => {
    const next = moveTo(ids, id, to)
    if (next.join() === ids.join()) return
    if (kind === 'group') arrange?.onReorderGroups?.(next)
    else arrange?.onReorderRows?.(groupId, next)
  }
  const endReorder = () => {
    if (!reorder) return
    commitReorder(reorder.kind, reorder.groupId, reorder.ids, reorder.id, reorder.to)
    setReorder(null)
  }
  const gripFor = (kind: ReorderDrag['kind'], groupId: string, id: string, ids: string[], name: string) => (
    <button
      type="button"
      aria-label={`Move ${name}. Drag, or use the up and down arrow keys`}
      title="Drag to reorder"
      className={cn(
        '-ml-1 flex size-7 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-div-blue active:cursor-grabbing',
        reorder?.id === id && 'bg-accent text-foreground',
      )}
      onPointerDown={(e) => startReorder(e, kind, groupId, id, ids)}
      onPointerMove={moveReorder}
      onPointerUp={endReorder}
      onPointerCancel={() => setReorder(null)}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        const i = ids.indexOf(id)
        if (e.key === 'ArrowUp' && i > 0) {
          e.preventDefault()
          commitReorder(kind, groupId, ids, id, i - 1)
        } else if (e.key === 'ArrowDown' && i < ids.length - 1) {
          e.preventDefault()
          commitReorder(kind, groupId, ids, id, i + 1)
        }
      }}
    >
      <GripVertical className="size-4" />
    </button>
  )
  const movableGroups = groups.filter((g) => g.movable).map((g) => g.id)

  const width = days * dayPx
  const todayIdx = dayOffset(start, today)
  const showToday = todayIdx >= 0 && todayIdx < days
  const sprintLines = sprints.map((s) => ({
    id: s.id,
    left: spanPx(start, days, s.start, s.start, dayPx).left,
  }))
  const [zooming, setZooming] = useState(false)
  const scale = nearestScale(dayPx, viewWidthOf(scrollerRef.current))
  const zoomLabel = `${scale.label} view`

  // Keep one date still on screen while zooming: the picked day, week or sprint,
  // else today, else the middle. A dragged sprint line passes its own spot instead.
  // Any change to dayPx is anchored, the Filters presets included.
  const anchor = useRef<{ day: number; x: number } | null>(null)
  const pxRef = useRef(dayPx)
  const anchorRef = useRef(zoomAnchor)
  useLayoutEffect(() => {
    anchorRef.current = zoomAnchor
  }, [zoomAnchor])
  const zoomAround = useCallback(
    (next: number, x?: number) => {
      const el = scrollerRef.current
      const px = clampDayPx(next)
      if (px === pxRef.current) return
      if (el && x !== undefined) anchor.current = { day: (el.scrollLeft + x) / pxRef.current, x }
      onZoom(px)
    },
    [onZoom, scrollerRef],
  )
  useLayoutEffect(() => {
    const prev = pxRef.current
    pxRef.current = dayPx
    const el = scrollerRef.current
    let a = anchor.current
    anchor.current = null
    if (!el || prev === dayPx) return
    if (!a) {
      const nameW = (el.querySelector('[data-name-col]') as HTMLElement | null)?.offsetWidth ?? 0
      const scrollLeft = lastScroll.current
      const viewWidth = Math.max(1, el.clientWidth - nameW)
      const day = zoomAnchorDay({ boardStart: start, dayPx: prev, scrollLeft, viewWidth, selection: anchorRef.current, today })
      a = { day, x: day * prev - scrollLeft }
      // Safety net: never anchor on a spot that is off screen
      if (a.x < 0 || a.x > viewWidth) a.x = viewWidth / 2
    }
    el.scrollLeft = Math.max(0, a.day * dayPx - a.x)
    lastScroll.current = el.scrollLeft
  }, [dayPx, scrollerRef, start, today])

  // Divider drag: every 120px doubles or halves the day width
  const onZoomDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    const target = e.currentTarget
    try {
      target.setPointerCapture(e.pointerId)
    } catch {
      // test DOMs
    }
    const originX = e.clientX
    const from = pxRef.current
    setZooming(true)
    const move = (ev: PointerEvent) => zoomAround(zoomFromDrag(from, ev.clientX - originX))
    const up = () => {
      setZooming(false)
      target.removeEventListener('pointermove', move)
      target.removeEventListener('pointerup', up)
      target.removeEventListener('pointercancel', up)
    }
    target.addEventListener('pointermove', move)
    target.addEventListener('pointerup', up)
    target.addEventListener('pointercancel', up)
  }

  // Sprint line drag: the line follows the pointer, like resizing a column.
  // The start of the sprint to its left stays put on screen.
  const onLineDrag = (e: ReactPointerEvent<HTMLDivElement>, anchorLeft: number, spanDays: number) => {
    if (e.button !== 0) return
    e.preventDefault()
    const el = scrollerRef.current
    const target = e.currentTarget
    try {
      target.setPointerCapture(e.pointerId)
    } catch {
      // test DOMs
    }
    const originX = e.clientX
    const from = pxRef.current
    const anchorX = anchorLeft - (el?.scrollLeft ?? 0)
    setZooming(true)
    const move = (ev: PointerEvent) => zoomAround(from + (ev.clientX - originX) / spanDays, anchorX)
    const up = () => {
      setZooming(false)
      target.removeEventListener('pointermove', move)
      target.removeEventListener('pointerup', up)
      target.removeEventListener('pointercancel', up)
    }
    target.addEventListener('pointermove', move)
    target.addEventListener('pointerup', up)
    target.addEventListener('pointercancel', up)
  }

  const onZoomKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') zoomAround(pxRef.current * 1.25)
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') zoomAround(pxRef.current / 1.25)
    else return
    e.preventDefault()
    e.stopPropagation()
  }

  const startRowZoom = (e: ReactPointerEvent<HTMLDivElement>, lanes: number) => {
    if (!onRowZoom || e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    const target = e.currentTarget
    try {
      target.setPointerCapture(e.pointerId)
    } catch {
      // test DOMs
    }
    const originY = e.clientY
    const from = lanePx
    const per = Math.max(1, lanes)
    const move = (ev: PointerEvent) => onRowZoom(clampLanePx(from + (ev.clientY - originY) / per))
    setRowZooming(true)
    const up = () => {
      setRowZooming(false)
      target.removeEventListener('pointermove', move)
      target.removeEventListener('pointerup', up)
      target.removeEventListener('pointercancel', up)
    }
    target.addEventListener('pointermove', move)
    target.addEventListener('pointerup', up)
    target.addEventListener('pointercancel', up)
  }

  // Clicking a day, week or sprint in the header also scrolls it to the middle of the view, at the same zoom
  const pickAndCenter = onPick
    ? (range: PickedRange) => {
        onPick(range)
        const el = scrollerRef.current
        if (!el) return
        const viewW = viewWidthOf(el)
        const mid = ((dayOffset(start, range.start) + dayOffset(start, range.end) + 1) / 2) * dayPx
        const left = Math.max(0, Math.round(mid - viewW / 2))
        glide(el, left)
      }
    : undefined

  const headRef = useRef<HTMLDivElement>(null)
  const syncing = useRef(false)
  const syncScroll = (from: HTMLDivElement, to: HTMLDivElement | null) => {
    if (!to || syncing.current) return
    if (to.scrollLeft === from.scrollLeft) return
    syncing.current = true
    to.scrollLeft = from.scrollLeft
    requestAnimationFrame(() => (syncing.current = false))
  }
  // Zooming or a jump sets the body's scrollLeft; keep the header in step
  useLayoutEffect(() => {
    const head = headRef.current
    const body = scrollerRef.current
    if (head && body && head.scrollLeft !== body.scrollLeft) head.scrollLeft = body.scrollLeft
  })

  // Ctrl or Cmd and the wheel, and trackpad pinch (which browsers send as ctrl+wheel)
  useEffect(() => {
    const el = scrollerRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      zoomAround(pxRef.current * Math.exp(-e.deltaY / 300))
    }
    const head = headRef.current
    el.addEventListener('wheel', onWheel, { passive: false })
    head?.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      el.removeEventListener('wheel', onWheel)
      head?.removeEventListener('wheel', onWheel)
    }
  }, [scrollerRef, zoomAround])

  return (
    <div
      className={cn(
        // Phones show only the avatar. Bigger screens size the names column to the text, at least 15rem
        // and a fifth of the screen on wide monitors, at most about a third of the screen.
        'relative rounded-xl border bg-card [--name-w:3.25rem] sm:[--name-w:clamp(15rem,max(var(--name-fit),15vw),min(34vw,30rem))]',
        zooming && 'cursor-col-resize select-none',
      )}
      style={{ '--name-fit': `${nameColumnPx(textPx)}px` } as CSSProperties}
      role="region"
      aria-label={ariaLabel}
      tabIndex={0}
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && (e.key === '=' || e.key === '+')) {
          e.preventDefault()
          zoomAround(pxRef.current * 1.4)
        } else if ((e.ctrlKey || e.metaKey) && e.key === '-') {
          e.preventDefault()
          zoomAround(pxRef.current / 1.4)
        }
      }}
    >
      {/* The page is the only vertical scroller. The header sticks under the top bar and the pinned schedule header, and
          follows the body's horizontal scroll; only the body scrolls sideways. */}
      <div
        ref={headRef}
        data-testid="timeline-head"
        className="sticky top-[calc(3.5rem+var(--schedule-top,0px))] z-20 overflow-x-auto overflow-y-hidden rounded-t-xl [scrollbar-width:none] print:static [&::-webkit-scrollbar]:hidden"
        onScroll={(e) => syncScroll(e.currentTarget, scrollerRef.current)}
      >
        <div className="relative" style={{ width: `calc(var(--name-w) + ${width}px)` }}>
          <Header
            geo={geo}
            sprints={sprints}
            focus={focus}
            nameLabel={nameLabel}
            onZoomDrag={onZoomDrag}
            onLineDrag={onLineDrag}
            onZoomKey={onZoomKey}
            zoomLabel={zoomLabel}
            dragging={zooming}
            onPick={pickAndCenter}
            picked={picked}
          />
        </div>
      </div>
      <div ref={scrollerRef} className="overflow-x-auto overflow-y-hidden rounded-b-xl" onScroll={(e) => syncScroll(e.currentTarget, headRef.current)}>
        <div className="relative" style={{ width: `calc(var(--name-w) + ${width}px)` }}>
          <span data-name-col className="pointer-events-none absolute top-0 left-0 h-0 w-(--name-w)" aria-hidden />

          <div className="relative" ref={listRef}>
            {reorder && (
              <div aria-hidden className="pointer-events-none sticky left-0 z-30 h-0 w-(--name-w)">
                <div className="absolute inset-x-1 h-0.5 -translate-y-px rounded-full bg-div-blue" style={{ top: reorder.line }} />
              </div>
            )}
            {groups.map((g) => {
              const isCollapsed = collapsed.has(g.id)
              const rowIds = g.rows.map((r) => r.id)
              const canMoveRows = !!arrange?.onReorderRows && g.movable && g.rows.length > 1
              return (
                <section
                  key={g.id}
                  aria-label={g.title}
                  data-group-id={g.id}
                  {...(g.movable && arrange?.onReorderGroups ? { 'data-reorder-group': g.id } : {})}
                >
                  <div className="relative flex border-t-2 border-b border-t-foreground/35 border-b-foreground/15 bg-muted">
                    {onRowZoom && <RowResizeHandle onPointerDown={(e) => startRowZoom(e, 1)} />}
                    <div
                      aria-hidden
                      className="pointer-events-none absolute inset-y-0 left-(--name-w)"
                      style={{ ...weekendBackground(geo.start, dayPx), width: geo.days * dayPx }}
                    />
                    <div className="sticky left-0 z-10 flex w-max max-w-[100vw] items-center bg-muted pr-2">
                      {arrange?.onReorderGroups && g.movable && movableGroups.length > 1 && (
                        <div className="flex items-center pl-2 sm:pl-3">{gripFor('group', '', g.id, movableGroups, g.title)}</div>
                      )}
                      <button
                        type="button"
                        onClick={() => onToggleGroup(g.id)}
                        aria-expanded={!isCollapsed}
                        className="flex w-max items-center gap-2 px-2 py-1.5 text-left sm:px-3"
                      >
                        <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform', isCollapsed && '-rotate-90')} />
                        <span className="font-display text-base font-bold whitespace-nowrap text-div-navy dark:text-white">{g.title}</span>
                        <span className="hidden text-[13px] whitespace-nowrap text-muted-foreground sm:inline">
                          {g.rows.length} {g.rows.length === 1 ? 'person' : 'people'}
                          {g.subtitle ? ` · ${g.subtitle}` : ''}
                        </span>
                        {g.badge}
                      </button>
                    </div>
                  </div>
                  {!isCollapsed &&
                    g.rows.map((row) => (
                      <Row
                        key={row.id}
                        row={row}
                        geo={geo}
                        onSelect={onSelect}
                        edit={arrange ? undefined : edit}
                        onOpenPerson={onOpenPerson}
                        grip={canMoveRows ? gripFor('row', g.id, row.id, rowIds, row.user.name) : undefined}
                        onResizeStart={onRowZoom ? startRowZoom : undefined}
                        onCrossDrag={edit && !arrange ? setCross : undefined}
                        ghost={cross?.rowId === row.id ? cross : undefined}
                        hideButton={
                          arrange ? (
                            <button
                              type="button"
                              onClick={() => arrange.onToggleHidden(row.user.id)}
                              aria-label={row.hidden ? `Show ${row.user.name}` : `Hide ${row.user.name}`}
                              title={row.hidden ? 'Show on my schedule' : 'Hide on my schedule'}
                              className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-div-blue"
                            >
                              {row.hidden ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                            </button>
                          ) : undefined
                        }
                      />
                    ))}
                </section>
              )
            })}

            <div className="pointer-events-none absolute inset-y-0 right-0" style={{ left: 'var(--name-w)' }} aria-hidden>
              {sprintLines.map((s) => (
                <div key={s.id} className="absolute inset-y-0 w-px bg-div-blue/25" style={{ left: s.left }} />
              ))}
              {focus && <div className="absolute inset-y-0 border-x-2 border-foreground/15" style={spanPx(start, days, focus.start, focus.end, dayPx)} />}
              {picked && !picked.sprint && (
                <div
                  data-testid="picked-range"
                  className="absolute inset-y-0 border-x-2 border-div-blue/70 bg-foreground/[0.04]"
                  style={spanPx(start, days, picked.start, picked.end, dayPx)}
                />
              )}
              {showToday && <div className="absolute inset-y-0 z-[2] w-0.5 bg-div-blue" style={{ left: todayIdx * dayPx + dayPx / 2 - 1 }} />}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
