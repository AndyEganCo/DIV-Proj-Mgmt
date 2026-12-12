import { addDays, addMonths, differenceInCalendarDays, format, parseISO, startOfMonth, startOfWeek } from 'date-fns'
import type { ScheduleTaskStatus } from '@/data/api'
import { isoDate, shiftISO } from '@/lib/dates'

export type Zoom = 'week' | 'month' | 'quarter'

export const ZOOMS: { value: Zoom; label: string; dayPx: number }[] = [
  { value: 'week', label: 'Weeks', dayPx: 28 },
  { value: 'month', label: 'Months', dayPx: 9 },
  { value: 'quarter', label: 'Quarters', dayPx: 3.5 },
]

export const ROW_PX = 36
export const PHASE_ROW_PX = 32

export interface Scale {
  start: string
  days: number
  dayPx: number
  width: number
  /** Left edge of a date, in px */
  x: (date: string) => number
}

/** The visible range: every bar plus some room, starting on a week or month boundary. */
export function buildScale(dates: string[], zoom: Zoom, today: string): Scale {
  const dayPx = ZOOMS.find((z) => z.value === zoom)!.dayPx
  const all = [...dates, today]
  const min = all.reduce((a, b) => (a < b ? a : b))
  const max = all.reduce((a, b) => (a > b ? a : b))
  const padded = parseISO(shiftISO(min, -7))
  const startDate = zoom === 'week' ? startOfWeek(padded, { weekStartsOn: 1 }) : startOfMonth(padded)
  const start = isoDate(startDate)
  const days = differenceInCalendarDays(parseISO(shiftISO(max, zoom === 'week' ? 14 : 30)), startDate)
  return { start, days, dayPx, width: Math.ceil(days * dayPx), x: (date: string) => differenceInCalendarDays(parseISO(date), startDate) * dayPx }
}

export interface Tick {
  date: string
  x: number
  label: string
}

/** Month labels for the top header row */
export function monthTicks(scale: Scale): Tick[] {
  const out: Tick[] = []
  let d = startOfMonth(parseISO(scale.start))
  const end = addDays(parseISO(scale.start), scale.days)
  while (d < end) {
    const date = isoDate(d)
    out.push({ date, x: Math.max(0, scale.x(date)), label: format(d, scale.dayPx < 5 ? 'MMM yy' : 'MMMM yyyy') })
    d = addMonths(d, 1)
  }
  return out
}

/** Lower header row: days at week zoom, week starts at month zoom, none at quarter zoom */
export function minorTicks(scale: Scale, zoom: Zoom): Tick[] {
  if (zoom === 'quarter') return []
  const out: Tick[] = []
  const step = zoom === 'week' ? 1 : 7
  let d = zoom === 'week' ? parseISO(scale.start) : startOfWeek(parseISO(scale.start), { weekStartsOn: 1 })
  const end = addDays(parseISO(scale.start), scale.days)
  while (d < end) {
    const date = isoDate(d)
    if (date >= scale.start) out.push({ date, x: scale.x(date), label: format(d, 'd') })
    d = addDays(d, step)
  }
  return out
}

/** Bars cover whole days: a task that finishes on a date ends at the right edge of that day. */
export const barLeft = (scale: Scale, start: string) => scale.x(start)
export const barWidth = (scale: Scale, start: string, finish: string) => Math.max(scale.dayPx, scale.x(finish) - scale.x(start) + scale.dayPx)

export const STATUS_TONE: Record<ScheduleTaskStatus, string> = {
  Complete: 'bg-div-capri/15 text-[#00776f] dark:text-div-capri',
  Late: 'bg-div-red/15 text-div-red dark:bg-div-red dark:text-white',
  Slipping: 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange',
  'In progress': 'bg-div-blue/15 text-div-blue-deep dark:text-div-blue',
  'Not started': 'bg-muted text-muted-foreground',
}

export const slipLabel = (days: number) => (days > 0 ? `+${days}d` : days < 0 ? `${days}d` : 'On baseline')
