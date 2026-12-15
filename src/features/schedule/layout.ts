import { addDays, differenceInCalendarDays, parseISO } from 'date-fns'
import { isoDate } from '@/lib/dates'
import type { ISODate, Region, WorkType } from '@/data/types'

/** Default width of one day on the timeline. The zoom control changes it. */
export const DAY_PX = 30
export const LANE_PX = 24
export const LANE_GAP = 4
export const ROW_PAD = 6

export const REGION_ORDER: Region[] = ['Faith & Performance', 'Media & Entertainment', 'Corporate', 'GCC India']

// ---------- Zoom ----------

export const MIN_DAY_PX = 1
/** Zoom in as far as anyone wants: at the top a single day is wider than most screens */
export const MAX_DAY_PX = 2400

/**
 * Named zoom levels, by how many days fill the visible timeline: Day shows a
 * week, Week about 2.5 weeks, Sprint about 4 weeks and Month about 8 weeks.
 * Each is worked out from the width on screen, so a phone, a laptop and a wide
 * monitor show the same span. dayPx is the width on a typical
 * laptop, used when there is no width yet.
 * Dragging the divider or a sprint line moves smoothly between them.
 */
export const ZOOM_SCALES = [
  { key: 'day', label: 'Day', days: 7, dayPx: 120 },
  { key: 'week', label: 'Week', days: 18, dayPx: 48 },
  { key: 'sprint', label: 'Sprint', days: 28, dayPx: 30 },
  { key: 'month', label: 'Month', days: 56, dayPx: 15 },
] as const
export type ZoomKey = (typeof ZOOM_SCALES)[number]['key']

export const clampDayPx = (px: number) => Math.min(MAX_DAY_PX, Math.max(MIN_DAY_PX, Math.round(px * 10) / 10))

/** The day width for a named zoom level, given the timeline width on screen (names column left out) */
export function scaleDayPx(key: ZoomKey, viewWidth?: number) {
  const s = ZOOM_SCALES.find((z) => z.key === key)!
  return viewWidth && viewWidth > 0 ? clampDayPx(viewWidth / s.days) : s.dayPx
}

/** Width of the timeline on screen, without the names column. 0 before layout (and in tests). */
export function viewWidthOf(el: HTMLElement | null) {
  if (!el) return 0
  const nameW = el.querySelector<HTMLElement>('[data-name-col]')?.offsetWidth ?? 0
  return Math.max(0, el.clientWidth - nameW)
}

/** The named scale closest to a day width, compared on a log scale so each step feels even. */
export function nearestScale(dayPx: number, viewWidth?: number) {
  const gap = (s: (typeof ZOOM_SCALES)[number]) => Math.abs(Math.log(scaleDayPx(s.key, viewWidth) / dayPx))
  return ZOOM_SCALES.reduce((best, s) => (gap(s) < gap(best) ? s : best))
}

/**
 * Divider drag to zoom: every 120px of drag doubles or halves the day width.
 * Drag right to zoom in (wider days), left to zoom out (tighter).
 */
export function zoomFromDrag(startPx: number, dx: number) {
  return clampDayPx(startPx * 2 ** (dx / 120))
}

/**
 * How a day is labeled in the header at a given day width, widening as there is room:
 * 14, then M 14, Mon 14, Monday 14, Monday, Dec 14 and Monday, December 14.
 * Widths fit the longest name (Wednesday) at the header text size.
 */
export function dayLabelFormat(dayPx: number) {
  if (dayPx >= 200) return 'EEEE, MMMM d'
  if (dayPx >= 150) return 'EEEE, MMM d'
  if (dayPx >= 110) return 'EEEE d'
  if (dayPx >= 64) return 'EEE d'
  if (dayPx >= 40) return 'EEEEE d'
  return 'd'
}

/**
 * The day (fractional, from the board start) that stays put on screen while zooming.
 * The picked day, week or sprint wins when any of it is on screen, then today,
 * then the middle of what is showing.
 */
export function zoomAnchorDay({
  boardStart,
  dayPx,
  scrollLeft,
  viewWidth,
  selection,
  today,
}: {
  boardStart: ISODate
  dayPx: number
  scrollLeft: number
  viewWidth: number
  selection?: { start: ISODate; end: ISODate } | null
  today?: ISODate
}) {
  const from = scrollLeft / dayPx
  const to = (scrollLeft + viewWidth) / dayPx
  if (selection) {
    const a = dayOffset(boardStart, selection.start)
    const b = dayOffset(boardStart, selection.end) + 1
    if (a < to && b > from) return (Math.max(a, from) + Math.min(b, to)) / 2
  }
  if (today) {
    const t = dayOffset(boardStart, today) + 0.5
    if (t >= from && t <= to) return t
  }
  return (from + to) / 2
}

/**
 * Days of lead-in to the left of a date that is jumped to or zoomed to, so the
 * picked day or sprint sits near the left edge with a little context before it.
 * Two days on a wide screen, one on a phone, and never more than a fifth of
 * what is showing (the Day view on a laptop shows a week, so one day there).
 */
export function leadDays(dayPx: number, viewWidth?: number) {
  if (!viewWidth || viewWidth <= 0) return 2
  const base = viewWidth < 520 ? 1 : 2
  return Math.max(0, Math.min(base, Math.floor(viewWidth / Math.max(dayPx, 1) / 5)))
}

/** Scroll position that puts a day (whole days from the board start) at the left edge, after the lead-in. */
export function leftAlignedScroll(day: number, dayPx: number, viewWidth?: number) {
  return Math.max(0, Math.round((day - leadDays(dayPx, viewWidth)) * dayPx))
}

/**
 * The day (whole days from the board start) a zoom preset lines up at the left
 * edge: the start of the picked day, week or sprint when any of it is on screen,
 * then today when it is on screen, else the day already near the left edge.
 */
export function zoomLeftDay({
  boardStart,
  dayPx,
  scrollLeft,
  viewWidth,
  selection,
  today,
}: {
  boardStart: ISODate
  dayPx: number
  scrollLeft: number
  viewWidth: number
  selection?: { start: ISODate; end: ISODate } | null
  today?: ISODate
}) {
  const from = scrollLeft / dayPx
  const to = (scrollLeft + viewWidth) / dayPx
  if (selection) {
    const a = dayOffset(boardStart, selection.start)
    const b = dayOffset(boardStart, selection.end) + 1
    if (a < to && b > from) return a
  }
  if (today) {
    const t = dayOffset(boardStart, today)
    if (t + 1 > from && t < to) return t
  }
  return Math.round(from + leadDays(dayPx, viewWidth))
}

/** What the header shows at a day width. */
export function headerMode(dayPx: number): { top: 'sprints' | 'months'; bottom: 'days' | 'weeks' | 'sprints' } {
  if (dayPx >= 22) return { top: 'sprints', bottom: 'days' }
  if (dayPx >= 6) return { top: 'sprints', bottom: 'weeks' }
  return { top: 'months', bottom: 'sprints' }
}

/**
 * Work type colors for "color by work type". Each group of work shares a hue
 * (design blues, documentation violets, field greens, internal grays) and all
 * stay clear of the status colors so a bar never reads as a status.
 */
export const WORK_TYPE_COLOR: Record<WorkType, string> = {
  'CD DI': '#0762C8',
  'FP DI': '#2F6FB0',
  'CD IFC': '#0089C9',
  'FP IFC': '#3B8FD0',
  'BOM Review': '#3451B2',
  'Change Order': '#4F5FC4',
  Redlines: '#7A4EAB',
  'As Built': '#5B4FC7',
  'ETC Updates': '#8460BF',
  'Site Visit': '#3D8B5A',
  'On Site': '#0E7C86',
  Commissioning: '#0A6B5E',
  'Punch List': '#4E7F3A',
  Programming: '#2E7D9A',
  Training: '#6B7A99',
  Support: '#8A6D3B',
  'Sales Support': '#5E6B7D',
  // Drawn as a hatched time off block; this only shows in legends and chips
  'No Travel': '#7C8494',
}

export function dayOffset(boardStart: ISODate, date: ISODate) {
  return differenceInCalendarDays(parseISO(date), parseISO(boardStart))
}

/** Pixel span of a date range on the board, clipped to the board. Inclusive end. */
export function spanPx(boardStart: ISODate, boardDays: number, start: ISODate, end: ISODate, dayPx = DAY_PX) {
  const from = Math.max(0, dayOffset(boardStart, start))
  const to = Math.min(boardDays, dayOffset(boardStart, end) + 1)
  return { left: from * dayPx, width: Math.max(0, to - from) * dayPx }
}

/**
 * Pixel span of a sprint's header cell, up to the next sprint's start (14 days for the last),
 * clipped to the board so a sprint that began before the board never spills over the next one.
 */
export function sprintSpan(boardStart: ISODate, boardDays: number, sprintStart: ISODate, nextStart: ISODate | undefined, dayPx = DAY_PX) {
  const from = Math.max(0, dayOffset(boardStart, sprintStart))
  const to = Math.min(boardDays, nextStart ? dayOffset(boardStart, nextStart) : dayOffset(boardStart, sprintStart) + 14)
  return { left: from * dayPx, width: Math.max(0, to - from) * dayPx }
}

/**
 * Stack overlapping items into lanes, first fit, in start order.
 * Returns the lane for each id and how many lanes the row needs.
 */
export function packLanes<T extends { id: string; start: ISODate; end: ISODate }>(items: T[]) {
  const sorted = [...items].sort((a, b) => a.start.localeCompare(b.start) || b.end.localeCompare(a.end))
  const laneEnds: ISODate[] = []
  const lanes = new Map<string, number>()
  for (const item of sorted) {
    let lane = laneEnds.findIndex((end) => end < item.start)
    if (lane === -1) lane = laneEnds.length
    laneEnds[lane] = item.end
    lanes.set(item.id, lane)
  }
  return { lanes, count: Math.max(1, laneEnds.length) }
}

/** A stretch of days on the board, inclusive. */
export interface DayRange {
  start: ISODate
  end: ISODate
}

const touches = (a: DayRange, b: DayRange) => a.start <= b.end && b.start <= a.end

/**
 * Lanes for only what is on screen, so a row is as tall as the work in view:
 * three stacked tasks in sprint 1 do not make the row tall in sprint 24.
 *
 * - `view` is the settled window (what was on screen once scrolling stopped).
 *   Bars in it are packed from scratch, and only they set the lane count.
 * - `live` is what is on screen right now while scrolling. Bars coming into
 *   view fit around the settled ones and add a lane only when they must, so
 *   nothing jumps while the board moves; the row grows at once and shrinks
 *   once scrolling settles.
 * - Bars off screen take a free lane inside the row, or the last lane.
 *
 * With no view (width not known yet, tests) it packs the whole board.
 */
export function packLanesInView<T extends { id: string; start: ISODate; end: ISODate }>(items: T[], view?: DayRange | null, live?: DayRange | null) {
  if (!view) return packLanes(items)
  const inView = items.filter((i) => touches(i, view))
  const { lanes } = packLanes(inView)
  let count = inView.length ? Math.max(...lanes.values()) + 1 : 0
  const placed: T[] = [...inView]
  const fit = (item: T) => {
    for (let lane = 0; lane < count; lane++) {
      if (!placed.some((p) => lanes.get(p.id) === lane && touches(p, item))) return lane
    }
    return -1
  }
  const rest = items.filter((i) => !lanes.has(i.id)).sort((a, b) => a.start.localeCompare(b.start) || b.end.localeCompare(a.end))
  for (const item of rest) {
    if (!live || !touches(item, live)) continue
    let lane = fit(item)
    if (lane === -1) lane = count++
    lanes.set(item.id, lane)
    placed.push(item)
  }
  for (const item of rest) {
    if (lanes.has(item.id)) continue
    const lane = fit(item)
    lanes.set(item.id, lane === -1 ? Math.max(0, count - 1) : lane)
    if (lane !== -1) placed.push(item)
  }
  return { lanes, count: Math.max(1, count) }
}

/**
 * The days a stretch of the board covers, padded a little each side so a bar
 * just past the edge is already in place when it scrolls in.
 */
export function viewDays(boardStart: ISODate, boardDays: number, scrollLeft: number, viewWidth: number, dayPx: number, padPx = 120): DayRange {
  const from = Math.max(0, Math.floor((scrollLeft - padPx) / dayPx))
  const to = Math.min(boardDays - 1, Math.ceil((scrollLeft + viewWidth + padPx) / dayPx))
  const at = (d: number) => isoDate(addDays(parseISO(boardStart), d))
  return { start: at(from), end: at(Math.max(from, to)) }
}

/**
 * The first lane where a range fits without covering another bar, for the
 * preview of a bar carried in from another row. 0 when every lane is busy.
 */
export function freeLane(items: { id: string; start: ISODate; end: ISODate }[], lanes: Map<string, number>, range: { start: ISODate; end: ISODate }) {
  const count = Math.max(1, ...[...lanes.values()].map((l) => l + 1))
  for (let lane = 0; lane < count; lane++) {
    if (!items.some((i) => lanes.get(i.id) === lane && i.start <= range.end && range.start <= i.end)) return lane
  }
  return 0
}

export function rowHeight(lanes: number, lanePx = LANE_PX) {
  return ROW_PAD * 2 + lanes * lanePx + (lanes - 1) * LANE_GAP
}

/** Row height on the timeline: the vertical zoom. Bigger rows get bigger text. */
export type RowSize = 'compact' | 'comfortable' | 'large'
export const ROW_SIZES: { key: RowSize; label: string; lanePx: number; textPx: number }[] = [
  { key: 'compact', label: 'Compact', lanePx: 24, textPx: 12 },
  { key: 'comfortable', label: 'Comfortable', lanePx: 32, textPx: 14 },
  { key: 'large', label: 'Large', lanePx: 40, textPx: 16 },
]
export const LANE_MIN = 20
export const LANE_MAX = 56
export const clampLanePx = (px: number) => Math.round(Math.min(LANE_MAX, Math.max(LANE_MIN, px)))
/** Bar height and text size for a preset or a dragged bar height. Text grows with the bar: 24 to 12px, 32 to 14px, 40 to 16px. */
export function rowSizeOf(size: RowSize | number | undefined): { lanePx: number; textPx: number } {
  if (typeof size === 'number') {
    const lanePx = clampLanePx(size)
    return { lanePx, textPx: Math.round(lanePx / 4 + 6) }
  }
  return ROW_SIZES.find((r) => r.key === size) ?? ROW_SIZES[1]
}

/**
 * Width of the names column on a tablet or bigger screen, in px: grows with
 * the row text so bigger names and titles still fit. The page caps it to a
 * share of the screen (see Timeline), so a laptop keeps room for the bars.
 */
export function nameColumnPx(textPx: number): number {
  return Math.round(textPx * 20 + 40)
}

/** Very dark bar colors (navy and the like) get lifted so they read on the dark theme too */
export function readableBarColor(color: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(color)
  if (!m) return color
  const n = parseInt(m[1], 16)
  const lin = (c: number) => {
    const v = c / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  const lum = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255)
  return lum < 0.06 ? `color-mix(in oklab, ${color} 62%, white)` : color
}

/**
 * The scroll bar under the timeline: where its thumb sits and how wide it is, as
 * fractions of the track, for a board `total` px wide showing `viewWidth` px.
 */
export function scrollThumb(scrollLeft: number, viewWidth: number, total: number): { left: number; width: number } {
  if (total <= 0 || viewWidth <= 0 || viewWidth >= total) return { left: 0, width: 1 }
  const width = viewWidth / total
  const left = Math.min(1 - width, Math.max(0, scrollLeft / total))
  return { left, width }
}

/** The board scroll that puts the thumb's left edge at `x` px along a track `trackWidth` px wide. */
export function scrollAtTrackX(x: number, trackWidth: number, viewWidth: number, total: number) {
  if (trackWidth <= 0 || total <= 0) return 0
  return Math.round(Math.min(Math.max(0, total - viewWidth), Math.max(0, (x / trackWidth) * total)))
}
