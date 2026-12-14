import { readXlsx, type CellValue } from '@/lib/xlsx'
import { callCloudFunction, cloudConfigured } from '../cloud/sync'
import { latency, newId, read, write } from '../store'
import type { DemoDatabase, Region, User } from '../types'
import { REGIONS } from './people'
import { STAFF_DOMAIN, type NewPersonInput } from './scheduleSetup'
import { requireAdmin } from './session'

/**
 * Adding many people to the team schedule from Excel. Admins download a template, fill one row
 * per person and upload it. Every row is checked and shown before anything is saved; people are
 * added with sign in off, the same as adding one at a time.
 */

export const PEOPLE_TEMPLATE_HEADERS = ['Name', 'Email', 'Title', 'Team', 'Holidays', 'Region', 'Phone'] as const
export const PEOPLE_IMPORT_MAX_ROWS = 200

export interface PeopleTemplate {
  fileName: string
  sheetName: string
  headers: readonly string[]
  /** One example row, so the columns are clear */
  example: string[]
  /** Allowed values, for the notes under the table */
  notes: string[]
}

export function peopleTemplate(db: Pick<DemoDatabase, 'teams'>): PeopleTemplate {
  const teams = [...db.teams].sort((a, b) => a.sortOrder - b.sortOrder).map((t) => t.name)
  return {
    fileName: 'Team schedule people template.xlsx',
    sheetName: 'People',
    headers: PEOPLE_TEMPLATE_HEADERS,
    example: ['Jane Example', `jane.example${STAFF_DOMAIN}`, 'Design Engineer', teams[0] ?? '', 'US', 'Faith & Performance', ''],
    notes: [
      `Email must end in ${STAFF_DOMAIN}. People already on the schedule are skipped.`,
      `Team: ${teams.length ? teams.join(', ') : 'add teams on the Setup page first'}, or leave it blank.`,
      'Holidays: US or India. Blank means US.',
      `Region: ${REGIONS.join(', ')}. Blank follows the holidays.`,
      'Delete the example row before you upload.',
    ],
  }
}

export async function getPeopleTemplate(): Promise<PeopleTemplate> {
  await latency()
  requireAdmin()
  return peopleTemplate(read())
}

export interface PeopleImportLine {
  /** Excel row number */
  row: number
  action: 'add' | 'skip' | 'error'
  /** Why a row is skipped or cannot be added */
  reason?: string
  person: NewPersonInput & { phone: string }
  teamName: string
}

export interface PeopleImportPreview {
  fileName: string
  lines: PeopleImportLine[]
}

const text = (v: CellValue | undefined) => (v == null ? '' : String(v).trim())
const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '')

function holidaysFrom(v: string): User['holidaySet'] | null {
  const s = norm(v)
  if (!s || s === 'us' || s === 'usa' || s === 'unitedstates') return 'US'
  if (s === 'in' || s === 'india' || s === 'ind') return 'IN'
  return null
}

/** Reads template rows. Finds the header row by its Name and Email columns, in any order. */
export function readPeopleSheet(rows: CellValue[][]): { row: number; cells: Record<(typeof PEOPLE_TEMPLATE_HEADERS)[number], string> }[] {
  const at = rows.findIndex((r) => {
    const names = r.map((c) => norm(text(c)))
    return names.includes('name') && names.includes('email')
  })
  if (at === -1) throw new Error('This does not look like the people template. It needs a Name and an Email column.')
  const header = rows[at].map((c) => norm(text(c)))
  // Holidays also reads a "Holiday calendar" column
  const col = (h: string) => (h === 'Holidays' && !header.includes('holidays') ? header.indexOf('holidaycalendar') : header.indexOf(norm(h)))
  const body = rows.slice(at + 1)
  const out: ReturnType<typeof readPeopleSheet> = []
  body.forEach((cells, i) => {
    if (!cells.some((c) => text(c) !== '')) return
    const get = (h: string) => (col(h) === -1 ? '' : text(cells[col(h)]))
    out.push({
      row: at + i + 2,
      cells: Object.fromEntries(PEOPLE_TEMPLATE_HEADERS.map((h) => [h, get(h)])) as never,
    })
  })
  if (out.length > PEOPLE_IMPORT_MAX_ROWS) throw new Error(`This file has more than ${PEOPLE_IMPORT_MAX_ROWS} people. Split it and upload each part.`)
  return out
}

/** What uploading these rows would do. Nothing is saved. */
export function planPeopleImport(db: Pick<DemoDatabase, 'users' | 'teams'>, rows: ReturnType<typeof readPeopleSheet>): PeopleImportLine[] {
  const existing = new Set(db.users.map((u) => u.email.toLowerCase()))
  const seen = new Set<string>()
  return rows.map(({ row, cells }) => {
    const email = cells.Email.toLowerCase()
    const team = cells.Team ? db.teams.find((t) => norm(t.name) === norm(cells.Team)) : undefined
    const holidaySet = holidaysFrom(cells.Holidays)
    const region = (REGIONS.find((r) => norm(r) === norm(cells.Region)) ?? (holidaySet === 'IN' ? 'GCC India' : 'Faith & Performance')) as Region
    const person = { name: cells.Name, email, title: cells.Title, teamId: team?.id ?? null, holidaySet: holidaySet ?? 'US', region, phone: cells.Phone }
    const line = (action: PeopleImportLine['action'], reason?: string): PeopleImportLine => ({ row, action, reason, person, teamName: team?.name ?? cells.Team })
    if (!cells.Name) return line('error', 'Add a name')
    if (cells.Name.length > 120) return line('error', 'Name is over 120 characters')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return line('error', 'Add a full email address')
    if (existing.has(email)) return line('skip', 'Already on the schedule')
    if (!email.endsWith(STAFF_DOMAIN)) return line('error', `Email must end in ${STAFF_DOMAIN}`)
    if (cells.Title.length > 120) return line('error', 'Title is over 120 characters')
    if (cells.Phone.length > 40) return line('error', 'Phone is over 40 characters')
    if (cells.Team && !team) return line('error', `No team called ${cells.Team}`)
    if (!holidaySet) return line('error', 'Holidays must be US or India')
    if (cells.Region && !REGIONS.some((r) => norm(r) === norm(cells.Region))) return line('error', `Region must be one of ${REGIONS.join(', ')}`)
    if (seen.has(email)) return line('skip', 'Listed twice in this file')
    seen.add(email)
    return line('add')
  })
}

export async function previewPeopleImport(fileName: string, data: ArrayBuffer): Promise<PeopleImportPreview> {
  await latency()
  requireAdmin()
  let rows: CellValue[][]
  try {
    const book = readXlsx(data)
    rows = book.sheets.find((s) => s.rows.some((r) => r.some((c) => norm(text(c)) === 'email')))?.rows ?? book.sheets[0]?.rows ?? []
  } catch {
    throw new Error('Could not open that file. Save it as an Excel workbook (.xlsx) and try again.')
  }
  const lines = planPeopleImport(read(), readPeopleSheet(rows))
  if (!lines.length) throw new Error('The file has no people in it.')
  return { fileName, lines }
}

export interface PeopleImportResult {
  added: number
  failed: { row: number; email: string; reason: string }[]
}

/** Adds every row marked add, with sign in off. Rows the server refuses are reported, the rest still go in. */
export async function importPeople(preview: PeopleImportPreview): Promise<PeopleImportResult> {
  await latency()
  requireAdmin()
  // Someone may have been added since the preview: skip them now
  const existing = new Set(read().users.map((u) => u.email.toLowerCase()))
  const toAdd = preview.lines.filter((l) => l.action === 'add' && !existing.has(l.person.email))
  const failed: PeopleImportResult['failed'] = []
  let ids: (string | null)[] = toAdd.map(() => newId('u'))
  if (cloudConfigured() && toAdd.length) {
    const res = await callCloudFunction<{ results: { email: string; id?: string; error?: string }[] }>('schedule-people', {
      action: 'addMany',
      people: toAdd.map((l) => l.person),
    })
    ids = toAdd.map((l) => {
      const r = res.results.find((x) => x.email === l.person.email)
      if (r?.id) return r.id
      failed.push({ row: l.row, email: l.person.email, reason: r?.error ?? 'Not added' })
      return null
    })
  }
  write((db) => {
    toAdd.forEach((l, i) => {
      const id = ids[i]
      if (!id) return
      const p = l.person
      db.users.push({
        id,
        name: p.name,
        email: p.email,
        title: p.title,
        region: p.region,
        orgId: 'org-div',
        appRole: 'member',
        holidaySet: p.holidaySet,
        skills: [],
        avatarColor: '#141A55',
        teamId: p.teamId,
        signInOff: true,
        ...(p.phone ? { phone: p.phone } : {}),
      })
    })
  })
  return { added: ids.filter(Boolean).length, failed }
}
