import { latency, newId, read, write } from '../store'
import type { DemoDatabase, Id, LookupValue } from '../types'
import { parseProjectId } from './d365'
import { requireAdmin } from './session'

/**
 * Divisions: the level above departments and teams (Sports, Media, Faith and Performance ...).
 * Company wide, kept with the pick lists (lookups, list "division") like departments, so on the
 * beta everyone signed in reads it, only admins change it and every change lands in the audit
 * log. A person's division is set by an admin (profiles.data.divisionId). Departments are shared:
 * Engineers in Sports and Engineers in Faith are the same department in different divisions.
 * A project's division comes from the business unit in its D365 Project ID (HOW in HOWATLAN).
 */

export interface Division {
  id: Id
  name: string
  sortOrder: number
  /** D365 business unit codes whose projects belong here (HOW, SLE, MaE, AV1) */
  units: string[]
  /** Active people in it */
  people: number
}

const rows = (db: Pick<DemoDatabase, 'lookups'>) =>
  db.lookups.filter((l) => l.list === 'division' && l.projectId === null && !l.hidden).sort((a, b) => a.sortOrder - b.sortOrder)

const peopleIn = (db: DemoDatabase, id: Id) => db.users.filter((u) => u.divisionId === id && !u.deactivated).length

const toDivision = (db: DemoDatabase) => (l: LookupValue): Division => ({
  id: l.id,
  name: l.value,
  sortOrder: l.sortOrder,
  units: l.units ?? [],
  people: peopleIn(db, l.id),
})

export async function listDivisions(): Promise<Division[]> {
  await latency()
  const db = read()
  return rows(db).map(toDivision(db))
}

/** The division's name, or null when it is unset or was removed */
export function divisionName(db: Pick<DemoDatabase, 'lookups'>, id: Id | null | undefined): string | null {
  if (!id) return null
  return db.lookups.find((l) => l.id === id && l.list === 'division')?.value ?? null
}

/** The business unit part of a D365 Project ID: HOW for HOWATLAN-0021142. Null for anything else. */
export function businessUnitOf(projectNumber: string | null | undefined): string | null {
  const p = projectNumber ? parseProjectId(projectNumber) : null
  if (!p || p.prefix.length !== 8) return null
  return p.prefix.slice(0, 3)
}

/** The division a project belongs to, from the business unit in its D365 Project ID */
export function divisionForProject<T extends Pick<Division, 'id' | 'units'>>(divisions: T[], projectNumber: string | null | undefined): T | null {
  const unit = businessUnitOf(projectNumber)?.toLowerCase()
  if (!unit) return null
  return divisions.find((d) => d.units.some((u) => u.toLowerCase() === unit)) ?? null
}

function clean(name: string) {
  const v = name.trim().replace(/\s+/g, ' ')
  if (!v) throw new Error('Enter a name')
  if (v.length > 60) throw new Error('Keep the name under 60 characters')
  return v
}

function assertUnique(db: DemoDatabase, name: string, exceptId?: Id) {
  if (rows(db).some((l) => l.id !== exceptId && l.value.toLowerCase() === name.toLowerCase())) throw new Error(`${name} is already a division`)
}

/** "HOW, sle" or ["HOW", "SLE"] to a clean list. Each code is 3 letters or digits, as D365 writes it. */
export function cleanUnits(input: string | string[]): string[] {
  const parts = (Array.isArray(input) ? input : input.split(/[\s,]+/)).map((s) => s.trim()).filter(Boolean)
  const out: string[] = []
  for (const p of parts) {
    if (!/^[A-Za-z0-9]{3}$/.test(p)) throw new Error(`${p} is not a D365 business unit code. Use 3 letters or digits, like HOW or AV1.`)
    if (!out.some((u) => u.toLowerCase() === p.toLowerCase())) out.push(p)
  }
  return out
}

export async function addDivision(name: string, units: string | string[] = []): Promise<Division> {
  await latency()
  requireAdmin()
  const value = clean(name)
  const codes = cleanUnits(units)
  return write((db) => {
    assertUnique(db, value)
    assertUnitsFree(db, codes)
    // A removed division with the same name comes back instead of a second copy
    const old = db.lookups.find((l) => l.list === 'division' && l.projectId === null && l.hidden && l.value.toLowerCase() === value.toLowerCase())
    const max = Math.max(-1, ...rows(db).map((l) => l.sortOrder))
    if (old) {
      old.hidden = false
      old.value = value
      old.sortOrder = max + 1
      old.units = codes
      return toDivision(db)(old)
    }
    const row: LookupValue = { id: newId('lk-division'), list: 'division', value, sortOrder: max + 1, projectId: null, units: codes }
    db.lookups.push(row)
    return toDivision(db)(row)
  })
}

function assertUnitsFree(db: DemoDatabase, codes: string[], exceptId?: Id) {
  for (const c of codes) {
    const owner = rows(db).find((l) => l.id !== exceptId && (l.units ?? []).some((u) => u.toLowerCase() === c.toLowerCase()))
    const code = owner?.units?.find((u) => u.toLowerCase() === c.toLowerCase())
    if (owner) throw new Error(`${code} already belongs to ${owner.value}`)
  }
}

/** Rename and set the D365 business units. People point at the division by id, so nothing else changes. */
export async function updateDivision(id: Id, patch: { name?: string; units?: string | string[] }): Promise<void> {
  await latency()
  requireAdmin()
  const value = patch.name === undefined ? undefined : clean(patch.name)
  const codes = patch.units === undefined ? undefined : cleanUnits(patch.units)
  write((db) => {
    const row = rows(db).find((l) => l.id === id)
    if (!row) throw new Error('Division not found')
    if (value !== undefined) {
      assertUnique(db, value, id)
      row.value = value
    }
    if (codes !== undefined) {
      assertUnitsFree(db, codes, id)
      row.units = codes
    }
  })
}

export async function moveDivision(id: Id, direction: 'up' | 'down'): Promise<void> {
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

/** Only a division with nobody in it can go. It is hidden, not deleted, so the audit log keeps its name. */
export async function removeDivision(id: Id): Promise<void> {
  await latency()
  requireAdmin()
  write((db) => {
    const row = rows(db).find((l) => l.id === id)
    if (!row) throw new Error('Division not found')
    if (db.users.some((u) => u.divisionId === id)) throw new Error('Move its people to another division first')
    row.hidden = true
  })
}
