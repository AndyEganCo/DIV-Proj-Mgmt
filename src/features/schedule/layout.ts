import { differenceInCalendarDays, parseISO } from 'date-fns'
import type { ISODate, Region, WorkType } from '@/data/types'

/** Board geometry. One day is DAY_PX wide, weeks start on Monday. */
export const DAY_PX = 16
export const WEEK_PX = DAY_PX * 7
export const LANE_PX = 26
export const LANE_GAP = 4
export const ROW_PAD = 8

export const REGION_ORDER: Region[] = ['Faith & Performance', 'Media & Entertainment', 'Corporate', 'GCC India']

/**
 * Work type colors for the "color by work type" view. Kept clear of the status
 * colors (red, orange, capri, plum) so a bar never reads as a status.
 */
export const WORK_TYPE_COLOR: Record<WorkType, string> = {
  DI: '#0762C8',
  IFC: '#00ABFA',
  Commissioning: '#5B4FC7',
  'On Site': '#0E7C86',
  'Site Visit': '#3D8B5A',
  'BOM Review': '#8A6D3B',
  Training: '#6B7A99',
  Programming: '#3451B2',
  CAD: '#7A4EAB',
}

export function dayOffset(boardStart: ISODate, date: ISODate) {
  return differenceInCalendarDays(parseISO(date), parseISO(boardStart))
}

/** Pixel span of a date range on the board, clipped to the board. Inclusive end. */
export function spanPx(boardStart: ISODate, boardDays: number, start: ISODate, end: ISODate) {
  const from = Math.max(0, dayOffset(boardStart, start))
  const to = Math.min(boardDays, dayOffset(boardStart, end) + 1)
  return { left: from * DAY_PX, width: Math.max(0, to - from) * DAY_PX }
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

export function rowHeight(lanes: number) {
  return ROW_PAD * 2 + lanes * LANE_PX + (lanes - 1) * LANE_GAP
}
