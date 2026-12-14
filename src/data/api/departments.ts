import { latency, newId, read, write } from '../store'
import type { DemoDatabase, Id, LookupValue } from '../types'
import { requireAdmin } from './session'

/**
 * Departments: the group a person works in (Engineers, Project Managers, Project Coordinators
 * ...). Separate from the schedule team, which only engineering uses. A department grants no
 * access. The list is company wide and kept with the pick lists (lookups, list "department"),
 * so on the beta only admins change it and every change lands in the audit log.
 */

export interface Department {
  id: Id
  name: string
  sortOrder: number
  /** Active people in it */
  people: number
}

const rows = (db: DemoDatabase) =>
  db.lookups.filter((l) => l.list === 'department' && l.projectId === null && !l.hidden).sort((a, b) => a.sortOrder - b.sortOrder)

const peopleIn = (db: DemoDatabase, id: Id) => db.users.filter((u) => u.departmentId === id && !u.deactivated).length

export async function listDepartments(): Promise<Department[]> {
  await latency()
  const db = read()
  return rows(db).map((l) => ({ id: l.id, name: l.value, sortOrder: l.sortOrder, people: peopleIn(db, l.id) }))
}

/** The department's name, or null when it is unset or was removed */
export function departmentName(db: Pick<DemoDatabase, 'lookups'>, id: Id | null | undefined): string | null {
  if (!id) return null
  return db.lookups.find((l) => l.id === id && l.list === 'department')?.value ?? null
}

function clean(name: string) {
  const v = name.trim().replace(/\s+/g, ' ')
  if (!v) throw new Error('Enter a name')
  if (v.length > 60) throw new Error('Keep the name under 60 characters')
  return v
}

function assertUnique(db: DemoDatabase, name: string, exceptId?: Id) {
  if (rows(db).some((l) => l.id !== exceptId && l.value.toLowerCase() === name.toLowerCase())) throw new Error(`${name} is already a department`)
}

export async function addDepartment(name: string): Promise<Department> {
  await latency()
  requireAdmin()
  const value = clean(name)
  return write((db) => {
    assertUnique(db, value)
    // A removed department with the same name comes back instead of a second copy
    const old = db.lookups.find((l) => l.list === 'department' && l.projectId === null && l.hidden && l.value.toLowerCase() === value.toLowerCase())
    const max = Math.max(-1, ...rows(db).map((l) => l.sortOrder))
    if (old) {
      old.hidden = false
      old.value = value
      old.sortOrder = max + 1
      return { id: old.id, name: value, sortOrder: old.sortOrder, people: peopleIn(db, old.id) }
    }
    const row: LookupValue = { id: newId('lk-dept'), list: 'department', value, sortOrder: max + 1, projectId: null }
    db.lookups.push(row)
    return { id: row.id, name: value, sortOrder: row.sortOrder, people: 0 }
  })
}

/** People point at the department by id, so a rename changes nothing else. */
export async function renameDepartment(id: Id, name: string): Promise<void> {
  await latency()
  requireAdmin()
  const value = clean(name)
  write((db) => {
    const row = rows(db).find((l) => l.id === id)
    if (!row) throw new Error('Department not found')
    assertUnique(db, value, id)
    row.value = value
  })
}

export async function moveDepartment(id: Id, direction: 'up' | 'down'): Promise<void> {
  await latency()
  requireAdmin()
  write((db) => {
    const list = rows(db)
    const idx = list.findIndex((l) => l.id === id)
    const other = list[direction === 'up' ? idx - 1 : idx + 1]
    if (idx < 0 || !other) return
    ;[list[idx].sortOrder, other.sortOrder] = [other.sortOrder, list[idx].sortOrder]
  })
}

/** Only an empty department can go. It is hidden, not deleted, so the audit log keeps its name. */
export async function removeDepartment(id: Id): Promise<void> {
  await latency()
  requireAdmin()
  write((db) => {
    const row = rows(db).find((l) => l.id === id)
    if (!row) throw new Error('Department not found')
    if (db.users.some((u) => u.departmentId === id)) throw new Error('Move its people to another department first')
    row.hidden = true
  })
}
