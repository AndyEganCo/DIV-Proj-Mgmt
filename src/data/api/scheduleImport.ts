import { readXlsx, serialToISO, type CellValue, type Sheet } from '@/lib/xlsx'
import { callCloudFunction, cloudConfigured, flushNow, getCloudState } from '../cloud/sync'
import { latency, newId, read, write } from '../store'
import type { Assignment, AssignmentStatus, DemoDatabase, Id, Team, TimeOff, User, WorkType } from '../types'
import { requireAdmin } from './session'
import { saysNoTravel } from './scheduleMath'

/**
 * Importing the FP Engineering schedule from its Smartsheet export (File > Export > Excel).
 *
 * The sheet is grouped: a sprint row, then (from mid 2026) team rows, then one row per piece of
 * work with its dates, the person assigned, % complete and status. Every row becomes a booking,
 * PTO and comp time become time off, team rows become teams, and names nobody on the schedule
 * has yet become people with no email and sign in off.
 *
 * Nothing is saved until the admin has seen the preview. Ids come from the row's content, so
 * uploading the same file again adds only what is new and never duplicates a row. A newer export
 * can also, if the admin leaves it ticked, remove rows an earlier import added that the sheet no
 * longer has (moved, renamed or deleted) and copy status and % complete onto rows it still has.
 * Bookings made in the app are never touched. Nothing in an import sends a notification or an email.
 */

export interface ScheduleImportBooking {
  id: Id
  row: number
  personKey: string
  title: string
  workType: WorkType
  start: string
  end: string
  allocation: number
  status: AssignmentStatus
  percentComplete: number
  onSite: boolean
  projectId: Id | null
  notes: string
  /** Already imported earlier (or edited since): left alone */
  exists: boolean
}

export interface ScheduleImportTimeOff {
  id: Id
  row: number
  personKey: string
  type: 'PTO' | 'Comp'
  label: string
  start: string
  end: string
  exists: boolean
}

export interface ScheduleImportPerson {
  /** Normalised name from the sheet */
  key: string
  name: string
  /** Matched to someone on the schedule, or null for a new person */
  userId: Id | null
  matchedName: string | null
  /** Team from the latest sprint they appear in */
  teamName: string | null
  /** Set on the person only when they have no team yet */
  setsTeam: boolean
  rows: number
}

export interface ScheduleImportSkip {
  row: number
  text: string
  reason: string
}

export interface ScheduleImportPlan {
  fileName: string
  /** First and last sprint start dates in the file */
  from: string | null
  to: string | null
  sprints: number
  bookings: ScheduleImportBooking[]
  timeOff: ScheduleImportTimeOff[]
  people: ScheduleImportPerson[]
  /** Teams the file names that do not exist yet */
  newTeams: string[]
  skipped: ScheduleImportSkip[]
  /** Rows with a person but no task: empty slots in future sprints, used only for teams */
  placeholders: number
  /**
   * Bookings and time off an earlier import added that are no longer in the file: the row was
   * moved, renamed, given to someone else or deleted in Smartsheet. Only for people in this
   * file and inside the file's dates, and never anything made in the app.
   */
  removed: ScheduleImportRemoved[]
  /** Bookings already imported whose status or % complete changed in the sheet */
  updates: ScheduleImportUpdate[]
}

export interface ScheduleImportRemoved {
  id: Id
  kind: 'booking' | 'timeOff'
  person: string
  title: string
  start: string
  end: string
}

export interface ScheduleImportUpdate {
  id: Id
  person: string
  title: string
  status: AssignmentStatus
  percentComplete: number
  was: { status: AssignmentStatus; percentComplete: number }
}

/** Ids an import gives rows: only rows that came from the sheet carry them */
const FROM_SHEET = /^fp(to)?-/

type Cells = Record<'pct' | 'task' | 'start' | 'finish' | 'assigned' | 'status' | 'pm' | 'comments' | 'allocation', CellValue>

const HEADERS: Record<keyof Cells, string[]> = {
  pct: ['% complete', 'percent complete'],
  task: ['task name', 'task'],
  start: ['start', 'start date'],
  finish: ['finish', 'end', 'finish date', 'end date'],
  assigned: ['assigned to', 'assignee', 'assigned'],
  status: ['status'],
  pm: ['project manager', 'pm'],
  comments: ['project id / comments', 'comments', 'project id'],
  allocation: ['allocation %', 'allocation'],
}

const text = (v: CellValue | undefined) => (v == null ? '' : String(v).trim())
export const personKey = (name: string) => name.toLowerCase().replace(/[^a-z]+/g, ' ').trim()
const MAX_ROWS = 20000

/** Excel date serial, or a typed date like 1/5/26 or 2026-01-05, to YYYY-MM-DD. */
export function cellDate(v: CellValue | undefined, date1904 = false): string | null {
  if (typeof v === 'number' && v > 20000 && v < 80000) return serialToISO(v, date1904)
  const s = text(v)
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(s)
  if (m) {
    const y = m[3].length === 2 ? `20${m[3]}` : m[3]
    return `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`
  }
  return null
}

const num = (v: CellValue | undefined): number | null => {
  if (v == null || v === '') return null
  const n = typeof v === 'number' ? v : Number(String(v).replace('%', '').trim())
  return Number.isFinite(n) ? n : null
}

/** 0 to 1 (Smartsheet) or 0 to 100 to a whole percent */
const percent = (v: CellValue | undefined): number | null => {
  const n = num(v)
  if (n == null) return null
  return Math.round(n <= 1 ? n * 100 : n)
}

/** Best guess at the work type from the task name. People can change it afterwards. */
export function guessWorkType(title: string): WorkType {
  const t = ` ${title.toLowerCase()} `
  const fp = /\bfp\b/.test(t)
  if (saysNoTravel(title)) return 'No Travel'
  if (/commission/.test(t)) return 'Commissioning'
  if (/punch/.test(t)) return 'Punch List'
  if (/as.?built/.test(t)) return 'As Built'
  if (/redline/.test(t)) return 'Redlines'
  if (/\bbom\b/.test(t)) return 'BOM Review'
  if (/change order|\bco\b/.test(t)) return 'Change Order'
  if (/\bifc\b/.test(t)) return fp ? 'FP IFC' : 'CD IFC'
  if (/site visit|walk ?through|survey/.test(t)) return 'Site Visit'
  if (/on.?site|install|trip|travel/.test(t)) return 'On Site'
  if (/program/.test(t)) return 'Programming'
  if (/training|class|certif/.test(t)) return 'Training'
  if (/sales|bid|proposal|estimate|kickoff/.test(t)) return 'Sales Support'
  if (/\betc\b/.test(t)) return 'ETC Updates'
  if (fp) return 'FP DI'
  if (/\bdi\b|\bcd\b|design|drawing|detail|elevation|plot|lighting/.test(t)) return 'CD DI'
  return 'Support'
}

const STATUS: Record<string, AssignmentStatus> = { complete: 'Complete', 'in progress': 'In Progress', 'not started': 'Planned' }

/** PTO, vacation and comp time are time off, not bookings */
export function timeOffType(title: string): 'PTO' | 'Comp' | null {
  if (/\b(pto|vacation|ooo|out of office|jury duty)\b/i.test(title)) return 'PTO'
  if (/\bcomp\b/i.test(title)) return 'Comp'
  return null
}

/** Short stable id from the row's content: the same row always gets the same id. */
export function contentId(prefix: string, parts: string[]): string {
  let h1 = 0x811c9dc5
  let h2 = 0x01000193
  for (const ch of parts.join('|')) {
    const c = ch.charCodeAt(0)
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0
  }
  return `${prefix}-${h1.toString(36)}${h2.toString(36)}`
}

/** Matches a sheet name to someone on the schedule: the same name, or the same last name with a short first name ("Alex" for "Alexander"). */
export function matchSchedulePerson(name: string, users: Pick<User, 'id' | 'name'>[]): Pick<User, 'id' | 'name'> | null {
  const key = personKey(name)
  const exact = users.filter((u) => personKey(u.name) === key)
  if (exact.length === 1) return exact[0]
  if (exact.length > 1) return null
  const parts = key.split(' ')
  if (parts.length < 2) return null
  const first = parts[0]
  const last = parts[parts.length - 1]
  const near = users.filter((u) => {
    const p = personKey(u.name).split(' ')
    if (p.length < 2 || p[p.length - 1] !== last) return false
    return p[0].startsWith(first) || first.startsWith(p[0])
  })
  return near.length === 1 ? near[0] : null
}

/** Rows that name a group rather than a person ("US CAD Team") */
const notAPerson = (name: string) => /\bteam\b|\bgroup\b|\btbd\b|^n\/?a$/i.test(name)

/** Reads the sheet and works out what an import would do. Nothing is saved. */
export function planScheduleImport(
  db: Pick<DemoDatabase, 'users' | 'teams' | 'assignments' | 'timeOff' | 'projects' | 'projectDirectory'>,
  sheet: Pick<Sheet, 'rows' | 'outline'>,
  fileName = 'schedule.xlsx',
  date1904 = false,
): ScheduleImportPlan {
  const { rows, outline } = sheet
  if (rows.length > MAX_ROWS) throw new Error(`This file has more than ${MAX_ROWS} rows. Export a smaller part of the sheet.`)
  const at = rows.findIndex((r) => {
    const h = r.map((c) => text(c).toLowerCase())
    return h.includes('task name') && h.some((x) => HEADERS.assigned.includes(x))
  })
  if (at === -1) throw new Error('This does not look like the FP Engineering schedule. It needs Task Name and Assigned To columns.')
  const header = rows[at].map((c) => text(c).toLowerCase())
  const col = Object.fromEntries(Object.entries(HEADERS).map(([k, names]) => [k, header.findIndex((h) => names.includes(h))])) as Record<keyof Cells, number>
  const get = (r: CellValue[]): Cells => Object.fromEntries(Object.keys(HEADERS).map((k) => [k, col[k as keyof Cells] === -1 ? null : (r[col[k as keyof Cells]] ?? null)])) as Cells

  const bookings: ScheduleImportBooking[] = []
  const timeOff: ScheduleImportTimeOff[] = []
  const skipped: ScheduleImportSkip[] = []
  const sprintStarts: string[] = []
  // Latest team each person appears under, and the sheet's spelling of each name
  const teamOf = new Map<string, string>()
  const nameOf = new Map<string, string>()
  const rowsOf = new Map<string, number>()
  const teamsSeen: string[] = []
  const seenIds = new Map<string, number>()
  const assignmentIds = new Set(db.assignments.map((a) => a.id))
  const timeOffIds = new Set(db.timeOff.map((t) => t.id))
  const projectByNumber = new Map<string, Id>()
  db.projectDirectory.forEach((p) => projectByNumber.set(p.number.toUpperCase(), p.id))
  db.projects.forEach((p) => projectByNumber.set(p.code.toUpperCase(), p.id))

  let team: string | null = null
  let placeholders = 0
  let teamLevel = -1
  const level = (i: number) => outline[i] ?? 0
  const grouped = outline.some((n) => n > 0)

  for (let i = at + 1; i < rows.length; i++) {
    const row = i + 1
    const c = get(rows[i] ?? [])
    const task = text(c.task).replace(/\s+/g, ' ')
    const assigned = text(c.assigned)
    const start = cellDate(c.start, date1904)
    const end = cellDate(c.finish, date1904) ?? start
    if (!task && !assigned) {
      // A sprint row with no name still starts a sprint when it is at the top level
      if (start && (grouped ? level(i) === 0 : false)) sprintStarts.push(start)
      continue
    }
    if (/^duration marker$/i.test(task)) continue

    if (!assigned) {
      const sprint = /^sprint\s*\d+$/i.test(task) || (grouped && level(i) === 0)
      if (sprint) {
        if (start) sprintStarts.push(start)
        team = null
        teamLevel = -1
        continue
      }
      const hasChildren = grouped ? level(i + 1) > level(i) || (level(i) > 0 && /\bteam$/i.test(task)) : /\bteam\b/i.test(task)
      if (hasChildren && (!team || level(i) <= teamLevel)) {
        team = task
        teamLevel = level(i)
        if (!teamsSeen.some((t) => t.toLowerCase() === task.toLowerCase())) teamsSeen.push(task)
        continue
      }
      if (hasChildren) continue
      skipped.push({ row, text: task, reason: /holiday/i.test(task) ? 'Holiday, already on the holiday calendar' : 'Nobody assigned' })
      continue
    }
    if (grouped && team && level(i) <= teamLevel) {
      team = null
      teamLevel = -1
    }
    // A row with only a person is a placeholder for a future sprint: it says which team they are on
    if (!task) {
      for (const raw of assigned.split(/[,;\n]/)) {
        const name = raw.trim().replace(/\s+/g, ' ')
        const key = personKey(name)
        if (!key || notAPerson(name) || name.includes('@')) continue
        nameOf.set(key, nameOf.get(key) ?? name)
        if (team) teamOf.set(key, team)
      }
      placeholders++
      continue
    }
    if (!start || !end) {
      skipped.push({ row, text: task || assigned, reason: 'No start or finish date' })
      continue
    }
    if (end < start) {
      skipped.push({ row, text: task, reason: 'Finish is before start' })
      continue
    }

    // Smartsheet puts several people in one cell, separated by commas
    for (const raw of assigned.split(/[,;\n]/)) {
      const name = raw.trim().replace(/\s+/g, ' ')
      if (!name) continue
      if (notAPerson(name) || name.includes('@')) {
        skipped.push({ row, text: `${task} (${name})`, reason: name.includes('@') ? 'Assigned to an email, not a name' : 'Assigned to a group, not a person' })
        continue
      }
      const key = personKey(name)
      if (!key) continue
      nameOf.set(key, nameOf.get(key) ?? name)
      rowsOf.set(key, (rowsOf.get(key) ?? 0) + 1)
      if (team) teamOf.set(key, team)

      const parts = [key, start, end, task.toLowerCase()]
      const base = parts.join('|')
      const n = (seenIds.get(base) ?? 0) + 1
      seenIds.set(base, n)
      if (n > 1) parts.push(String(n))

      const off = timeOffType(task)
      if (off) {
        const id = contentId('fpto', parts)
        timeOff.push({ id, row, personKey: key, type: off, label: task.slice(0, 120), start, end, exists: timeOffIds.has(id) })
        continue
      }
      const pct = percent(c.pct)
      let status = STATUS[text(c.status).toLowerCase()] ?? (pct === 100 ? 'Complete' : 'Planned')
      const percentComplete = Math.min(100, Math.max(0, pct ?? (status === 'Complete' ? 100 : 0)))
      if (percentComplete === 100 && status === 'Planned') status = 'Complete'
      const alloc = percent(c.allocation)
      const comments = text(c.comments)
      const number = /\b[A-Z0-9]{2,5}[A-Z]{5}-\d{7}\b/i.exec(comments)?.[0]?.toUpperCase()
      const pm = text(c.pm)
      const id = contentId('fp', parts)
      bookings.push({
        id,
        row,
        personKey: key,
        title: task.slice(0, 200),
        workType: guessWorkType(task),
        start,
        end,
        allocation: Math.min(100, Math.max(5, alloc ?? 100)),
        status,
        percentComplete,
        onSite: !saysNoTravel(task) && /on.?site|trip|travel/i.test(task),
        projectId: (number && projectByNumber.get(number)) || null,
        notes: [comments, pm ? `PM: ${pm}` : ''].filter(Boolean).join('\n').slice(0, 2000),
        exists: assignmentIds.has(id),
      })
    }
  }

  const people: ScheduleImportPerson[] = [...nameOf.entries()]
    .map(([key, name]) => {
      const match = matchSchedulePerson(name, db.users)
      const teamName = teamOf.get(key) ?? null
      const user = match ? db.users.find((u) => u.id === match.id) : undefined
      return { key, name, userId: match?.id ?? null, matchedName: match?.name ?? null, teamName, setsTeam: !!teamName && !user?.teamId, rows: rowsOf.get(key) ?? 0 }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
  const known = new Set(db.teams.map((t) => t.name.toLowerCase()))
  const used = new Set([...teamOf.values()].map((t) => t.toLowerCase()))
  const newTeams = teamsSeen.filter((t) => !known.has(t.toLowerCase()) && used.has(t.toLowerCase()))
  const sorted = [...new Set(sprintStarts)].sort()

  // What an earlier import added that this file no longer has, and status changes on what it has
  const nameById = new Map(db.users.map((u) => [u.id, u.name]))
  const inFile = new Set(people.flatMap((p) => (p.userId ? [p.userId] : [])))
  const rowsIn = [...bookings, ...timeOff]
  const fileIds = new Set(rowsIn.map((r) => r.id))
  const lo = [sorted[0], ...rowsIn.map((r) => r.start)].filter(Boolean).sort()[0] ?? ''
  const hi = rowsIn.map((r) => r.end).sort().at(-1) ?? ''
  const gone = (r: { id: Id; userId: Id | null; start: string }) =>
    FROM_SHEET.test(r.id) && !fileIds.has(r.id) && !!r.userId && inFile.has(r.userId) && !!lo && r.start >= lo && r.start <= hi
  const removed: ScheduleImportRemoved[] = [
    ...db.assignments.filter(gone).map((a) => ({ id: a.id, kind: 'booking' as const, person: nameById.get(a.userId) ?? '', title: a.title, start: a.start, end: a.end })),
    ...db.timeOff.filter(gone).map((t) => ({ id: t.id, kind: 'timeOff' as const, person: nameById.get(t.userId ?? '') ?? '', title: t.label, start: t.start, end: t.end })),
  ].sort((a, b) => a.start.localeCompare(b.start) || a.person.localeCompare(b.person))
  const byId = new Map(db.assignments.map((a) => [a.id, a]))
  const updates: ScheduleImportUpdate[] = bookings.flatMap((b) => {
    const a = b.exists ? byId.get(b.id) : undefined
    if (!a || (a.status === b.status && a.percentComplete === b.percentComplete)) return []
    return [{ id: b.id, person: nameById.get(a.userId) ?? '', title: a.title, status: b.status, percentComplete: b.percentComplete, was: { status: a.status, percentComplete: a.percentComplete } }]
  })

  return {
    fileName,
    from: sorted[0] ?? null,
    to: sorted[sorted.length - 1] ?? null,
    sprints: sorted.length,
    bookings,
    timeOff,
    people,
    newTeams,
    skipped,
    placeholders,
    removed,
    updates,
  }
}

export async function previewScheduleImport(fileName: string, data: ArrayBuffer): Promise<ScheduleImportPlan> {
  await latency()
  requireAdmin()
  let book: ReturnType<typeof readXlsx>
  try {
    book = readXlsx(data)
  } catch {
    throw new Error('Could not open that file. Export the sheet to Excel (.xlsx) and try again.')
  }
  const sheet =
    book.sheets.find((s) => s.rows.slice(0, 20).some((r) => r.some((c) => text(c).toLowerCase() === 'task name'))) ?? book.sheets[0]
  if (!sheet) throw new Error('The file has no sheets.')
  return planScheduleImport(read(), sheet, fileName, book.date1904)
}

export interface ScheduleImportResult {
  bookings: number
  timeOff: number
  people: number
  teams: number
  alreadyThere: number
  removed: number
  updated: number
  /** People the server would not add: their rows were left out */
  failed: { name: string; reason: string }[]
}

export interface ScheduleImportOptions {
  /** Delete `plan.removed` (rows the sheet no longer has) */
  remove?: boolean
  /** Apply `plan.updates` (status and % complete from the sheet) */
  update?: boolean
}

/**
 * Saves the plan. `skipPeople` lists new names (by key) the admin chose to leave out, with
 * their rows. New people get no email and sign in off. No notifications are sent.
 */
export async function importSchedule(
  plan: ScheduleImportPlan,
  skipPeople: string[] = [],
  options: ScheduleImportOptions = {},
): Promise<ScheduleImportResult> {
  await latency()
  requireAdmin()
  const skip = new Set(skipPeople)
  const db0 = read()
  // Match again: someone may have been added since the preview
  const people = plan.people
    .filter((p) => !skip.has(p.key))
    .map((p) => {
      const match = p.userId && db0.users.some((u) => u.id === p.userId) ? { id: p.userId } : matchSchedulePerson(p.name, db0.users)
      return { ...p, userId: match?.id ?? null }
    })
  const toCreate = people.filter((p) => !p.userId)
  const failed: ScheduleImportResult['failed'] = []
  const ids = new Map<string, Id>()
  people.forEach((p) => p.userId && ids.set(p.key, p.userId))

  if (toCreate.length) {
    if (cloudConfigured()) {
      for (let i = 0; i < toCreate.length; i += 200) {
        const batch = toCreate.slice(i, i + 200)
        const res = await callCloudFunction<{ results: { name: string; id?: string; error?: string }[] }>('schedule-people', {
          action: 'addNoEmail',
          people: batch.map((p) => ({ name: p.name, holidaySet: 'US' })),
        })
        batch.forEach((p, j) => {
          const r = res.results[j]
          if (r?.id) ids.set(p.key, r.id)
          else failed.push({ name: p.name, reason: r?.error ?? 'Not added' })
        })
      }
    } else {
      toCreate.forEach((p) => ids.set(p.key, newId('u')))
    }
  }

  const result = write((db) => {
    let teams = 0
    const teamId = (name: string): Id => {
      const found = db.teams.find((t) => t.name.toLowerCase() === name.toLowerCase())
      if (found) return found.id
      const team: Team = { id: newId('team'), name: name.slice(0, 80), focus: '', leadId: null, sortOrder: Math.max(-1, ...db.teams.map((t) => t.sortOrder)) + 1 }
      db.teams.push(team)
      teams++
      return team.id
    }
    const created = new Set(toCreate.map((p) => p.key))
    let added = 0
    for (const p of people) {
      const id = ids.get(p.key)
      if (!id) continue
      let user = db.users.find((u) => u.id === id)
      if (!user && created.has(p.key)) {
        user = {
          id,
          name: p.name,
          email: '',
          title: '',
          region: 'Faith & Performance',
          orgId: 'org-div',
          appRole: 'member',
          holidaySet: 'US',
          skills: [],
          avatarColor: '#141A55',
          teamId: null,
          signInOff: true,
        } satisfies User
        db.users.push(user)
        added++
      }
      if (user && p.teamName && !user.teamId) user.teamId = teamId(p.teamName)
    }

    const have = new Set(db.assignments.map((a) => a.id))
    let bookings = 0
    let alreadyThere = 0
    for (const b of plan.bookings) {
      const userId = ids.get(b.personKey)
      if (!userId) continue
      if (have.has(b.id)) {
        alreadyThere++
        continue
      }
      const a: Assignment = {
        id: b.id,
        userId,
        projectId: b.projectId && db.projects.some((p) => p.id === b.projectId) ? b.projectId : null,
        title: b.title,
        workType: b.workType,
        start: b.start,
        end: b.end,
        allocation: b.allocation,
        onSite: b.onSite,
        status: b.status,
        percentComplete: b.percentComplete,
        notes: b.notes,
        requestedById: null,
        approvedById: null,
      }
      db.assignments.push(a)
      have.add(b.id)
      bookings++
    }
    const haveOff = new Set(db.timeOff.map((t) => t.id))
    let off = 0
    for (const t of plan.timeOff) {
      const userId = ids.get(t.personKey)
      if (!userId) continue
      if (haveOff.has(t.id)) {
        alreadyThere++
        continue
      }
      const entry: TimeOff = { id: t.id, userId, holidaySet: null, type: t.type, label: t.label, start: t.start, end: t.end }
      db.timeOff.push(entry)
      haveOff.add(t.id)
      off++
    }
    // Rows the sheet no longer has: with the adds above, a row that moved is swapped, not doubled
    let removed = 0
    if (options.remove) {
      const drop = new Set(plan.removed.filter((r) => FROM_SHEET.test(r.id)).map((r) => r.id))
      for (const list of [db.assignments, db.timeOff] as { id: Id }[][]) {
        for (let i = list.length - 1; i >= 0; i--) {
          if (drop.has(list[i].id)) {
            list.splice(i, 1)
            removed++
          }
        }
      }
    }
    let updated = 0
    if (options.update) {
      for (const u of plan.updates) {
        const a = db.assignments.find((x) => x.id === u.id)
        if (!a || (a.status === u.status && a.percentComplete === u.percentComplete)) continue
        a.status = u.status
        a.percentComplete = u.percentComplete
        updated++
      }
    }
    return { bookings, timeOff: off, people: added, teams, alreadyThere, removed, updated, failed }
  })

  if (cloudConfigured()) {
    await flushNow()
    const error = getCloudState().error
    if (error) throw new Error(error)
  }
  return result
}
