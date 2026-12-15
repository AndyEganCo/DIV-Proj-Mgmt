import { readXlsx, serialToISO, type CellValue, type Sheet } from '@/lib/xlsx'
import { latency, newId, read, write } from '../store'
import type { DemoDatabase, ISODate, Project, ProjectD365Info, ProjectMember, ProjectRole } from '../types'
import { matchPersonByName } from './nameMatch'
import { isDivStaff } from './people'
import { PROJECT_ID_PATTERN } from './projects'
import { requireAdmin } from './session'

/**
 * Admins add and update projects from a D365 Projects list export (Projects > All projects >
 * Export to Excel). Rows are matched on the D365 Project ID: new IDs are added, known ones get
 * their name, client and D365 fields refreshed. Issues, teams and everything else the hub owns
 * are never touched, except that the people D365 names join the team: the program manager as
 * PM, the project coordinator as PC and the design engineer (when the export has that column)
 * as the engineer of record. Names are matched to staff profiles; a name that fits nobody, or
 * more than one person, is reported and nobody is added for it. Nobody is ever removed.
 * Reading and planning are pure so they can be tested on their own.
 */

export const D365_PROJECT_COLUMNS = [
  { key: 'number', header: 'Project ID' },
  { key: 'name', header: 'Project name' },
  { key: 'customerName', header: 'Customer name' },
  { key: 'legalEntity', header: 'Legal entity' },
  { key: 'contractId', header: 'Project contract ID' },
  { key: 'projectType', header: 'Project type' },
  { key: 'status', header: 'Project Status' },
  { key: 'stage', header: 'Project stage' },
  { key: 'salesEngineer', header: 'Sales engineer' },
  { key: 'actualStart', header: 'Actual start date' },
  { key: 'actualEnd', header: 'Actual end date' },
  { key: 'coordinator', header: 'Project coordinator' },
  { key: 'programManager', header: 'Program manager' },
  // Not in the default All projects grid: add these columns in D365 before exporting
  { key: 'projectManager', header: 'Project manager' },
  { key: 'designEngineer', header: 'Design engineer' },
] as const

type Field = (typeof D365_PROJECT_COLUMNS)[number]['key']

/** Other headers some D365 grids use for the same column */
const HEADER_ALIASES: [string, Field][] = [
  ['Engineer of record', 'designEngineer'],
  ['EOR', 'designEngineer'],
]

/** Limits that keep one upload sane: a D365 export is a few hundred rows at most. */
export const PROJECT_IMPORT_MAX_BYTES = 5 * 1024 * 1024
export const PROJECT_IMPORT_MAX_ROWS = 2000
const MAX_TEXT = 120

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
const HEADER_KEYS = new Map<string, Field>([...D365_PROJECT_COLUMNS.map((c): [string, Field] => [norm(c.header), c.key]), ...HEADER_ALIASES.map(([h, k]): [string, Field] => [norm(h), k])])

/** One cleaned row of the export. */
export interface D365ProjectRow {
  /** Excel row number, for messages */
  row: number
  number: string
  name: string
  customerName: string
  info: Omit<ProjectD365Info, 'importedAt'>
}

export type ProjectImportAction = 'add' | 'update' | 'same' | 'skip'

export interface ProjectImportLine {
  row: number
  number: string
  name: string
  customerName: string
  action: ProjectImportAction
  /** Why a row is skipped */
  reason?: string
  /** Fields that change on an update, by label */
  changes?: string[]
  /** The parsed row, for add and update, and for a project whose team gets someone */
  data?: D365ProjectRow
  /** People who join the team (or get their D365 role) */
  team?: TeamChange[]
  /** Names from D365 nobody could be matched to */
  unmatched?: UnmatchedName[]
}

export type TeamSlot = 'pm' | 'pc' | 'eor'

export const TEAM_SLOT_LABEL: Record<TeamSlot, string> = { pm: 'PM', pc: 'PC', eor: 'EOR' }

export interface TeamChange {
  slot: TeamSlot
  userId: string
  name: string
  /** add: joins the team. role: already on it, gets this role or the EOR mark */
  kind: 'add' | 'role'
}

export interface UnmatchedName {
  slot: TeamSlot
  name: string
  reason: string
}

export interface ProjectImportPreview {
  fileName: string
  sheetName: string
  lines: ProjectImportLine[]
}

/** Text from a cell: one line, no control characters, capped. */
function text(v: CellValue | undefined): string {
  if (v == null || typeof v === 'boolean') return ''
  // eslint-disable-next-line no-control-regex
  return String(v).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT)
}

const orNull = (s: string) => (s ? s : null)

function date(v: CellValue | undefined, date1904: boolean): ISODate | null {
  if (typeof v === 'number' && v > 0 && v < 100_000) return serialToISO(v, date1904)
  const s = text(v)
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10)
  const us = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/)
  if (us) return `${us[3]}-${us[1].padStart(2, '0')}-${us[2].padStart(2, '0')}`
  return null
}

/** Finds the export's header row (it is the first row in a D365 export, but title rows are fine). */
function findHeader(rows: CellValue[][]): { row: number; columns: Partial<Record<Field, number>> } | null {
  for (let r = 0; r < Math.min(rows.length, 10); r++) {
    const columns: Partial<Record<Field, number>> = {}
    ;(rows[r] ?? []).forEach((cell, c) => {
      const key = typeof cell === 'string' ? HEADER_KEYS.get(norm(cell)) : undefined
      if (key && columns[key] === undefined) columns[key] = c
    })
    if (columns.number !== undefined && columns.name !== undefined) return { row: r, columns }
  }
  return null
}

/** Reads the export into rows. Throws a plain message when the file is not a D365 Projects export. */
export function readD365ProjectsExport(sheets: Sheet[], date1904 = false): { sheetName: string; rows: D365ProjectRow[] } {
  for (const sheet of sheets) {
    const header = findHeader(sheet.rows)
    if (!header) continue
    const body = sheet.rows.slice(header.row + 1)
    if (body.length > PROJECT_IMPORT_MAX_ROWS) throw new Error(`This file has more than ${PROJECT_IMPORT_MAX_ROWS} rows. Filter the export in D365 and try again.`)
    const at = (cells: CellValue[], key: Field) => (header.columns[key] === undefined ? undefined : cells[header.columns[key]!])
    const rows: D365ProjectRow[] = []
    body.forEach((cells, i) => {
      if (!cells.some((c) => c != null && c !== '')) return
      const t = (key: Field) => text(at(cells, key))
      rows.push({
        row: header.row + i + 2,
        number: t('number').toUpperCase(),
        name: t('name'),
        customerName: t('customerName'),
        info: {
          status: orNull(t('status')),
          stage: orNull(t('stage')),
          projectType: orNull(t('projectType')),
          legalEntity: orNull(t('legalEntity')),
          contractId: orNull(t('contractId')),
          customerName: orNull(t('customerName')),
          salesEngineer: orNull(t('salesEngineer')),
          coordinator: orNull(t('coordinator')),
          programManager: orNull(t('programManager')),
          ...(header.columns.projectManager !== undefined ? { projectManager: orNull(t('projectManager')) } : {}),
          ...(header.columns.designEngineer !== undefined ? { designEngineer: orNull(t('designEngineer')) } : {}),
          actualStart: date(at(cells, 'actualStart'), date1904),
          actualEnd: date(at(cells, 'actualEnd'), date1904),
        },
      })
    })
    return { sheetName: sheet.name, rows }
  }
  throw new Error('This does not look like a D365 Projects export. It needs a Project ID and a Project name column.')
}

const INFO_LABELS: Record<keyof Omit<ProjectD365Info, 'importedAt' | 'customerName'>, string> = {
  status: 'D365 status',
  stage: 'D365 stage',
  projectType: 'Project type',
  legalEntity: 'Legal entity',
  contractId: 'Contract ID',
  salesEngineer: 'Sales engineer',
  coordinator: 'Coordinator',
  programManager: 'Program manager',
  projectManager: 'Project manager',
  designEngineer: 'Design engineer',
  actualStart: 'Actual start',
  actualEnd: 'Actual end',
}


const SLOT_ROLE: Record<TeamSlot, ProjectRole> = { pm: 'pm', pc: 'pc', eor: 'de' }

/**
 * Who the D365 names put on a project's team. Someone already on the team keeps their place; a
 * Viewer gets the D365 role, and a DE named as design engineer gets the EOR mark when the
 * project has no EOR yet. One EOR per project: a second one is never added.
 */
export function planTeamChanges(
  db: Pick<DemoDatabase, 'users' | 'projectMembers'>,
  projectId: string | null,
  info: Pick<ProjectD365Info, 'projectManager' | 'coordinator' | 'designEngineer'>,
): { team: TeamChange[]; unmatched: UnmatchedName[] } {
  const staff = db.users.filter(isDivStaff)
  const members = projectId ? db.projectMembers.filter((m) => m.projectId === projectId) : []
  const team: TeamChange[] = []
  const unmatched: UnmatchedName[] = []
  const slots: [TeamSlot, string | null | undefined][] = [
    // The PM is the D365 Project manager. The Program manager is kept as a detail only.
    ['pm', info.projectManager],
    ['pc', info.coordinator],
    ['eor', info.designEngineer],
  ]
  for (const [slot, name] of slots) {
    if (!name) continue
    const found = matchPersonByName(name, staff)
    if (found.kind === 'none') {
      unmatched.push({ slot, name, reason: 'No one in the hub by that name' })
      continue
    }
    if (found.kind === 'ambiguous') {
      unmatched.push({ slot, name, reason: `Could be ${found.users.map((u) => u.name).join(' or ')}` })
      continue
    }
    const user = found.user
    if (team.some((c) => c.userId === user.id)) continue
    const member = members.find((m) => m.userId === user.id)
    if (slot === 'eor') {
      const eor = members.find((m) => m.eor)
      if (eor) continue
      if (!member) team.push({ slot, userId: user.id, name: user.name, kind: 'add' })
      else if (member.role === 'de' || member.role === 'viewer') team.push({ slot, userId: user.id, name: user.name, kind: 'role' })
      continue
    }
    if (!member) team.push({ slot, userId: user.id, name: user.name, kind: 'add' })
    else if (member.role === 'viewer') team.push({ slot, userId: user.id, name: user.name, kind: 'role' })
  }
  return { team, unmatched }
}

/** Puts the planned people on the team. Call inside write(). */
export function applyTeamChanges(db: DemoDatabase, project: Project, team: TeamChange[]) {
  for (const c of team) {
    const role = SLOT_ROLE[c.slot]
    let member = db.projectMembers.find((m) => m.projectId === project.id && m.userId === c.userId)
    if (!member) {
      member = { projectId: project.id, userId: c.userId, role, source: 'd365' } satisfies ProjectMember
      db.projectMembers.push(member)
    } else if (member.role === 'viewer') {
      member.role = role
    }
    if (c.slot === 'eor' && !db.projectMembers.some((m) => m.projectId === project.id && m.eor)) member.eor = true
    if (c.slot === 'pm' && !project.pmId) project.pmId = c.userId
    if (c.slot === 'pc' && !project.coordinatorId) project.coordinatorId = c.userId
  }
}

/** What importing these rows would do to the hub's projects. */
export function planProjectImport(db: Pick<DemoDatabase, 'projects' | 'organizations' | 'users' | 'projectMembers'>, rows: D365ProjectRow[]): ProjectImportLine[] {
  const seen = new Set<string>()
  return rows.map((r): ProjectImportLine => {
    const base = { row: r.row, number: r.number, name: r.name, customerName: r.customerName }
    if (!r.number) return { ...base, action: 'skip', reason: 'No Project ID' }
    if (!PROJECT_ID_PATTERN.test(r.number)) return { ...base, action: 'skip', reason: 'Project ID is not a D365 ID' }
    if (seen.has(r.number)) return { ...base, action: 'skip', reason: 'Listed twice in this file' }
    seen.add(r.number)
    if (!r.name) return { ...base, action: 'skip', reason: 'No project name' }
    if (!r.customerName) return { ...base, action: 'skip', reason: 'No customer name' }
    const existing = db.projects.find((p) => p.number.toUpperCase() === r.number)
    const { team, unmatched } = planTeamChanges(db, existing?.id ?? null, r.info)
    const people = { ...(team.length ? { team } : {}), ...(unmatched.length ? { unmatched } : {}) }
    if (!existing) return { ...base, action: 'add', data: r, ...people }
    const changes: string[] = []
    if (existing.name !== r.name) changes.push('Name')
    const client = db.organizations.find((o) => o.id === existing.clientOrgId)
    if ((client?.name ?? '').toLowerCase() !== r.customerName.toLowerCase()) changes.push('Client')
    for (const key of Object.keys(INFO_LABELS) as (keyof typeof INFO_LABELS)[]) {
      // An export without the Project manager or Design engineer column leaves the one we have alone
      if ((key === 'designEngineer' || key === 'projectManager') && !(key in r.info)) continue
      if ((existing.d365?.[key] ?? null) !== (r.info[key] ?? null)) changes.push(INFO_LABELS[key])
    }
    if (changes.length) return { ...base, action: 'update', changes, data: r, ...people }
    return team.length ? { ...base, action: 'same', data: r, ...people } : { ...base, action: 'same', ...people }
  })
}

/** Reads an uploaded export and shows what would change. Nothing is saved. Admins only. */
export async function previewProjectImport(fileName: string, data: ArrayBuffer): Promise<ProjectImportPreview> {
  await latency()
  requireAdmin()
  if (!/\.xlsx$/i.test(fileName)) throw new Error('Upload the .xlsx file that D365 exports.')
  if (data.byteLength > PROJECT_IMPORT_MAX_BYTES) throw new Error('This file is over 5 MB. A D365 Projects export is much smaller, so check it is the right file.')
  const workbook = readXlsx(data)
  const { sheetName, rows } = readD365ProjectsExport(workbook.sheets, workbook.date1904)
  if (!rows.length) throw new Error('This export has no project rows.')
  return { fileName, sheetName, lines: planProjectImport(read(), rows) }
}

export interface ProjectImportResult {
  added: number
  updated: number
  /** People put on teams (added, or given their D365 role) */
  teamChanges: number
}

/**
 * Saves a preview: adds new projects and refreshes known ones. The plan is worked out again
 * against the current data, so a project someone else added in the meantime is updated, not
 * added twice. Admins only (the database enforces this too).
 */
export async function importProjects(preview: ProjectImportPreview): Promise<ProjectImportResult> {
  await latency()
  const me = requireAdmin()
  return write((db) => {
    const rows = preview.lines.flatMap((l) => (l.data ? [l.data] : []))
    const lines = planProjectImport(db, rows)
    const at = new Date().toISOString()
    const today = at.slice(0, 10)
    let added = 0
    let updated = 0
    let teamChanges = 0
    const clientFor = (name: string) => {
      let client = db.organizations.find((o) => o.kind === 'client' && o.name.toLowerCase() === name.toLowerCase())
      if (!client) {
        client = { id: newId('org'), name, kind: 'client' }
        db.organizations.push(client)
      }
      return client.id
    }
    for (const line of lines) {
      const r = line.data
      if (!r) continue
      const team = line.team ?? []
      if (line.action === 'same') {
        const p = db.projects.find((x) => x.number.toUpperCase() === r.number)
        if (p && team.length) {
          applyTeamChanges(db, p, team)
          teamChanges += team.length
        }
        continue
      }
      if (line.action !== 'add' && line.action !== 'update') continue
      const prior = db.projects.find((x) => x.number.toUpperCase() === r.number)?.d365
      // Keep the project manager and design engineer we have when this export has no such column
      const keep = {
        ...(!('projectManager' in r.info) && prior?.projectManager ? { projectManager: prior.projectManager } : {}),
        ...(!('designEngineer' in r.info) && prior?.designEngineer ? { designEngineer: prior.designEngineer } : {}),
      }
      const d365: ProjectD365Info = { ...r.info, ...keep, importedAt: at }
      if (line.action === 'add') {
        const start = r.info.actualStart ?? today
        const project: Project = {
          id: newId('p'),
          number: r.number,
          code: r.number,
          name: r.name,
          clientOrgId: clientFor(r.customerName),
          siteAddress: '',
          region: me.region,
          stage: r.info.status === 'Close-out' || r.info.status === 'Complete' ? 'closeout' : 'engineering',
          startDate: start,
          installDate: start,
          substantialCompletion: r.info.actualEnd ?? start,
          pmId: '',
          sharePointUrl: '',
          color: '#141A55',
          d365,
        }
        db.projects.push(project)
        applyTeamChanges(db, project, team)
        teamChanges += team.length
        added++
      } else {
        const p = db.projects.find((x) => x.number.toUpperCase() === r.number)
        if (!p) continue
        p.name = r.name
        p.clientOrgId = clientFor(r.customerName)
        p.d365 = d365
        applyTeamChanges(db, p, team)
        teamChanges += team.length
        updated++
      }
    }
    return { added, updated, teamChanges }
  })
}
