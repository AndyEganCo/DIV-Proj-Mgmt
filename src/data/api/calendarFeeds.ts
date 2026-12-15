import { addDays, parseISO } from 'date-fns'
import { isoDate, now } from '@/lib/dates'
import { latency, read, write } from '../store'
import {
  CALENDAR_CATEGORIES,
  type Assignment,
  type CalendarCategory,
  type CalendarFeedSetting,
  type DemoDatabase,
  type Id,
  type ISODate,
  type PersonalCalendar,
  type Project,
  type Sprint,
  type TimeOff,
  type User,
  type WorkType,
} from '../types'
import { requireCurrentUser } from './session'
import { timeOffFor } from './scheduling'
import { projectRefOf } from '@/lib/projectRef'

/**
 * Personal calendar sync. A person's schedule is split into categories
 * (travel, project work, job dates, sprints, time off). They group those
 * categories into one or more calendars, or send one category on its own, and
 * subscribe to each calendar from Outlook or Google.
 *
 * Today the app builds the .ics text in the browser and shows subscribe links
 * that look like the real ones. Later the links are served by a Supabase Edge
 * Function (GET /cal/<token>/<calendarId>.ics) using buildIcs, and/or events
 * are written straight to Outlook through Microsoft Graph.
 */

export const APP_ORIGIN = 'https://divprojecthub.com'
export const MAX_CALENDARS = 8

/** Bookings that mean being away from the desk go in the travel category. */
export const TRAVEL_WORK_TYPES: readonly WorkType[] = ['Commissioning', 'On Site', 'Site Visit', 'Punch List']

export const CATEGORY_INFO: Record<CalendarCategory, { label: string; blurb: string }> = {
  travel: { label: 'Travel and on site', blurb: 'Commissioning, on site work and site visits, with the site address.' },
  projects: { label: 'Project work', blurb: 'DI, IFC, BOM review, CAD, programming and training bookings.' },
  jobInfo: { label: 'Job dates', blurb: 'Install start and substantial completion for your projects.' },
  sprints: { label: 'Sprints', blurb: 'Two week sprint markers while you are booked.' },
  timeOff: { label: 'Time off', blurb: 'Your PTO and the holidays on your calendar.' },
}

export type CalendarPreset = 'split' | 'one' | 'each'

/** Starting layouts. 'split' is the work and travel pair Andy uses for his own calendars. */
export const PRESETS: Record<CalendarPreset, { label: string; calendars: Omit<PersonalCalendar, 'id'>[] }> = {
  split: {
    label: 'Work and travel',
    calendars: [
      { name: 'Div work', categories: ['projects', 'jobInfo', 'sprints', 'timeOff'] },
      { name: 'Div travel', categories: ['travel'] },
    ],
  },
  one: { label: 'Everything in one', calendars: [{ name: 'Div schedule', categories: [...CALENDAR_CATEGORIES] }] },
  each: {
    label: 'One per category',
    calendars: CALENDAR_CATEGORIES.map((c) => ({ name: `Div ${CATEGORY_INFO[c].label.toLowerCase()}`, categories: [c] })),
  },
}

export interface CalendarEvent {
  /** Stable across exports so a re-import updates instead of duplicating */
  uid: string
  category: CalendarCategory
  title: string
  start: ISODate
  /** Inclusive last day */
  end: ISODate
  location: string
  description: string
  url: string
  /** How Outlook should show the time */
  busy: 'free' | 'busy' | 'oof'
}

export interface CalendarView extends PersonalCalendar {
  events: CalendarEvent[]
  subscribeUrl: string
  /** webcal:// form, which opens straight into Outlook and Apple Calendar */
  webcalUrl: string
  fileName: string
}

export interface MyCalendars {
  user: User
  token: string
  calendars: CalendarView[]
  /** Events per category, for the category picker */
  counts: Record<CalendarCategory, number>
}

export interface CalendarInput {
  name: string
  categories: CalendarCategory[]
}

// ---------- Pure helpers (exported for tests) ----------

export function isTravelBooking(a: Pick<Assignment, 'workType' | 'onSite'>): boolean {
  return a.workType !== 'No Travel' && (a.onSite || TRAVEL_WORK_TYPES.includes(a.workType))
}

export interface ScheduleSource {
  assignments: Assignment[]
  projects: Pick<Project, 'id' | 'code' | 'name' | 'number' | 'siteAddress' | 'installDate' | 'substantialCompletion'>[]
  /** Projects the person is on, for job dates */
  myProjectIds: Id[]
  sprints: Sprint[]
  timeOff: TimeOff[]
}

/** All of one person's events, tagged by category. */
export function buildScheduleEvents(src: ScheduleSource): CalendarEvent[] {
  const projects = new Map(src.projects.map((p) => [p.id, p]))
  const events: CalendarEvent[] = []

  for (const a of src.assignments) {
    const p = a.projectId ? projects.get(a.projectId) : undefined
    const travel = isTravelBooking(a)
    events.push({
      uid: `booking-${a.id}@divprojmgmt.com`,
      category: travel ? 'travel' : 'projects',
      title: bookingTitle(a, p?.code ?? ''),
      start: a.start,
      end: a.end,
      location: travel ? (p?.siteAddress ?? '') : '',
      description: [
        p ? `${p.code} ${p.name}` : '',
        `${a.workType}${a.allocation < 100 ? `, ${a.allocation}% allocation` : ''}`,
        a.status !== 'Planned' ? `Status: ${a.status}` : '',
        a.notes,
        `Open in Project Hub: ${bookingUrl(a.id)}`,
      ]
        .filter(Boolean)
        .join('\n'),
      url: bookingUrl(a.id),
      busy: travel ? 'busy' : 'free',
    })
  }

  for (const id of new Set(src.myProjectIds)) {
    const p = projects.get(id)
    if (!p) continue
    const info = [`${p.code} ${p.name}`, `D365 ${p.number}`, p.siteAddress, `Open in Project Hub: ${APP_ORIGIN}/projects/${projectRefOf(p.id)}`].join('\n')
    const dates: [string, ISODate][] = [
      ['Install start', p.installDate],
      ['Substantial completion', p.substantialCompletion],
    ]
    for (const [label, date] of dates) {
      if (!date) continue
      events.push({
        uid: `job-${p.id}-${slug(label)}@divprojmgmt.com`,
        category: 'jobInfo',
        title: `${p.code} ${label}`,
        start: date,
        end: date,
        location: p.siteAddress,
        description: info,
        url: `${APP_ORIGIN}/projects/${projectRefOf(p.id)}`,
        busy: 'free',
      })
    }
  }

  for (const s of src.sprints) {
    events.push({
      uid: `sprint-${s.id}@divprojmgmt.com`,
      category: 'sprints',
      title: `Sprint ${s.number}`,
      start: s.start,
      end: s.end,
      location: '',
      description: `Engineering sprint ${s.number}`,
      url: `${APP_ORIGIN}/schedule`,
      busy: 'free',
    })
  }

  for (const t of src.timeOff) {
    events.push({
      uid: `timeoff-${t.id}@divprojmgmt.com`,
      category: 'timeOff',
      title: t.type === 'Holiday' ? `Holiday: ${t.label}` : `Out: ${t.label || t.type}`,
      start: t.start,
      end: t.end,
      location: '',
      description: t.type,
      url: `${APP_ORIGIN}/schedule`,
      busy: 'oof',
    })
  }

  return events.sort((x, y) => x.start.localeCompare(y.start) || x.title.localeCompare(y.title))
}

/** Seed and board titles already lead with the project code: do not repeat it. */
function bookingTitle(a: Pick<Assignment, 'title' | 'workType'>, code: string) {
  const base = a.title.trim() || a.workType
  return !code || base.startsWith(code) ? base : `${code} ${base}`
}

function bookingUrl(id: Id) {
  return `${APP_ORIGIN}/schedule?assignment=${encodeURIComponent(id)}`
}

function slug(s: string) {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

/** RFC 5545 TEXT escaping. */
export function escapeIcsText(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
}

/** Fold a content line at 75 octets, continuing with CRLF and a space. Never splits a character. */
export function foldIcsLine(line: string): string {
  const enc = new TextEncoder()
  const parts: string[] = []
  let current = ''
  let bytes = 0
  for (const ch of line) {
    const size = enc.encode(ch).length
    // continuation lines start with a space, which counts toward the 75
    const limit = parts.length === 0 ? 75 : 74
    if (bytes + size > limit) {
      parts.push(current)
      current = ''
      bytes = 0
    }
    current += ch
    bytes += size
  }
  parts.push(current)
  return parts.join('\r\n ')
}

const icsDate = (d: ISODate) => d.replace(/-/g, '')
const icsStamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')

const BUSY: Record<CalendarEvent['busy'], { transp: string; cdo: string }> = {
  free: { transp: 'TRANSPARENT', cdo: 'FREE' },
  busy: { transp: 'OPAQUE', cdo: 'BUSY' },
  oof: { transp: 'OPAQUE', cdo: 'OOF' },
}

/** A whole VCALENDAR of all day events, ready to save as .ics or serve from a feed URL. */
export function buildIcs(calendarName: string, events: CalendarEvent[], stamp: Date = now()): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Diversified//Project Hub//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
    'REFRESH-INTERVAL;VALUE=DURATION:PT4H',
    'X-PUBLISHED-TTL:PT4H',
  ]
  for (const e of events) {
    const b = BUSY[e.busy]
    lines.push(
      'BEGIN:VEVENT',
      `UID:${e.uid}`,
      `DTSTAMP:${icsStamp(stamp)}`,
      `DTSTART;VALUE=DATE:${icsDate(e.start)}`,
      // DTEND is exclusive for all day events
      `DTEND;VALUE=DATE:${icsDate(isoDate(addDays(parseISO(e.end), 1)))}`,
      `SUMMARY:${escapeIcsText(e.title)}`,
      `CATEGORIES:${escapeIcsText(CATEGORY_INFO[e.category].label)}`,
      ...(e.location ? [`LOCATION:${escapeIcsText(e.location)}`] : []),
      `DESCRIPTION:${escapeIcsText(e.description)}`,
      `URL:${e.url}`,
      `TRANSP:${b.transp}`,
      `X-MICROSOFT-CDO-BUSYSTATUS:${b.cdo}`,
      'END:VEVENT',
    )
  }
  lines.push('END:VCALENDAR')
  return lines.map(foldIcsLine).join('\r\n') + '\r\n'
}

export function feedUrl(token: string, calendarId: Id) {
  return `${APP_ORIGIN}/cal/${token}/${calendarId}.ics`
}

/** Checks a calendar before it is saved. Returns an error message or null. */
export function validateCalendar(input: CalendarInput): string | null {
  if (!input.name.trim()) return 'Give the calendar a name'
  if (input.name.trim().length > 60) return 'Keep the name under 60 characters'
  if (!input.categories.length) return 'Pick at least one category'
  if (input.categories.some((c) => !CALENDAR_CATEGORIES.includes(c))) return 'Unknown category'
  return null
}

// ---------- Store helpers ----------

type Settings = Omit<CalendarFeedSetting, 'updatedAt'>

/** Demo token. Deterministic until reset so the seed stays stable. */
function defaultToken(userId: Id) {
  let h = 2166136261
  for (const ch of userId) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  return (h >>> 0).toString(36).padStart(7, '0') + userId.replace(/[^a-z0-9]/gi, '').slice(-5)
}

function randomToken() {
  const bytes = new Uint8Array(12)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(36).padStart(2, '0'))
    .join('')
    .slice(0, 20)
}

function presetCalendars(preset: CalendarPreset): PersonalCalendar[] {
  return PRESETS[preset].calendars.map((c, i) => ({ ...c, categories: [...c.categories], id: `cal-${preset}-${i + 1}` }))
}

function settingsFor(db: DemoDatabase, userId: Id): Settings {
  const s = db.calendarFeeds?.find((x) => x.userId === userId)
  return s ? { userId, token: s.token, calendars: s.calendars } : { userId, token: defaultToken(userId), calendars: presetCalendars('split') }
}

/** Copy my settings, let change edit the copy, then save it. */
function update(db: DemoDatabase, userId: Id, change: (s: Settings) => void) {
  db.calendarFeeds ??= []
  const current = settingsFor(db, userId)
  const next: CalendarFeedSetting = {
    ...current,
    calendars: current.calendars.map((c) => ({ ...c, categories: [...c.categories] })),
    updatedAt: now().toISOString(),
  }
  change(next)
  const i = db.calendarFeeds.findIndex((x) => x.userId === userId)
  if (i >= 0) db.calendarFeeds[i] = next
  else db.calendarFeeds.push(next)
}

function sourceFor(db: DemoDatabase, user: User): ScheduleSource {
  const assignments = db.assignments.filter((a) => a.userId === user.id)
  const myProjectIds = [
    ...db.projectMembers.filter((m) => m.userId === user.id).map((m) => m.projectId),
    ...db.projects.filter((p) => p.pmId === user.id).map((p) => p.id),
    ...assignments.flatMap((a) => (a.projectId ? [a.projectId] : [])),
  ]
  return {
    assignments,
    projects: db.projects,
    myProjectIds,
    sprints: db.sprints.filter((s) => assignments.some((a) => a.start <= s.end && s.start <= a.end)),
    timeOff: timeOffFor(user, db.timeOff),
  }
}

function viewOf(cal: PersonalCalendar, token: string, all: CalendarEvent[], user: User): CalendarView {
  const url = feedUrl(token, cal.id)
  return {
    ...cal,
    events: all.filter((e) => cal.categories.includes(e.category)),
    subscribeUrl: url,
    webcalUrl: url.replace(/^https:/, 'webcal:'),
    fileName: `${slug(user.name)}-${slug(cal.name) || 'calendar'}.ics`,
  }
}

function newId(existing: PersonalCalendar[]) {
  let n = existing.length + 1
  while (existing.some((c) => c.id === `cal-${n}`)) n++
  return `cal-${n}`
}

// ---------- Api ----------

/** A person's calendars with their events. Defaults to the signed in person; admins can look at anyone's. */
export async function getMyCalendars(userId?: Id): Promise<MyCalendars> {
  await latency()
  const me = requireCurrentUser()
  const id = userId ?? me.id
  if (id !== me.id && me.appRole !== 'admin') throw new Error('You can only see your own calendars')
  const db = read()
  const user = db.users.find((u) => u.id === id)
  if (!user) throw new Error(`Unknown person ${id}`)
  const settings = settingsFor(db, id)
  const events = buildScheduleEvents(sourceFor(db, user))
  const counts = Object.fromEntries(CALENDAR_CATEGORIES.map((c) => [c, events.filter((e) => e.category === c).length])) as MyCalendars['counts']
  return { user, token: settings.token, calendars: settings.calendars.map((c) => viewOf(c, settings.token, events, user)), counts }
}

/** The .ics for one of my calendars, or for a single category sent on its own. */
export async function getCalendarIcs(target: { calendarId: Id } | { category: CalendarCategory }): Promise<{ fileName: string; ics: string }> {
  await latency()
  const me = requireCurrentUser()
  const db = read()
  const settings = settingsFor(db, me.id)
  const events = buildScheduleEvents(sourceFor(db, me))
  const cal =
    'category' in target
      ? { id: target.category, name: `Div ${CATEGORY_INFO[target.category].label.toLowerCase()}`, categories: [target.category] }
      : settings.calendars.find((c) => c.id === target.calendarId)
  if (!cal) throw new Error('That calendar no longer exists')
  const view = viewOf(cal, settings.token, events, me)
  return { fileName: view.fileName, ics: buildIcs(view.name, view.events) }
}

/**
 * Mock of the subscribe endpoint (a Supabase Edge Function later). Finds the
 * person by token, so an old link stops working after a reset, and returns
 * null for a deleted calendar.
 */
export async function serveCalendarFeed(token: string, calendarId: Id): Promise<string | null> {
  await latency()
  const db = read()
  const user = db.users.find((u) => settingsFor(db, u.id).token === token)
  if (!user) return null
  const cal = settingsFor(db, user.id).calendars.find((c) => c.id === calendarId)
  if (!cal) return null
  const view = viewOf(cal, token, buildScheduleEvents(sourceFor(db, user)), user)
  return buildIcs(view.name, view.events)
}

/** Add a calendar, or change one when id is given. */
export async function saveCalendar(input: CalendarInput & { id?: Id }): Promise<PersonalCalendar> {
  await latency()
  const me = requireCurrentUser()
  const error = validateCalendar(input)
  if (error) throw new Error(error)
  const categories = CALENDAR_CATEGORIES.filter((c) => input.categories.includes(c))
  const current = settingsFor(read(), me.id).calendars
  if (input.id && !current.some((c) => c.id === input.id)) throw new Error('That calendar no longer exists')
  if (!input.id && current.length >= MAX_CALENDARS) throw new Error(`You can have up to ${MAX_CALENDARS} calendars`)
  const saved: PersonalCalendar = { id: input.id ?? newId(current), name: input.name.trim(), categories }
  write((db) =>
    update(db, me.id, (s) => {
      const i = s.calendars.findIndex((c) => c.id === saved.id)
      if (i >= 0) s.calendars[i] = saved
      else s.calendars.push(saved)
    }),
  )
  return saved
}

/** Remove a calendar. Calendars subscribed to its link stop updating. */
export async function deleteCalendar(id: Id): Promise<void> {
  await latency()
  const me = requireCurrentUser()
  write((db) =>
    update(db, me.id, (s) => {
      s.calendars = s.calendars.filter((c) => c.id !== id)
    }),
  )
}

/** Replace my calendars with a starting layout. */
export async function applyCalendarPreset(preset: CalendarPreset): Promise<void> {
  await latency()
  const me = requireCurrentUser()
  write((db) =>
    update(db, me.id, (s) => {
      s.calendars = presetCalendars(preset)
    }),
  )
}

/** New secret for the signed in person. Calendars subscribed with the old links stop updating. */
export async function resetCalendarLinks(): Promise<string> {
  await latency()
  const me = requireCurrentUser()
  write((db) =>
    update(db, me.id, (s) => {
      s.token = randomToken()
    }),
  )
  return settingsFor(read(), me.id).token
}
