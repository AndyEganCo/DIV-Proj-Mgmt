import { latency, newId, read, write } from '../store'
import { callCloudFunction, cloudConfigured, supabase } from '../cloud/sync'
import { fetchEmailAllowed, putEmailAllowed } from '../cloud/emailAllowed'
import type { DemoDatabase, Id, ISODate, TimeOff, User } from '../types'
import { formatDate } from '@/lib/dates'
import { requireAdmin } from './session'

/**
 * The admin area: roles, company holidays and the audit log. People, teams and project teams
 * have their own modules (scheduleSetup, projects); this holds what only the admin area uses.
 *
 * On the beta every rule here is also enforced by the database: only an admin changes a role,
 * nobody changes their own role, only admins add holidays, and the audit log is written by
 * triggers and readable by admins only (supabase/migrations/*_admin_audit.sql).
 */

// ------------------------------------------------------------------ roles

/** Makes a person an admin, or takes admin away. You cannot change your own role. */
export async function setUserAdmin(userId: Id, admin: boolean): Promise<User> {
  await latency()
  const me = requireAdmin()
  if (userId === me.id) throw new Error('You cannot change your own role. Ask another admin.')
  const appRole = admin ? 'admin' : 'member'
  if (!read().users.some((u) => u.id === userId)) throw new Error('Person not found')
  if (cloudConfigured()) {
    // app_role is a guarded column the regular sync never sends; RLS and the role guard check it
    const { data, error } = await supabase().from('profiles').update({ app_role: appRole }).eq('id', userId).select('id')
    if (error) throw new Error('Could not change the role. Only admins can, and not their own.')
    if (!data?.length) throw new Error('Could not change the role')
  }
  return write((db) => {
    const u = db.users.find((x) => x.id === userId)
    if (!u) throw new Error('Person not found')
    u.appRole = appRole
    return { ...u }
  })
}

// ------------------------------------------------------------------ people who leave

/**
 * Deactivates someone who quit or was let go, or brings them back. Deactivating stops their
 * sign in, their emails and admin, and the database refuses them everything at once. Their
 * issues, bookings and history keep their name. Reactivating leaves sign in and emails off.
 */
export async function setUserDeactivated(userId: Id, deactivated: boolean): Promise<User> {
  await latency()
  const me = requireAdmin()
  if (userId === me.id) throw new Error('You cannot deactivate yourself. Ask another admin.')
  if (!read().users.some((u) => u.id === userId)) throw new Error('Person not found')
  // The server's copy of their profile data, so the next save does not undo what it stamped
  const saved = cloudConfigured()
    ? (await callCloudFunction<{ data: Record<string, unknown> }>('schedule-people', { action: 'deactivate', userId, deactivated })).data
    : null
  if (deactivated) localEmailAllowed.delete(userId)
  return write((db) => {
    const u = db.users.find((x) => x.id === userId)
    if (!u) throw new Error('Person not found')
    if (saved) {
      const { id: _id, email: _email, appRole: _role, ...data } = saved
      if (!deactivated) delete (u as unknown as Record<string, unknown>).deactivatedAt
      Object.assign(u, data)
    }
    u.deactivated = deactivated
    if (deactivated) {
      u.signInOff = true
      u.appRole = 'member'
    }
    return { ...u }
  })
}

// ------------------------------------------------------------------ who gets issue emails

/** Demo and tests: the beta keeps this list on the server only */
const localEmailAllowed = new Set<Id>()

/** People allowed to get issue emails. Off unless an admin turns it on. */
export async function listEmailAllowed(): Promise<Id[]> {
  await latency()
  requireAdmin()
  return cloudConfigured() ? fetchEmailAllowed() : [...localEmailAllowed]
}

export async function setEmailAllowed(userId: Id, on: boolean): Promise<void> {
  await latency()
  requireAdmin()
  const person = read().users.find((u) => u.id === userId)
  if (!person) throw new Error('Person not found')
  if (on && person.deactivated) throw new Error('Reactivate them first')
  if (cloudConfigured()) await putEmailAllowed(userId, on)
  else if (on) localEmailAllowed.add(userId)
  else localEmailAllowed.delete(userId)
}

// ------------------------------------------------------------------ holidays

export type HolidaySet = 'US' | 'IN'
export const HOLIDAY_SET_LABEL: Record<HolidaySet, string> = { US: 'US', IN: 'India' }

export interface HolidayInput {
  holidaySet: HolidaySet
  label: string
  start: ISODate
  end: ISODate
}

const ISO = /^\d{4}-\d{2}-\d{2}$/

export function validateHoliday(input: HolidayInput): string | null {
  if (!input.label.trim()) return 'Enter a name for the holiday'
  if (input.label.trim().length > 80) return 'Keep the name under 80 characters'
  if (!ISO.test(input.start)) return 'Pick the first day'
  if (!ISO.test(input.end)) return 'Pick the last day'
  if (input.end < input.start) return 'The last day is before the first day'
  if (input.holidaySet !== 'US' && input.holidaySet !== 'IN') return 'Pick a holiday calendar'
  return null
}

/** Company holidays for one calendar, in date order. Everyone on that calendar gets them off. */
export async function listHolidays(holidaySet: HolidaySet): Promise<TimeOff[]> {
  await latency()
  return read()
    .timeOff.filter((t) => t.userId === null && t.type === 'Holiday' && t.holidaySet === holidaySet)
    .sort((a, b) => a.start.localeCompare(b.start))
}

export async function saveHoliday(input: HolidayInput, id?: Id): Promise<TimeOff> {
  await latency()
  requireAdmin()
  const problem = validateHoliday(input)
  if (problem) throw new Error(problem)
  const clean = { holidaySet: input.holidaySet, label: input.label.trim(), start: input.start, end: input.end }
  return write((db) => {
    if (id) {
      const h = db.timeOff.find((t) => t.id === id && t.userId === null)
      if (!h) throw new Error('Holiday not found')
      Object.assign(h, clean)
      return { ...h }
    }
    const h: TimeOff = { id: newId('hol'), userId: null, type: 'Holiday', ...clean }
    db.timeOff.push(h)
    return { ...h }
  })
}

export async function removeHoliday(id: Id): Promise<void> {
  await latency()
  requireAdmin()
  write((db) => {
    const i = db.timeOff.findIndex((t) => t.id === id && t.userId === null)
    if (i === -1) throw new Error('Holiday not found')
    db.timeOff.splice(i, 1)
  })
}

// ------------------------------------------------------------------ audit log

export type AuditArea = 'people' | 'teams' | 'projects' | 'projectTeams' | 'views' | 'holidays' | 'lists'
export const AUDIT_AREA_LABEL: Record<AuditArea, string> = {
  people: 'People',
  teams: 'Teams',
  projects: 'Projects',
  projectTeams: 'Project teams',
  views: 'Views',
  holidays: 'Holidays',
  lists: 'Lists',
}

const AREA_BY_TABLE: Record<string, AuditArea> = {
  profiles: 'people',
  teams: 'teams',
  projects: 'projects',
  project_members: 'projectTeams',
  view_scopes: 'views',
  time_off: 'holidays',
  lookups: 'lists',
}

export interface AuditEntry {
  id: string
  at: string
  actorId: Id | null
  actorName: string
  area: AuditArea
  action: 'added' | 'changed' | 'removed'
  /** What changed: a person, team, project or holiday by name */
  subject: string
  /** One line per field, "Title: Design Engineer to Lead DE" */
  changes: string[]
}

/** A row of public.admin_audit */
export interface AuditRow {
  id: number | string
  at: string
  actor_id: string | null
  table_name: string
  row_id: string
  action: 'insert' | 'update' | 'delete'
  old_row: Record<string, unknown> | null
  new_row: Record<string, unknown> | null
}

type Rec = Record<string, unknown>
type Names = Pick<DemoDatabase, 'users' | 'teams' | 'projects'> & Partial<Pick<DemoDatabase, 'lookups'>>

const FIELD_LABEL: Record<string, string> = {
  app_role: 'Role',
  name: 'Name',
  title: 'Title',
  teamId: 'Schedule team',
  departmentId: 'Department',
  divisionId: 'Division',
  units: 'D365 business units',
  region: 'Region',
  holidaySet: 'Holidays',
  phone: 'Phone',
  signInOff: 'Sign in',
  leadId: 'Lead',
  focus: 'Focus',
  sortOrder: 'Order',
  role: 'Role',
  label: 'Name',
  start: 'First day',
  end: 'Last day',
  value: 'Value',
  hidden: 'Hidden',
  scope: 'Sees',
  canSeeAll: 'Can see everyone',
  number: 'Project ID',
  status: 'Status',
  pmId: 'PM',
  photoPath: 'Photo',
  deactivated: 'Deactivated',
}
/** Fields that change on their own or say nothing to a person reading the log */
const QUIET = new Set(['changedBy', 'deactivatedAt', 'id', 'created_at', 'created_by', 'updated_at', 'updated_by', 'data', 'avatarColor', 'skills', 'orgId', 'email', 'project_id', 'user_id', 'lead_id'])

function show(field: string, v: unknown, names: Names): string {
  if (v === null || v === undefined || v === '') return 'blank'
  if (field === 'signInOff') return v ? 'off' : 'on'
  if (field === 'teamId') return names.teams.find((t) => t.id === v)?.name ?? 'a removed team'
  if (field === 'departmentId') return names.lookups?.find((l) => l.id === v)?.value ?? 'a removed department'
  if (field === 'divisionId') return names.lookups?.find((l) => l.id === v)?.value ?? 'a removed division'
  if (field === 'units' && Array.isArray(v)) return v.length ? v.join(', ') : 'none'
  if (field === 'leadId' || field === 'pmId' || field === 'userId') return names.users.find((u) => u.id === v)?.name ?? 'someone'
  if (field === 'holidaySet') return v === 'IN' ? 'India' : String(v)
  if (field === 'photoPath') return 'a photo'
  if (typeof v === 'boolean') return v ? 'yes' : 'no'
  if (typeof v === 'object') return 'updated'
  const s = String(v)
  return s.length > 60 ? `${s.slice(0, 57)}...` : s
}

/** The row's columns and its data fields, side by side */
function flat(row: Rec | null): Rec {
  if (!row) return {}
  const data = (row.data && typeof row.data === 'object' ? row.data : {}) as Rec
  return { ...data, ...Object.fromEntries(Object.entries(row).filter(([k]) => k === 'app_role')) }
}

function subjectOf(table: string, row: Rec, names: Names): string {
  const d = flat(row)
  const userName = (id: unknown) => names.users.find((u) => u.id === id)?.name
  const projectName = (id: unknown) => {
    const p = names.projects.find((x) => x.id === id)
    return p ? `${p.code || p.number} ${p.name}` : String(id ?? 'a project')
  }
  switch (table) {
    case 'profiles':
      return String(d.name || userName(row.id) || row.email || 'Someone')
    case 'teams':
      return String(d.name || 'A team')
    case 'projects':
      return `${d.number ?? ''} ${d.name ?? ''}`.trim() || projectName(row.id)
    case 'project_members':
      return `${userName(d.userId ?? row.user_id) ?? 'Someone'} on ${projectName(d.projectId ?? row.project_id)}`
    case 'time_off':
      return `${d.label ?? 'Holiday'} (${d.holidaySet === 'IN' ? 'India' : 'US'}, ${d.start ? formatDate(String(d.start)) : ''})`
    case 'view_scopes':
      return d.userId ? `${userName(d.userId) ?? 'Someone'}'s view` : `${String(d.role ?? 'Role')} default view`
    case 'lookups':
      return d.list === 'department' ? `${String(d.value ?? '')} department` : d.list === 'division' ? `${String(d.value ?? '')} division` : `${String(d.value ?? '')} in ${String(d.list ?? 'a list')}`
    default:
      return String(row.id ?? '')
  }
}

/** Turns an audit row into a line a person can read. */
export function describeAudit(row: AuditRow, names: Names): AuditEntry {
  const before = flat(row.old_row)
  const after = flat(row.new_row)
  const action = row.action === 'insert' ? 'added' : row.action === 'delete' ? 'removed' : 'changed'
  const changes: string[] = []
  if (action === 'changed') {
    for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (QUIET.has(k)) continue
      const a = before[k]
      const b = after[k]
      if (JSON.stringify(a) === JSON.stringify(b)) continue
      // D365 fields and other nested data: one line, no values
      if ((a && typeof a === 'object') || (b && typeof b === 'object')) {
        changes.push(`${FIELD_LABEL[k] ?? k} updated`)
        continue
      }
      changes.push(`${FIELD_LABEL[k] ?? k}: ${show(k, a, names)} to ${show(k, b, names)}`)
    }
  }
  return {
    id: String(row.id),
    at: row.at,
    actorId: row.actor_id,
    actorName: row.actor_id ? (names.users.find((u) => u.id === row.actor_id)?.name ?? 'A removed person') : 'The system',
    area: AREA_BY_TABLE[row.table_name] ?? 'people',
    action,
    subject: subjectOf(row.table_name, (row.new_row ?? row.old_row ?? {}) as Rec, names),
    changes,
  }
}

export const AUDIT_PAGE = 200

/**
 * The latest admin changes, newest first. On the beta this reads the server's audit log, which
 * the database writes itself; the demo shows its activity history instead.
 */
export async function listAuditLog(): Promise<AuditEntry[]> {
  await latency()
  requireAdmin()
  const db = read()
  if (cloudConfigured()) {
    const { data, error } = await supabase()
      .from('admin_audit')
      .select('id, at, actor_id, table_name, row_id, action, old_row, new_row')
      .order('at', { ascending: false })
      .limit(AUDIT_PAGE)
    if (error) throw new Error('Could not load the audit log')
    return (data as AuditRow[]).map((r) => describeAudit(r, db)).filter((e) => e.action !== 'changed' || e.changes.length > 0)
  }
  return [...db.activity]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, AUDIT_PAGE)
    .map((a) => ({
      id: a.id,
      at: a.at,
      actorId: a.actorId,
      actorName: db.users.find((u) => u.id === a.actorId)?.name ?? 'Someone',
      area: a.entity === 'viewScope' ? 'views' : a.entity === 'timeOff' ? 'holidays' : 'projects',
      action: a.action === 'created' ? 'added' : a.action === 'deleted' ? 'removed' : 'changed',
      subject: `${a.entity} ${a.entityId}`,
      changes: a.field ? [`${a.field}: ${a.oldValue ?? 'blank'} to ${a.newValue ?? 'blank'}`] : [a.action],
    }))
}
