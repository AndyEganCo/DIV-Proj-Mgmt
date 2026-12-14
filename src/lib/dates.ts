import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns'
import type { ISODate } from '@/data/types'

/** Single source of "today" so tests can pin it. */
let pinnedToday: Date | null = null
export function pinToday(d: Date | null) {
  pinnedToday = d
}
export function now(): Date {
  return pinnedToday ? new Date(pinnedToday) : new Date()
}
export function todayISO(): ISODate {
  return format(now(), 'yyyy-MM-dd')
}
export function isoDate(d: Date): ISODate {
  return format(d, 'yyyy-MM-dd')
}
export function shiftISO(date: ISODate, days: number): ISODate {
  return isoDate(addDays(parseISO(date), days))
}
/** Positive when date is in the past. */
export function daysPast(date: ISODate, ref: ISODate = todayISO()): number {
  return differenceInCalendarDays(parseISO(ref), parseISO(date))
}
export function formatDate(date: ISODate | null | undefined, pattern = 'MMM d, yyyy'): string {
  return date ? format(parseISO(date), pattern) : ''
}

/** A moment in the reader's own time zone, "Dec 14, 2026 1:23 PM" */
export function formatDateTime(at: string | null | undefined, pattern = 'MMM d, yyyy h:mm a'): string {
  return at ? format(new Date(at), pattern) : ''
}
