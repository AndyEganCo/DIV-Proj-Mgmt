import { differenceInCalendarDays, parseISO } from 'date-fns'
import type { ISODate, Region, WorkType } from '@/data/types'

/** Default width of one day on the timeline. The zoom control changes it. */
export const DAY_PX = 30
export const LANE_PX = 24
export const LANE_GAP = 4
export const ROW_PAD = 6

export const REGION_ORDER: Region[] = ['Faith & Performance', 'Media & Entertainment', 'Corporate', 'GCC India']

// ---------- Zoom ----------

export const MIN_DAY_PX = 2
export const MAX_DAY_PX = 72

/** Named zoom levels. Dragging the divider moves smoothly between them. */
export const ZOOM_SCALES = [
  { key: 'day', label: 'Day', dayPx: 64 },
  { key: 'week', label: 'Week', dayPx: 30 },
  { key: 'sprint', label: 'Sprint', dayPx: 12 },
  { key: 'month', label: 'Month', dayPx: 4 },
] as const
export type ZoomKey = (typeof ZOOM_SCALES)[number]['key']

export const clampDayPx = (px: number) => Math.min(MAX_DAY_PX, Math.max(MIN_DAY_PX, Math.round(px * 10) / 10))

/** The named scale closest to a day width, compared on a log scale so each step feels even. */
export function nearestScale(dayPx: number) {
  return ZOOM_SCALES.reduce((best, s) => (Math.abs(Math.log(s.dayPx / dayPx)) < Math.abs(Math.log(best.dayPx / dayPx)) ? s : best))
}

/**
 * Divider drag to zoom: every 120px of drag doubles or halves the day width.
 * Drag right to zoom in (wider days), left to zoom out (tighter).
 */
export function zoomFromDrag(startPx: number, dx: number) {
  return clampDayPx(startPx * 2 ** (dx / 120))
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

export function rowHeight(lanes: number, lanePx = LANE_PX) {
  return ROW_PAD * 2 + lanes * lanePx + (lanes - 1) * LANE_GAP
}

/** Row height on the timeline: the vertical zoom. Bigger rows get bigger text. */
export type RowSize = 'compact' | 'comfortable' | 'large'
export const ROW_SIZES: { key: RowSize; label: string; lanePx: number; textPx: number }[] = [
  { key: 'compact', label: 'Compact', lanePx: 22, textPx: 11 },
  { key: 'comfortable', label: 'Comfortable', lanePx: 28, textPx: 13 },
  { key: 'large', label: 'Large', lanePx: 36, textPx: 15 },
]
export const rowSizeOf = (key: RowSize | undefined) => ROW_SIZES.find((r) => r.key === key) ?? ROW_SIZES[1]
