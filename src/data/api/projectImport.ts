import { readXlsx, serialToISO, type CellValue, type Sheet } from '@/lib/xlsx'
import { latency, newId, read, write } from '../store'
import type { DemoDatabase, ISODate, Project, ProjectD365Info } from '../types'
import { PROJECT_ID_PATTERN } from './projects'
import { requireAdmin } from './session'

/**
 * Admins add and update projects from a D365 Projects list export (Projects > All projects >
 * Export to Excel). Rows are matched on the D365 Project ID: new IDs are added, known ones get
 * their name, client and D365 fields refreshed. Issues, teams and everything else the hub owns
 * are never touched, except that the D365 program manager joins the team as PM when they have
 * a hub account. Reading and planning are pure so they can be tested on their own.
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
] as const

type Field = (typeof D365_PROJECT_COLUMNS)[number]['key']

/** Limits that keep one upload sane: a D365 export is a few hundred rows at most. */
export const PROJECT_IMPORT_MAX_BYTES = 5 * 1024 * 1024
export const PROJECT_IMPORT_MAX_ROWS = 2000
const MAX_TEXT = 120

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
const HEADER_KEYS = new Map<string, Field>(D365_PROJECT_COLUMNS.map((c) => [norm(c.header), c.key]))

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
  /** The parsed row, for add and update */
  data?: D365ProjectRow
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
  actualStart: 'Actual start',
  actualEnd: 'Actual end',
}

/** What importing these rows would do to the hub's projects. */
export function planProjectImport(db: Pick<DemoDatabase, 'projects' | 'organizations'>, rows: D365ProjectRow[]): ProjectImportLine[] {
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
    if (!existing) return { ...base, action: 'add', data: r }
    const changes: string[] = []
    if (existing.name !== r.name) changes.push('Name')
    const client = db.organizations.find((o) => o.id === existing.clientOrgId)
    if ((client?.name ?? '').toLowerCase() !== r.customerName.toLowerCase()) changes.push('Client')
    for (const key of Object.keys(INFO_LABELS) as (keyof typeof INFO_LABELS)[]) {
      if ((existing.d365?.[key] ?? null) !== r.info[key]) changes.push(INFO_LABELS[key])
    }
    return changes.length ? { ...base, action: 'update', changes, data: r } : { ...base, action: 'same' }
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
    const clientFor = (name: string) => {
      let client = db.organizations.find((o) => o.kind === 'client' && o.name.toLowerCase() === name.toLowerCase())
      if (!client) {
        client = { id: newId('org'), name, kind: 'client' }
        db.organizations.push(client)
      }
      return client.id
    }
    /** D365 names the program manager: when that person has a hub account, they join the team as PM. */
    const addProgramManager = (project: Project) => {
      const name = project.d365?.programManager?.toLowerCase().replace(/\s+/g, ' ')
      const user = name ? db.users.find((u) => u.name.toLowerCase().replace(/\s+/g, ' ') === name) : undefined
      if (!user) return
      if (!db.projectMembers.some((m) => m.projectId === project.id && m.userId === user.id)) db.projectMembers.push({ projectId: project.id, userId: user.id, role: 'pm' })
      if (!project.pmId) project.pmId = user.id
    }
    for (const line of lines) {
      const r = line.data
      if (!r || (line.action !== 'add' && line.action !== 'update')) continue
      const d365: ProjectD365Info = { ...r.info, importedAt: at }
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
        addProgramManager(project)
        added++
      } else {
        const p = db.projects.find((x) => x.number.toUpperCase() === r.number)
        if (!p) continue
        p.name = r.name
        p.clientOrgId = clientFor(r.customerName)
        p.d365 = d365
        addProgramManager(p)
        updated++
      }
    }
    return { added, updated }
  })
}
