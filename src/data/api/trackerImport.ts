import { isValid, parse } from 'date-fns'
import { now, todayISO } from '@/lib/dates'
import { readXlsx, serialToISO, type CellValue, type Sheet } from '@/lib/xlsx'
import { latency, newId, read, write } from '../store'
import type { Contact, DemoDatabase, Id, ImportBatch, Issue, IssuePerson, IssuePriority, IssueStatus, ISODate, User } from '../types'
import { CLOSED_STATUSES, issueNumber } from './issues'
import { requireCurrentUser } from './session'

/**
 * Excel import of the Project Issues Tracker workbook. Reading and mapping are
 * pure functions so they can be tested on their own; previewTrackerImport and
 * importTracker wrap them with the demo store.
 */

// ---------- Columns ----------

export const TRACKER_COLUMNS = [
  { key: 'taskNum', header: 'TASK NUM' },
  { key: 'activityArea', header: 'ACTIVITY-AREA' },
  { key: 'title', header: 'SHORT DESC' },
  { key: 'system', header: 'CONCEPT-SYST' },
  { key: 'ownerPm', header: 'OWNER-PM' },
  { key: 'reason', header: 'MOTIVE' },
  { key: 'startDate', header: 'START DATE' },
  { key: 'dueDate', header: 'DUE DATE' },
  { key: 'status', header: 'STATUS' },
  { key: 'closedDate', header: 'CLOSED' },
  { key: 'priority', header: 'PRIORITY' },
  { key: 'description', header: 'DETAILS' },
  { key: 'firstUpdate', header: 'UPDATE-NEXT' },
  { key: 'assignee', header: 'ASSIGNED TO' },
  { key: 'responsible', header: 'RESPONSIBLE' },
  { key: 'informComplete', header: 'INFORM-COMPLETE' },
  { key: 'consulted', header: 'CONSULTED' },
  { key: 'meetingAgenda', header: 'Include in Meeting Agenda' },
  { key: 'watchers', header: 'Inform (Keep in the loop)' },
] as const

export type TrackerField = (typeof TRACKER_COLUMNS)[number]['key']

const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '')
const HEADER_KEYS = new Map(TRACKER_COLUMNS.map((c) => [norm(c.header), c.key]))

export interface HeaderMatch {
  /** Zero based row index of the header row */
  row: number
  columns: Partial<Record<TrackerField, number>>
  missing: string[]
}

/** Find the header row in the first rows of a sheet. Title rows above it are fine. */
export function findHeaderRow(rows: CellValue[][]): HeaderMatch | null {
  for (let r = 0; r < Math.min(rows.length, 25); r++) {
    const columns: Partial<Record<TrackerField, number>> = {}
    ;(rows[r] ?? []).forEach((cell, c) => {
      const key = typeof cell === 'string' ? HEADER_KEYS.get(norm(cell)) : undefined
      if (key && columns[key] === undefined) columns[key] = c
    })
    if (columns.title !== undefined && Object.keys(columns).length >= 3) {
      return { row: r, columns, missing: TRACKER_COLUMNS.filter((c) => columns[c.key] === undefined).map((c) => c.header) }
    }
  }
  return null
}

/** The Tracker tab, or failing that the first sheet that has the tracker headers. */
export function pickTrackerSheet(sheets: Sheet[]): { sheet: Sheet; header: HeaderMatch } | null {
  const ordered = [...sheets.filter((s) => s.name.trim().toLowerCase() === 'tracker'), ...sheets.filter((s) => s.name.trim().toLowerCase() !== 'tracker')]
  for (const sheet of ordered) {
    const header = findHeaderRow(sheet.rows)
    if (header) return { sheet, header }
  }
  return null
}

// ---------- Values ----------

const text = (v: CellValue | undefined) => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim())
const longText = (v: CellValue | undefined) => (v == null ? '' : String(v).replace(/\r\n?/g, '\n').trim())

const DATE_FORMATS = ['M/d/yyyy', 'M/d/yy', 'yyyy-MM-dd', 'M-d-yyyy', 'MMM d, yyyy', 'MMM d yyyy', 'd-MMM-yy', 'd-MMM-yyyy', 'MMMM d, yyyy']

/** A date cell: an Excel serial or a typed date. undefined means present but unreadable. */
export function parseDateCell(v: CellValue | undefined, date1904 = false): ISODate | null | undefined {
  if (v == null || v === '') return null
  if (typeof v === 'number') return v > 0 && v < 2_958_466 ? serialToISO(v, date1904) : undefined
  if (typeof v === 'boolean') return undefined
  const s = v.trim()
  if (!s || /^(n\/?a|none|-+)$/i.test(s)) return null
  for (const f of DATE_FORMATS) {
    const d = parse(s, f, new Date(2000, 0, 1))
    if (isValid(d) && d.getFullYear() > 1990 && d.getFullYear() < 2100)
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }
  return undefined
}

const STATUS_WORDS: [RegExp, IssueStatus][] = [
  [/^\s*$|not started|^(new|open|to ?do)$/i, 'Not Started'],
  [/cancel|void|withdrawn|n\/a|not needed|dropped/i, 'Cancelled'],
  [/complete|done|closed|resolved|finished/i, 'Complete'],
  [/hold|parked|deferred/i, 'On Hold'],
  [/wait|pending|info|blocked/i, 'Waiting on Info'],
  [/progress|working|underway|active|started|wip/i, 'In Progress'],
]

/** Map a tracker STATUS to ours. known is false when we had to guess. */
export function mapStatus(raw: string): { status: IssueStatus; known: boolean } {
  for (const [re, status] of STATUS_WORDS) if (re.test(raw.trim())) return { status, known: true }
  return { status: 'Not Started', known: false }
}

/** Map a tracker PRIORITY, which may be a word or a 1 to 4 number. */
export function mapPriority(raw: string): { priority: IssuePriority; known: boolean } {
  const s = raw.trim().toLowerCase()
  if (!s) return { priority: 'Medium', known: true }
  if (/^(1|p1|critical|crit|urgent|asap)$/.test(s)) return { priority: 'Critical', known: true }
  if (/^(2|p2|high|hi|h)$/.test(s)) return { priority: 'High', known: true }
  if (/^(3|p3|medium|med|m|normal)$/.test(s)) return { priority: 'Medium', known: true }
  if (/^(4|p4|low|lo|l)$/.test(s)) return { priority: 'Low', known: true }
  return { priority: 'Medium', known: false }
}

const yes = (v: CellValue | undefined) => v === true || (typeof v === 'number' && v > 0) || /^(y|yes|x|true|1|✓|✔)$/i.test(text(v))

/** "T-0012", "T12", "12" to 12 */
export function parseTaskNum(v: CellValue | undefined): number | null {
  if (typeof v === 'number') return Number.isInteger(v) && v > 0 ? v : null
  const m = text(v).match(/^(?:T\s*-?\s*)?0*(\d{1,6})$/i)
  return m ? Number(m[1]) : null
}

/** Split a people cell: "Jordan Pike, Sam Rivera / Carla Mendes" */
export function splitNames(v: CellValue | undefined): string[] {
  return text(v)
    .split(/\s*(?:[,;/\n&+]|\band\b)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean)
}

// ---------- People ----------

export type PersonMatch = { kind: 'user' | 'contact'; id: Id; name: string }
export interface ImportPerson {
  /** As typed in the workbook */
  raw: string
  /** null: no match, so the import adds an outside contact flagged for review */
  match: PersonMatch | null
}

export interface MatchContext {
  users: Pick<User, 'id' | 'name' | 'email'>[]
  contacts: Pick<Contact, 'id' | 'name' | 'email'>[]
  /** Project team, used to settle a bare first name */
  memberIds: Id[]
}

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/[^a-z\s'.-]/g, ' ')
    .split(/[\s.]+/)
    .filter(Boolean)

/** Match a typed name to a user or contact: full name, email, "Last, First", "M. Bell", "Marcus B" or a unique first name on the team. */
export function matchPerson(raw: string, ctx: MatchContext): PersonMatch | null {
  type Candidate = PersonMatch & { email: string }
  const people: Candidate[] = [
    ...ctx.users.map((u) => ({ kind: 'user' as const, id: u.id, name: u.name, email: u.email.toLowerCase() })),
    ...ctx.contacts.map((c) => ({ kind: 'contact' as const, id: c.id, name: c.name, email: c.email.toLowerCase() })),
  ]
  const strip = (p: Candidate): PersonMatch => ({ kind: p.kind, id: p.id, name: p.name })

  const s = raw.trim()
  if (!s) return null
  if (s.includes('@')) {
    const hit = people.find((p) => p.email && p.email === s.toLowerCase())
    return hit ? strip(hit) : null
  }
  // "Bell, Marcus" reads as "Marcus Bell"
  const flipped = /^[^,]+,\s*[^,]+$/.test(s) ? s.split(',').reverse().join(' ') : s
  const typed = words(flipped)
  if (!typed.length) return null
  const full = typed.join(' ')

  const exact = people.filter((p) => words(p.name).join(' ') === full)
  if (exact.length) return strip(exact.find((p) => p.kind === 'user') ?? exact[0])

  const unique = (list: Candidate[]) => (list.length === 1 ? strip(list[0]) : null)
  if (typed.length >= 2) {
    const first = typed[0]
    const last = typed[typed.length - 1]
    // "M. Bell" or "M Bell"
    if (first.length === 1) return unique(people.filter((p) => words(p.name).at(-1) === last && words(p.name)[0]?.startsWith(first)))
    // "Marcus B"
    if (last.length === 1) return unique(people.filter((p) => words(p.name)[0] === first && words(p.name).at(-1)?.startsWith(last)))
    return null
  }
  // A single first name only counts when one person on the team has it
  const team = people.filter((p) => p.kind === 'user' && ctx.memberIds.includes(p.id))
  return unique(team.filter((p) => words(p.name)[0] === typed[0]))
}

// ---------- Rows ----------

export interface ImportProblem {
  field: TrackerField | 'row'
  level: 'error' | 'warning'
  message: string
}

export interface ImportRow {
  /** Excel row number, as the person sees it */
  rowNumber: number
  /** TASK NUM as typed */
  taskNum: string
  /** Issue number to use. Null on rows with errors. */
  seq: number | null
  title: string
  description: string
  activityArea: string
  system: string
  reason: string
  status: IssueStatus
  priority: IssuePriority
  startDate: ISODate | null
  dueDate: ISODate | null
  closedDate: ISODate | null
  firstUpdate: string
  meetingAgenda: boolean
  ownerPm: ImportPerson | null
  assignee: ImportPerson | null
  people: { role: IssuePerson['role']; person: ImportPerson }[]
  problems: ImportProblem[]
}

export type SkipReason = 'blank' | 'example'

export interface ImportPreview {
  projectId: Id
  fileName: string
  sheetName: string
  /** Excel row of the header */
  headerRow: number
  missingColumns: string[]
  rows: ImportRow[]
  skipped: { rowNumber: number; reason: SkipReason }[]
  /** Names that will become outside contacts flagged for review */
  newContacts: string[]
}

export interface PreviewContext extends MatchContext {
  projectId: Id
  projectPmId: Id
  /** Issue numbers already used on the project */
  takenSeqs: number[]
  lookups: { activityArea: string[]; system: string[]; reason: string[] }
  today: ISODate
}

/** Is this the template's sample row? */
function isExampleRow(get: (k: TrackerField) => CellValue | undefined) {
  const num = text(get('taskNum'))
  const title = text(get('title'))
  return /^(ex|e\.g\.?|example|sample)\b/i.test(num) || /^(example|e\.g\.|sample)\b[:\s-]?/i.test(title)
}

const isError = (r: ImportRow) => r.problems.some((p) => p.level === 'error')
export const rowHasErrors = isError
export const rowHasWarnings = (r: ImportRow) => !isError(r) && r.problems.some((p) => p.level === 'warning')

/** Turn sheet rows into a preview: every row with what it maps to and what is wrong with it. */
export function buildTrackerPreview(
  sheet: Sheet,
  header: HeaderMatch,
  ctx: PreviewContext,
  opts: { fileName: string; date1904?: boolean },
): ImportPreview {
  const rows: ImportRow[] = []
  const skipped: ImportPreview['skipped'] = []
  const used = new Set(ctx.takenSeqs)
  const pending: { row: ImportRow; wanted: number | null }[] = []
  const newContacts = new Map<string, string>()

  const person = (raw: string): ImportPerson => {
    const match = matchPerson(raw, ctx)
    if (!match) {
      const key = words(raw).join(' ')
      if (!newContacts.has(key)) newContacts.set(key, cleanName(raw))
    }
    return { raw, match }
  }

  const getter = (r: number) => (k: TrackerField) => {
    const c = header.columns[k]
    return c === undefined ? undefined : sheet.rows[r]?.[c]
  }
  const blank = (r: number) => TRACKER_COLUMNS.every((c) => text(getter(r)(c.key)) === '')
  // Formatted but empty rows at the bottom of the template are not worth reporting
  let last = sheet.rows.length - 1
  while (last > header.row && blank(last)) last--

  for (let r = header.row + 1; r <= last; r++) {
    const get = getter(r)
    const rowNumber = r + 1
    if (blank(r)) {
      skipped.push({ rowNumber, reason: 'blank' })
      continue
    }
    if (isExampleRow(get)) {
      skipped.push({ rowNumber, reason: 'example' })
      continue
    }

    const problems: ImportProblem[] = []
    const title = text(get('title'))
    if (!title) problems.push({ field: 'title', level: 'error', message: 'No short description. This row will not import.' })

    const date = (k: 'startDate' | 'dueDate' | 'closedDate', label: string) => {
      const v = parseDateCell(get(k), opts.date1904)
      if (v === undefined) {
        problems.push({ field: k, level: 'warning', message: `${label} "${text(get(k))}" is not a date. Left blank.` })
        return null
      }
      return v
    }
    const startDate = date('startDate', 'Start date')
    const dueDate = date('dueDate', 'Due date')
    let closedDate = date('closedDate', 'Closed date')

    const statusRaw = text(get('status'))
    const { status, known: statusKnown } = mapStatus(statusRaw)
    if (!statusKnown) problems.push({ field: 'status', level: 'warning', message: `Status "${statusRaw}" is not one we know. Set to Not Started.` })
    const closed = CLOSED_STATUSES.includes(status)
    if (closed && !closedDate) closedDate = dueDate && dueDate <= ctx.today ? dueDate : ctx.today
    if (!closed && closedDate) {
      problems.push({ field: 'closedDate', level: 'warning', message: `Has a closed date but the status is ${status}. Closed date dropped.` })
      closedDate = null
    }

    const priorityRaw = text(get('priority'))
    const { priority, known: priorityKnown } = mapPriority(priorityRaw)
    if (!priorityKnown) problems.push({ field: 'priority', level: 'warning', message: `Priority "${priorityRaw}" is not one we know. Set to Medium.` })

    const lookup = (k: 'activityArea' | 'system' | 'reason', label: string) => {
      const v = text(get(k))
      const list = ctx.lookups[k]
      const hit = list.find((x) => x.toLowerCase() === v.toLowerCase())
      if (v && !hit) problems.push({ field: k, level: 'warning', message: `${label} "${v}" is not on the project's list. Kept as typed.` })
      return hit ?? v
    }
    const activityArea = lookup('activityArea', 'Activity area')
    const system = lookup('system', 'System')
    const reason = lookup('reason', 'Motive')

    const ownerNames = splitNames(get('ownerPm'))
    let ownerPm: ImportPerson | null = null
    if (ownerNames.length) {
      ownerPm = person(ownerNames[0])
      if (ownerPm.match?.kind !== 'user') {
        problems.push({ field: 'ownerPm', level: 'warning', message: `Owner PM "${ownerNames[0]}" is not a Diversified user. The project PM owns it instead.` })
      }
    }

    const peopleRows: ImportRow['people'] = []
    const addPeople = (k: TrackerField, role: IssuePerson['role']) =>
      splitNames(get(k)).forEach((n) => peopleRows.push({ role, person: person(n) }))

    const assigneeNames = splitNames(get('assignee'))
    let assignee: ImportPerson | null = null
    if (assigneeNames.length) {
      assignee = person(assigneeNames[0])
      if (assignee.match?.kind !== 'user') {
        problems.push({
          field: 'assignee',
          level: 'warning',
          message: assignee.match
            ? `${assignee.match.name} is an outside contact, so they are added as responsible instead of assigned.`
            : `"${assigneeNames[0]}" is not a Diversified user, so they are added as responsible instead of assigned.`,
        })
        peopleRows.push({ role: 'responsible', person: assignee })
        assignee = null
      }
      assigneeNames.slice(1).forEach((n) => peopleRows.push({ role: 'responsible', person: person(n) }))
      if (assigneeNames.length > 1)
        problems.push({ field: 'assignee', level: 'warning', message: `More than one name in Assigned to. ${assigneeNames[0]} is assigned, the rest are responsible.` })
    }
    addPeople('responsible', 'responsible')
    addPeople('informComplete', 'informComplete')
    addPeople('consulted', 'consulted')
    addPeople('watchers', 'watcher')

    const unmatched = [
      ...new Set([ownerPm, ...peopleRows.map((p) => p.person)].filter((p): p is ImportPerson => !!p && !p.match).map((p) => cleanName(p.raw))),
    ]
    if (unmatched.length)
      problems.push({
        field: 'row',
        level: 'warning',
        message: `${unmatched.join(', ')} ${unmatched.length === 1 ? 'is' : 'are'} not in the directory. Added as ${unmatched.length === 1 ? 'an outside contact' : 'outside contacts'} for review.`,
      })

    const taskRaw = text(get('taskNum'))
    const wanted = parseTaskNum(get('taskNum'))
    if (taskRaw && wanted === null) problems.push({ field: 'taskNum', level: 'warning', message: `Task number "${taskRaw}" is not a number. Given the next free number.` })

    const row: ImportRow = {
      rowNumber,
      taskNum: taskRaw,
      seq: null,
      title,
      description: longText(get('description')),
      activityArea,
      system,
      reason,
      status,
      priority,
      startDate,
      dueDate,
      closedDate,
      firstUpdate: longText(get('firstUpdate')),
      meetingAgenda: yes(get('meetingAgenda')),
      ownerPm,
      assignee,
      people: peopleRows,
      problems,
    }
    rows.push(row)
    pending.push({ row, wanted })
  }

  // Keep original numbers where they are free, then number the rest after the highest
  pending.forEach((p) => {
    if (isError(p.row) || p.wanted === null) return
    if (used.has(p.wanted)) return
    used.add(p.wanted)
    p.row.seq = p.wanted
  })
  let next = Math.max(0, ...used)
  pending.forEach((p) => {
    if (isError(p.row) || p.row.seq !== null) return
    next += 1
    used.add(next)
    p.row.seq = next
    if (p.wanted !== null)
      p.row.problems.push({
        field: 'taskNum',
        level: 'warning',
        message: `${issueNumber(p.wanted)} is already used on this project or earlier in the sheet. Imports as ${issueNumber(next)}.`,
      })
  })

  return {
    projectId: ctx.projectId,
    fileName: opts.fileName,
    sheetName: sheet.name,
    headerRow: header.row + 1,
    missingColumns: header.missing,
    rows,
    skipped,
    newContacts: [...newContacts.values()],
  }
}

/** "Rick Alvarez (GC super)" to "Rick Alvarez" */
const cleanName = (raw: string) => raw.replace(/\(.*?\)/g, '').replace(/\s+/g, ' ').trim() || raw.trim()

export function previewContext(db: DemoDatabase, projectId: Id): PreviewContext {
  const project = db.projects.find((p) => p.id === projectId)
  if (!project) throw new Error('Project not found')
  const list = (name: 'activityArea' | 'system' | 'reason') =>
    db.lookups.filter((l) => l.list === name && (l.projectId === null || l.projectId === projectId)).map((l) => l.value)
  return {
    projectId,
    projectPmId: project.pmId,
    users: db.users,
    contacts: db.contacts,
    memberIds: db.projectMembers.filter((m) => m.projectId === projectId).map((m) => m.userId),
    takenSeqs: db.issues.filter((i) => i.projectId === projectId).map((i) => i.seq),
    lookups: { activityArea: list('activityArea'), system: list('system'), reason: list('reason') },
    today: todayISO(),
  }
}

/** Read a workbook and build the preview against the project as it is now. */
export function previewFromWorkbook(db: DemoDatabase, projectId: Id, fileName: string, data: ArrayBuffer | Uint8Array): ImportPreview {
  const workbook = readXlsx(data)
  const found = pickTrackerSheet(workbook.sheets)
  if (!found) throw new Error('No Tracker tab found. The sheet needs the tracker headers, such as TASK NUM and SHORT DESC.')
  return buildTrackerPreview(found.sheet, found.header, previewContext(db, projectId), { fileName, date1904: workbook.date1904 })
}

// ---------- Async api ----------

export async function previewTrackerImport(projectId: Id, fileName: string, data: ArrayBuffer | Uint8Array): Promise<ImportPreview> {
  await latency()
  return previewFromWorkbook(read(), projectId, fileName, data)
}

/** Save every row without errors as one batch. Reruns the preview checks against the live project first. */
export async function importTracker(preview: ImportPreview): Promise<ImportBatch> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const project = db.projects.find((p) => p.id === preview.projectId)
    if (!project) throw new Error('Project not found')
    const good = preview.rows.filter((r) => !rowHasErrors(r) && r.seq !== null)
    if (!good.length) throw new Error('No rows to import')

    // Someone may have logged an issue since the preview: renumber any clash
    const taken = new Set(db.issues.filter((i) => i.projectId === project.id).map((i) => i.seq))
    let next = Math.max(0, ...taken, ...good.map((r) => r.seq ?? 0))
    const nowIso = now().toISOString()
    const batchId = newId('imp')
    const contactIds: Id[] = []
    const contactByName = new Map<string, Id>()

    const resolve = (p: ImportPerson): { personId: Id; personKind: 'user' | 'contact' } => {
      if (p.match) return { personId: p.match.id, personKind: p.match.kind }
      const name = cleanName(p.raw)
      const key = words(name).join(' ')
      let id = contactByName.get(key)
      if (!id) {
        id = newId('c')
        db.contacts.push({ id, name, email: '', company: 'Unknown', role: `From ${preview.fileName}`, needsReview: true })
        contactIds.push(id)
        contactByName.set(key, id)
      }
      return { personId: id, personKind: 'contact' }
    }

    const issueIds = good.map((row) => {
      let seq = row.seq as number
      if (taken.has(seq)) seq = ++next
      taken.add(seq)
      const id = newId('i')
      const owner = row.ownerPm?.match?.kind === 'user' ? row.ownerPm.match.id : project.pmId
      const created = row.startDate ? `${row.startDate}T09:00:00.000Z` : nowIso
      const issue: Issue = {
        id,
        projectId: project.id,
        seq,
        title: row.title,
        description: row.description,
        activityArea: row.activityArea,
        system: row.system,
        reason: row.reason,
        locationId: null,
        priority: row.priority,
        status: row.status,
        startDate: row.startDate,
        dueDate: row.dueDate,
        closedDate: row.closedDate,
        // UPDATE-NEXT is both the first update and, while open, the next step
        nextStep: CLOSED_STATUSES.includes(row.status) ? '' : row.firstUpdate.split('\n')[0],
        ownerPmId: owner,
        assigneeId: row.assignee?.match?.kind === 'user' ? row.assignee.match.id : null,
        meetingAgenda: row.meetingAgenda,
        clientVisible: false,
        tags: ['imported'],
        documentRevisionId: null,
        blockedByIssueIds: [],
        createdAt: created < nowIso ? created : nowIso,
        createdById: me.id,
        updatedAt: nowIso,
        updatedById: me.id,
      }
      db.issues.push(issue)

      const seen = new Set<string>()
      row.people.forEach(({ role, person }) => {
        const ref = resolve(person)
        const key = `${ref.personId}:${role}`
        if (seen.has(key)) return
        seen.add(key)
        db.issuePeople.push({ issueId: id, role, ...ref })
      })
      if (row.ownerPm && row.ownerPm.match?.kind !== 'user') {
        // The owner the sheet named is kept in the loop even though they cannot own it
        const ref = resolve(row.ownerPm)
        if (!seen.has(`${ref.personId}:watcher`)) db.issuePeople.push({ issueId: id, role: 'watcher', ...ref })
      }

      db.activity.push({
        id: newId('a'),
        entity: 'issue',
        entityId: id,
        projectId: project.id,
        actorId: me.id,
        action: 'imported',
        field: 'source',
        oldValue: null,
        newValue: `${preview.fileName}, row ${row.rowNumber}${row.taskNum ? `, ${row.taskNum}` : ''}`,
        at: nowIso,
      })
      if (row.firstUpdate)
        db.comments.push({ id: newId('cm'), issueId: id, authorId: me.id, body: row.firstUpdate, mentionIds: [], createdAt: nowIso })
      return id
    })

    const batch: ImportBatch = {
      id: batchId,
      projectId: project.id,
      fileName: preview.fileName,
      sheetName: preview.sheetName,
      importedById: me.id,
      importedAt: nowIso,
      issueIds,
      contactIds,
      skippedRows: preview.skipped.length + (preview.rows.length - good.length),
      undoneAt: null,
      undoneById: null,
    }
    db.imports.push(batch)
    return batch
  })
}

/** Remove exactly what one import created: its issues and everything hanging off them, and contacts nothing else uses. */
export async function undoImport(batchId: Id): Promise<ImportBatch> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const batch = db.imports.find((b) => b.id === batchId)
    if (!batch) throw new Error('Import not found')
    if (batch.undoneAt) throw new Error('This import was already undone')
    const ids = new Set(batch.issueIds)
    db.issues = db.issues.filter((i) => !ids.has(i.id))
    db.issues.forEach((i) => {
      if (i.blockedByIssueIds.some((b) => ids.has(b))) i.blockedByIssueIds = i.blockedByIssueIds.filter((b) => !ids.has(b))
    })
    db.issuePeople = db.issuePeople.filter((p) => !ids.has(p.issueId))
    db.comments = db.comments.filter((c) => !ids.has(c.issueId))
    db.attachments = db.attachments.filter((a) => !ids.has(a.issueId))
    db.activity = db.activity.filter((a) => !(a.entity === 'issue' && ids.has(a.entityId)))
    const links = [...ids].map((id) => `/issues/${id}`)
    db.notifications = db.notifications.filter((n) => !links.some((l) => n.link.endsWith(l)))

    batch.undoneAt = now().toISOString()
    batch.undoneById = me.id

    // Contacts an undone import created go once no issue uses them. A later
    // import can reuse an earlier one's contact, so check every undone batch.
    const stillUsed = new Set(db.issuePeople.map((p) => p.personId))
    const removable = new Set(db.imports.filter((b) => b.undoneAt).flatMap((b) => b.contactIds).filter((c) => !stillUsed.has(c)))
    db.contacts = db.contacts.filter((c) => !removable.has(c.id))
    return batch
  })
}

export interface ImportSummary extends ImportBatch {
  importedByName: string
  undoneByName: string | null
}

export async function listImports(projectId: Id): Promise<ImportSummary[]> {
  await latency()
  const db = read()
  const name = (id: Id | null) => (id ? (db.users.find((u) => u.id === id)?.name ?? 'Unknown') : null)
  return db.imports
    .filter((b) => b.projectId === projectId)
    .sort((a, b) => b.importedAt.localeCompare(a.importedAt))
    .map((b) => ({ ...b, importedByName: name(b.importedById) ?? 'Unknown', undoneByName: name(b.undoneById) }))
}

/** Where the sample tracker workbook is served from */
export const SAMPLE_TRACKER_URL = '/samples/project-issues-tracker-sample.xlsx'
