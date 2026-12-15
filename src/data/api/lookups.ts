import { latency, newId, read, write } from '../store'
import type { DemoDatabase, Id, LookupListName, LookupStoreList, LookupValue } from '../types'
import { requireAdmin } from './session'

export const LOOKUP_LISTS: { list: LookupListName; label: string; singular: string }[] = [
  { list: 'activityArea', label: 'Activity areas', singular: 'activity area' },
  { list: 'system', label: 'Systems', singular: 'system' },
  { list: 'reason', label: 'Reasons', singular: 'reason' },
]

/** Values offered in pickers: company wide plus the project's own, hidden ones left out. */
export async function listLookup(list: LookupListName, projectId?: Id): Promise<string[]> {
  await latency()
  return read()
    .lookups.filter((l) => l.list === list && !l.hidden && (l.projectId === null || l.projectId === projectId))
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((l) => l.value)
}

export interface LookupAdminRow extends LookupValue {
  /** Issues that use this value, in the value's scope */
  usage: number
}

function inScope(db: DemoDatabase, v: LookupValue) {
  const list = v.list
  if (list === 'department' || list === 'division') return []
  return db.issues.filter((i) => (v.projectId === null || i.projectId === v.projectId) && i[list] === v.value)
}

function scopeValues(db: DemoDatabase, list: LookupStoreList, projectId: Id | null) {
  return db.lookups.filter((l) => l.list === list && l.projectId === projectId).sort((a, b) => a.sortOrder - b.sortOrder)
}

/** Admin view of one list in one scope (null for company wide), hidden values included. */
export async function listLookupValues(list: LookupListName, projectId: Id | null = null): Promise<LookupAdminRow[]> {
  await latency()
  const db = read()
  return scopeValues(db, list, projectId).map((v) => ({ ...v, usage: inScope(db, v).length }))
}

function clean(value: string) {
  const v = value.trim().replace(/\s+/g, ' ')
  if (!v) throw new Error('Enter a value')
  return v
}

function assertUnique(db: DemoDatabase, list: LookupStoreList, projectId: Id | null, value: string, exceptId?: Id) {
  const clash = db.lookups.find(
    (l) =>
      l.id !== exceptId &&
      l.list === list &&
      (l.projectId === null || projectId === null || l.projectId === projectId) &&
      l.value.toLowerCase() === value.toLowerCase(),
  )
  if (clash) throw new Error(`${value} is already on this list`)
}

export async function addLookupValue(input: { list: LookupListName; value: string; projectId?: Id | null }): Promise<LookupValue> {
  await latency()
  requireAdmin()
  const projectId = input.projectId ?? null
  const value = clean(input.value)
  return write((db) => {
    assertUnique(db, input.list, projectId, value)
    const max = Math.max(-1, ...db.lookups.filter((l) => l.list === input.list).map((l) => l.sortOrder))
    const row: LookupValue = { id: newId('lk'), list: input.list, value, sortOrder: max + 1, projectId }
    db.lookups.push(row)
    return row
  })
}

/**
 * Rename a value. Issues store the value text, so every issue in scope that
 * used the old text moves to the new one and gets a history entry. Nothing
 * ends up pointing at a value that no longer exists.
 */
export async function renameLookupValue(id: Id, newValue: string): Promise<{ value: LookupValue; issuesUpdated: number }> {
  await latency()
  const me = requireAdmin()
  const value = clean(newValue)
  return write((db) => {
    const row = db.lookups.find((l) => l.id === id)
    if (!row) throw new Error('Value not found')
    if (row.value === value) return { value: row, issuesUpdated: 0 }
    assertUnique(db, row.list, row.projectId, value, id)
    const old = row.value
    const affected = inScope(db, row)
    const at = new Date().toISOString()
    affected.forEach((issue) => {
      if (row.list !== 'department' && row.list !== 'division') issue[row.list] = value
      db.activity.push({
        id: newId('a'),
        entity: 'issue',
        entityId: issue.id,
        projectId: issue.projectId,
        actorId: me.id,
        action: 'updated',
        field: row.list,
        oldValue: old,
        newValue: value,
        at,
      })
    })
    row.value = value
    return { value: row, issuesUpdated: affected.length }
  })
}

/** Move a value one place up or down within its list and scope. */
export async function moveLookupValue(id: Id, direction: 'up' | 'down'): Promise<void> {
  await latency()
  requireAdmin()
  write((db) => {
    const row = db.lookups.find((l) => l.id === id)
    if (!row) throw new Error('Value not found')
    const siblings = scopeValues(db, row.list, row.projectId)
    const idx = siblings.findIndex((l) => l.id === id)
    const other = siblings[direction === 'up' ? idx - 1 : idx + 1]
    if (!other) return
    ;[row.sortOrder, other.sortOrder] = [other.sortOrder, row.sortOrder]
  })
}

export async function setLookupHidden(id: Id, hidden: boolean): Promise<void> {
  await latency()
  requireAdmin()
  write((db) => {
    const row = db.lookups.find((l) => l.id === id)
    if (!row) throw new Error('Value not found')
    row.hidden = hidden
  })
}
