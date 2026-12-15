import { now, shiftISO, todayISO } from '@/lib/dates'
import { latency, newId, read, write } from '../store'
import type {
  DelayCause,
  DemoDatabase,
  Id,
  ISODate,
  Project,
  SiteLog,
  SiteLogCrew,
  SiteLogDelay,
  SiteLogDelivery,
  SiteLogPhoto,
  SiteLogSafety,
  SiteLogWork,
  SiteWeather,
} from '../types'
import { notify } from './notify'
import { weekStartOf } from './scheduling'
import { requireCurrentUser } from './session'
import { projectRefOf } from '@/lib/projectRef'

/**
 * Daily site logs. The install lead writes one per project per day from a
 * phone: who was on site and for how long, what got done where, what slowed
 * the crew down, what showed up, safety and photos. Signing locks the log and
 * tells the PM. The weekly rollup and the status report read signed logs.
 */

export const DIV_COMPANY = 'Diversified'

/** Project roles that may write and sign a log, besides admins */
const LOG_ROLES = ['lead', 'installer', 'pm'] as const

// ---------- Pure helpers ----------

export const crewHours = (log: Pick<SiteLog, 'crew'>) => log.crew.reduce((sum, c) => sum + (Number.isFinite(c.hours) ? c.hours : 0), 0)
export const delayHours = (log: Pick<SiteLog, 'delays'>) => log.delays.reduce((sum, d) => sum + (Number.isFinite(d.hoursLost) ? d.hoursLost : 0), 0)

/** What has to be filled in before a lead can sign. Empty means ready. */
export function signOffProblems(log: Pick<SiteLog, 'crew' | 'work' | 'delays' | 'deliveries'>): string[] {
  const problems: string[] = []
  const crew = log.crew.filter((c) => c.name.trim())
  if (crew.length === 0) problems.push('Add who was on site.')
  if (crew.some((c) => !(c.hours > 0) || c.hours > 16)) problems.push('Give each person on site their hours, 16 at most.')
  if (!log.work.some((w) => w.area.trim() && w.description.trim())) problems.push('Add the work completed, by room or system.')
  if (log.delays.some((d) => !d.description.trim())) problems.push('Say what happened for each delay.')
  if (log.deliveries.some((d) => d.condition !== 'Good' && !d.note.trim())) problems.push('Add a note for any damaged or short delivery.')
  return problems
}

/** Monday to Friday of a week, as ISO dates */
export function workdaysOf(weekOf: ISODate): ISODate[] {
  return [0, 1, 2, 3, 4].map((d) => shiftISO(weekOf, d))
}

export interface SiteWeekRollup {
  projectId: Id
  weekOf: ISODate
  /** Monday to Friday, with the log for each day if there is one */
  days: { date: ISODate; logId: Id | null; status: SiteLog['status'] | null; crewHours: number; delayHours: number }[]
  /** Workdays up to today with no signed log */
  missingDays: ISODate[]
  daysLogged: number
  crewHours: number
  divHours: number
  subHours: number
  people: { name: string; company: string; days: number; hours: number }[]
  work: { area: string; entries: { date: ISODate; description: string }[] }[]
  delays: { cause: DelayCause; hours: number; count: number; notes: string[] }[]
  delayHours: number
  deliveries: (SiteLogDelivery & { date: ISODate })[]
  safety: { incidents: number; toolboxTalks: { date: ISODate; topic: string }[]; notes: { date: ISODate; note: string }[] }
  photos: (SiteLogPhoto & { date: ISODate })[]
}

const signedIn = (db: DemoDatabase, projectId: Id, from: ISODate, to: ISODate) =>
  db.siteLogs.filter((l) => l.projectId === projectId && l.status === 'signed' && l.date >= from && l.date <= to).sort((a, b) => a.date.localeCompare(b.date))

/** Totals for one week of signed logs. Drafts show on the day strip but do not count. */
export function buildWeekRollup(db: DemoDatabase, projectId: Id, weekOf: ISODate, today: ISODate = todayISO()): SiteWeekRollup {
  const monday = weekStartOf(weekOf)
  const sunday = shiftISO(monday, 6)
  const logs = signedIn(db, projectId, monday, sunday)
  const all = db.siteLogs.filter((l) => l.projectId === projectId && l.date >= monday && l.date <= sunday)

  const days = workdaysOf(monday).map((date) => {
    const log = all.find((l) => l.date === date && l.status === 'signed') ?? all.find((l) => l.date === date)
    return {
      date,
      logId: log?.id ?? null,
      status: log?.status ?? null,
      crewHours: log ? crewHours(log) : 0,
      delayHours: log ? delayHours(log) : 0,
    }
  })
  // Weekend logs still count
  all.filter((l) => l.date > shiftISO(monday, 4)).forEach((l) => days.push({ date: l.date, logId: l.id, status: l.status, crewHours: crewHours(l), delayHours: delayHours(l) }))

  const people = new Map<string, { name: string; company: string; days: number; hours: number }>()
  const work = new Map<string, { date: ISODate; description: string }[]>()
  const delays = new Map<DelayCause, { cause: DelayCause; hours: number; count: number; notes: string[] }>()
  let divHours = 0
  let subHours = 0
  logs.forEach((l) => {
    l.crew.forEach((c) => {
      const key = c.userId ?? `${c.name}|${c.company}`
      const row = people.get(key) ?? { name: c.name, company: c.company, days: 0, hours: 0 }
      row.days += 1
      row.hours += c.hours
      people.set(key, row)
      if (c.company === DIV_COMPANY) divHours += c.hours
      else subHours += c.hours
    })
    l.work.forEach((w) => {
      const list = work.get(w.area) ?? []
      list.push({ date: l.date, description: w.description })
      work.set(w.area, list)
    })
    l.delays.forEach((d) => {
      const row = delays.get(d.cause) ?? { cause: d.cause, hours: 0, count: 0, notes: [] }
      row.hours += d.hoursLost
      row.count += 1
      if (d.description) row.notes.push(d.description)
      delays.set(d.cause, row)
    })
  })

  return {
    projectId,
    weekOf: monday,
    days,
    missingDays: days.filter((d) => d.date <= today && d.date <= shiftISO(monday, 4) && d.status !== 'signed').map((d) => d.date),
    daysLogged: logs.length,
    crewHours: divHours + subHours,
    divHours,
    subHours,
    people: [...people.values()].sort((a, b) => b.hours - a.hours || a.name.localeCompare(b.name)),
    work: [...work.entries()].map(([area, entries]) => ({ area, entries })).sort((a, b) => b.entries.length - a.entries.length || a.area.localeCompare(b.area)),
    delays: [...delays.values()].sort((a, b) => b.hours - a.hours),
    delayHours: [...delays.values()].reduce((s, d) => s + d.hours, 0),
    deliveries: logs.flatMap((l) => l.deliveries.map((d) => ({ ...d, date: l.date }))),
    safety: {
      incidents: logs.reduce((s, l) => s + l.safety.incidents, 0),
      toolboxTalks: logs.filter((l) => l.safety.toolboxTalk.trim()).map((l) => ({ date: l.date, topic: l.safety.toolboxTalk })),
      notes: logs.filter((l) => l.safety.notes.trim()).map((l) => ({ date: l.date, note: l.safety.notes })),
    },
    photos: logs.flatMap((l) => l.photos.map((p) => ({ ...p, date: l.date }))),
  }
}

/** Site activity for the status report: the signed logs in the period ending today */
export function siteActivityFor(db: DemoDatabase, projectId: Id, today: ISODate = todayISO(), periodDays = 7) {
  const logs = signedIn(db, projectId, shiftISO(today, -periodDays + 1), today)
  if (logs.length === 0) return undefined
  const causes = new Map<string, number>()
  logs.forEach((l) => l.delays.forEach((d) => causes.set(d.cause, (causes.get(d.cause) ?? 0) + d.hoursLost)))
  const top = [...causes.entries()].sort((a, b) => b[1] - a[1])[0]
  return {
    daysLogged: logs.length,
    crewHours: logs.reduce((s, l) => s + crewHours(l), 0),
    delayHours: logs.reduce((s, l) => s + delayHours(l), 0),
    topDelayCause: top ? top[0] : null,
    deliveries: logs.reduce((s, l) => s + l.deliveries.length, 0),
  }
}

/**
 * Lines for the status report editor from the period's signed logs: the
 * latest work in each area for "completed", and lost time by cause for
 * "risks" once it passes half a crew day.
 */
export function siteLogSuggestions(db: DemoDatabase, projectId: Id, today: ISODate = todayISO(), periodDays = 7): { completed: string[]; risks: string[] } {
  const logs = signedIn(db, projectId, shiftISO(today, -periodDays + 1), today)
  const latest = new Map<string, string>()
  logs.forEach((l) => l.work.forEach((w) => latest.set(w.area, w.description)))
  const completed = [...latest.entries()].slice(-4).map(([area, d]) => `${area}: ${lowerFirst(d.replace(/\.$/, ''))}`)

  const byCause = new Map<string, { hours: number; note: string }>()
  logs.forEach((l) =>
    l.delays.forEach((d) => {
      const row = byCause.get(d.cause) ?? { hours: 0, note: '' }
      row.hours += d.hoursLost
      row.note = d.description
      byCause.set(d.cause, row)
    }),
  )
  const risks = [...byCause.entries()]
    .filter(([, v]) => v.hours >= 4)
    .sort((a, b) => b[1].hours - a[1].hours)
    .map(([cause, v]) => `${v.hours} crew hours lost to ${lowerFirst(cause)} this week (${lowerFirst(v.note.replace(/\.$/, ''))})`)
  return { completed, risks }
}

export const lowerFirst = (s: string) => (s && !/^[A-Z0-9]{2}/.test(s) ? s[0].toLowerCase() + s.slice(1) : s)

/** Shipments a lead may want to log as delivered on a day: arrived that day, or due and not yet in */
export function deliveryCandidates(db: DemoDatabase, projectId: Id, date: ISODate) {
  const pos = db.purchaseOrders.filter((p) => p.projectId === projectId)
  return db.shipments
    .filter((s) => pos.some((p) => p.id === s.poId))
    .filter((s) => s.deliveredDate === date || (!s.deliveredDate && s.eta && s.eta <= shiftISO(date, 1) && s.status !== 'Ordered'))
    .map((s) => {
      const po = pos.find((p) => p.id === s.poId)!
      const lines = db.poLines.filter((l) => s.lineIds.includes(l.id))
      return {
        shipmentId: s.id,
        poNumber: po.number,
        vendor: po.vendor,
        status: s.status,
        carrier: s.carrier,
        description: lines.map((l) => `${l.qty} x ${l.partNumber}`).join(', '),
      }
    })
}

/** People to suggest for the crew: the project's field team and anyone booked on site that day */
export function crewSuggestions(db: DemoDatabase, project: Project, date: ISODate): Omit<SiteLogCrew, 'id'>[] {
  const field = db.projectMembers.filter((m) => m.projectId === project.id && (m.role === 'lead' || m.role === 'installer')).map((m) => m.userId)
  const booked = db.assignments.filter((a) => a.projectId === project.id && a.onSite && a.start <= date && a.end >= date).map((a) => a.userId)
  return [...new Set([...field, ...booked])]
    .map((id) => db.users.find((u) => u.id === id))
    .filter((u) => !!u)
    .map((u) => ({ userId: u.id, name: u.name, company: DIV_COMPANY, hours: 8 }))
}

export function canWriteSiteLog(db: DemoDatabase, userId: Id, projectId: Id): boolean {
  const user = db.users.find((u) => u.id === userId)
  if (!user) return false
  if (user.appRole === 'admin') return true
  return db.projectMembers.some((m) => m.projectId === projectId && m.userId === userId && (LOG_ROLES as readonly string[]).includes(m.role))
}

// ---------- Reads ----------

export interface SiteLogListItem {
  id: Id
  date: ISODate
  status: SiteLog['status']
  weather: SiteLog['weather']
  authorName: string
  signedByName: string | null
  crewCount: number
  crewHours: number
  areas: string[]
  workSummary: string
  delayHours: number
  delayCauses: DelayCause[]
  deliveries: number
  incidents: number
  photos: number
  thumb: string | null
}

const nameOf = (db: DemoDatabase, id: Id | null) => (id ? (db.users.find((u) => u.id === id)?.name ?? 'Someone') : null)

export function toListItem(db: DemoDatabase, l: SiteLog): SiteLogListItem {
  return {
    id: l.id,
    date: l.date,
    status: l.status,
    weather: l.weather,
    authorName: nameOf(db, l.authorId) ?? 'Someone',
    signedByName: nameOf(db, l.signedById),
    crewCount: l.crew.length,
    crewHours: crewHours(l),
    areas: [...new Set(l.work.map((w) => w.area))],
    workSummary: l.work[0]?.description ?? '',
    delayHours: delayHours(l),
    delayCauses: [...new Set(l.delays.map((d) => d.cause))],
    deliveries: l.deliveries.length,
    incidents: l.safety.incidents,
    photos: l.photos.length,
    thumb: l.photos[0]?.url ?? null,
  }
}

export async function listSiteLogs(projectId: Id): Promise<SiteLogListItem[]> {
  await latency()
  const db = read()
  return db.siteLogs
    .filter((l) => l.projectId === projectId)
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((l) => toListItem(db, l))
}

export interface SiteLogView {
  log: SiteLog
  project: { id: Id; code: string; name: string; pmName: string }
  authorName: string
  signedByName: string | null
  canEdit: boolean
  /** Rooms and systems to pick the work area from */
  areas: { name: string; locationId: Id | null }[]
  crewOptions: Omit<SiteLogCrew, 'id'>[]
  deliveryOptions: ReturnType<typeof deliveryCandidates>
  prevId: Id | null
  nextId: Id | null
}

export async function getSiteLog(logId: Id): Promise<SiteLogView | null> {
  await latency()
  const db = read()
  const log = db.siteLogs.find((l) => l.id === logId)
  if (!log) return null
  const project = db.projects.find((p) => p.id === log.projectId)!
  const me = requireCurrentUser()
  const rooms = db.locations.filter((l) => l.projectId === project.id).map((l) => ({ name: l.room, locationId: l.id as Id | null }))
  const systems = db.lookups.filter((l) => l.list === 'system').sort((a, b) => a.sortOrder - b.sortOrder).map((l) => ({ name: l.value, locationId: null }))
  const siblings = db.siteLogs.filter((l) => l.projectId === log.projectId).sort((a, b) => a.date.localeCompare(b.date))
  const i = siblings.findIndex((l) => l.id === log.id)
  return {
    log,
    project: { id: project.id, code: project.code, name: project.name, pmName: nameOf(db, project.pmId) ?? '' },
    authorName: nameOf(db, log.authorId) ?? 'Someone',
    signedByName: nameOf(db, log.signedById),
    canEdit: log.status === 'draft' && canWriteSiteLog(db, me.id, log.projectId),
    areas: [...rooms, ...systems],
    crewOptions: crewSuggestions(db, project, log.date),
    deliveryOptions: deliveryCandidates(db, project.id, log.date),
    prevId: siblings[i - 1]?.id ?? null,
    nextId: siblings[i + 1]?.id ?? null,
  }
}

export async function getSiteWeek(projectId: Id, weekOf: ISODate): Promise<SiteWeekRollup> {
  await latency()
  return buildWeekRollup(read(), projectId, weekOf)
}

export interface TodaySiteLog {
  projectId: Id
  code: string
  name: string
  logId: Id | null
  status: SiteLog['status'] | null
}

/** For the home page: today's log on each install or commissioning project I can write logs for */
export async function listMyTodaySiteLogs(): Promise<TodaySiteLog[]> {
  await latency()
  const db = read()
  const me = requireCurrentUser()
  const today = todayISO()
  return db.projects
    .filter((p) => (p.stage === 'install' || p.stage === 'commissioning') && db.projectMembers.some((m) => m.projectId === p.id && m.userId === me.id && (m.role === 'lead' || m.role === 'installer')))
    .map((p) => {
      const log = db.siteLogs.find((l) => l.projectId === p.id && l.date === today)
      return { projectId: p.id, code: p.code, name: p.name, logId: log?.id ?? null, status: log?.status ?? null }
    })
}

// ---------- Writes ----------

function audit(db: DemoDatabase, log: SiteLog, actorId: Id, action: string, extra: { field?: string; oldValue?: string | null; newValue?: string | null } = {}) {
  db.activity.push({ id: newId('a'), entity: 'siteLog', entityId: log.id, projectId: log.projectId, actorId, action, at: now().toISOString(), ...extra })
}

/**
 * Opens the log for a day, or starts a draft with the crew filled in from the
 * field team and that day's on site bookings, and the toolbox talk carried
 * over from the last log so the lead only changes what is new.
 */
export async function startSiteLog(projectId: Id, date: ISODate = todayISO()): Promise<SiteLog> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const existing = db.siteLogs.find((l) => l.projectId === projectId && l.date === date)
    if (existing) return existing
    const project = db.projects.find((p) => p.id === projectId)
    if (!project) throw new Error('Project not found')
    if (!canWriteSiteLog(db, me.id, projectId)) throw new Error('Only the project team on site can write the daily log.')
    const at = now().toISOString()
    const log: SiteLog = {
      id: newId('sl'),
      projectId,
      date,
      status: 'draft',
      weather: '',
      crew: crewSuggestions(db, project, date).map((c) => ({ ...c, id: newId('slc') })),
      work: [],
      delays: [],
      deliveries: [],
      safety: { toolboxTalk: '', incidents: 0, notes: '' },
      photos: [],
      notes: '',
      authorId: me.id,
      signedById: null,
      signedAt: null,
      createdAt: at,
      updatedAt: at,
    }
    db.siteLogs.push(log)
    audit(db, log, me.id, 'created')
    return log
  })
}

export interface SiteLogPatch {
  weather?: SiteWeather | ''
  crew?: SiteLogCrew[]
  work?: SiteLogWork[]
  delays?: SiteLogDelay[]
  deliveries?: SiteLogDelivery[]
  safety?: SiteLogSafety
  photos?: SiteLogPhoto[]
  notes?: string
}

function editable(db: DemoDatabase, logId: Id, userId: Id) {
  const log = db.siteLogs.find((l) => l.id === logId)
  if (!log) throw new Error('Log not found')
  if (log.status === 'signed') throw new Error('This log is signed and locked.')
  if (!canWriteSiteLog(db, userId, log.projectId)) throw new Error('Only the project team on site can edit the daily log.')
  return log
}

export async function updateSiteLog(logId: Id, patch: SiteLogPatch): Promise<SiteLog> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const log = editable(db, logId, me.id)
    Object.assign(log, structuredClone(patch))
    log.updatedAt = now().toISOString()
    return log
  })
}

export async function addSiteLogPhotos(logId: Id, photos: Omit<SiteLogPhoto, 'id'>[]): Promise<SiteLog> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const log = editable(db, logId, me.id)
    log.photos.push(...photos.map((p) => ({ ...p, id: newId('slp') })))
    log.updatedAt = now().toISOString()
    return log
  })
}

/**
 * The lead signs the log: it locks, and the PM hears about it, with the lost
 * hours and any damaged or short delivery called out in the message.
 */
export async function signSiteLog(logId: Id, patch: SiteLogPatch = {}): Promise<SiteLog> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const log = editable(db, logId, me.id)
    Object.assign(log, structuredClone(patch))
    log.crew = log.crew.filter((c) => c.name.trim())
    log.work = log.work.filter((w) => w.area.trim() || w.description.trim())
    const problems = signOffProblems(log)
    if (problems.length) throw new Error(problems[0])
    const at = now().toISOString()
    log.status = 'signed'
    log.signedById = me.id
    log.signedAt = at
    log.updatedAt = at
    audit(db, log, me.id, 'signed', { field: 'status', oldValue: 'draft', newValue: 'signed' })

    const project = db.projects.find((p) => p.id === log.projectId)!
    const lost = delayHours(log)
    const problemsOnArrival = log.deliveries.filter((d) => d.condition !== 'Good')
    const parts = [`${log.crew.length} on site, ${crewHours(log)} crew hours.`]
    parts.push(`Work in ${[...new Set(log.work.map((w) => w.area))].join(', ')}.`)
    if (lost > 0) parts.push(`${lost} hours lost: ${[...new Set(log.delays.map((d) => lowerFirst(d.cause)))].join(', ')}.`)
    if (log.deliveries.length) parts.push(`${log.deliveries.length} ${log.deliveries.length === 1 ? 'delivery' : 'deliveries'} received.`)
    if (problemsOnArrival.length) parts.push(`${problemsOnArrival.map((d) => `${d.poNumber || 'Delivery'} ${d.condition.toLowerCase()}`).join(', ')}.`)
    if (log.safety.incidents > 0) parts.push(`${log.safety.incidents} safety incident${log.safety.incidents === 1 ? '' : 's'} reported.`)
    notify(db, {
      event: 'siteLog.submitted',
      recipientIds: [project.pmId],
      actorId: me.id,
      title: `${project.code} daily log for ${log.date}${lost > 0 ? `, ${lost} hours lost` : ''}`,
      body: parts.join(' '),
      link: `/projects/${projectRefOf(project.id)}/logs/${log.id}`,
      projectId: project.id,
      at,
    })
    return log
  })
}

export async function deleteSiteLogDraft(logId: Id): Promise<void> {
  await latency()
  const me = requireCurrentUser()
  write((db) => {
    const log = editable(db, logId, me.id)
    db.siteLogs = db.siteLogs.filter((l) => l.id !== log.id)
    audit(db, log, me.id, 'deleted')
  })
}

/** Whether the signed in person can start and edit logs on a project */
export async function canWriteSiteLogs(projectId: Id): Promise<boolean> {
  await latency()
  return canWriteSiteLog(read(), requireCurrentUser().id, projectId)
}
