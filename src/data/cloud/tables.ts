import type { DemoDatabase } from '../types'

/**
 * Which parts of the app's database live in Supabase, and how a record maps to a row.
 * Each row is { id, project_id?, data }. The server stamps ids, project, author and time
 * (see supabase/migrations), so `data` that comes back can differ from what was sent.
 */
type ArrayKeys = { [K in keyof DemoDatabase]: DemoDatabase[K] extends unknown[] ? K : never }[keyof DemoDatabase]

export interface CloudTable {
  key: ArrayKeys
  table: string
  /** Row id. Tables whose records have no id build one from their fields. */
  id: (record: unknown) => string
  /** project_id column to send, or undefined when the server works it out from the issue */
  projectId?: (record: unknown) => string | null
  /** History rows are only ever added */
  appendOnly?: boolean
  /** Read only from the browser (people are managed in Supabase Auth) */
  readOnly?: boolean
}

type Rec = Record<string, unknown>
const str = (r: unknown, k: string) => String((r as Rec)[k] ?? '')

/** In push order: a row's parents go first. Deletes run in reverse. */
export const CLOUD_TABLES: CloudTable[] = [
  { key: 'organizations', table: 'organizations', id: (r) => str(r, 'id') },
  { key: 'projects', table: 'projects', id: (r) => str(r, 'id') },
  { key: 'projectMembers', table: 'project_members', id: (r) => `${str(r, 'projectId')}|${str(r, 'userId')}`, projectId: (r) => str(r, 'projectId') },
  { key: 'contacts', table: 'contacts', id: (r) => str(r, 'id') },
  { key: 'lookups', table: 'lookups', id: (r) => str(r, 'id'), projectId: (r) => ((r as Rec).projectId as string | null) ?? null },
  { key: 'locations', table: 'locations', id: (r) => str(r, 'id'), projectId: (r) => str(r, 'projectId') },
  { key: 'issues', table: 'issues', id: (r) => str(r, 'id'), projectId: (r) => str(r, 'projectId') },
  {
    key: 'issuePeople',
    table: 'issue_people',
    id: (r) => `${str(r, 'issueId')}|${str(r, 'personKind')}|${str(r, 'personId')}|${str(r, 'role')}`,
  },
  { key: 'comments', table: 'issue_comments', id: (r) => str(r, 'id') },
  { key: 'activity', table: 'activity', id: (r) => str(r, 'id'), appendOnly: true },
  { key: 'imports', table: 'imports', id: (r) => str(r, 'id'), projectId: (r) => str(r, 'projectId') },
]

export interface CloudRow {
  id: string
  project_id?: string | null
  data: Rec
}

/** The row to send for a record. */
export function toRow(t: CloudTable, record: unknown): CloudRow {
  const row: CloudRow = { id: t.id(record), data: record as Rec }
  if (t.projectId) row.project_id = t.projectId(record)
  return row
}

/** What the server last confirmed, per table: row id to the record's JSON. */
export type Snapshot = Map<string, Map<string, string>>

export function snapshotOf(db: DemoDatabase): Snapshot {
  const snap: Snapshot = new Map()
  for (const t of CLOUD_TABLES) {
    const rows = new Map<string, string>()
    for (const r of db[t.key] as unknown[]) rows.set(t.id(r), JSON.stringify(r))
    snap.set(t.key, rows)
  }
  return snap
}

export interface TableChanges {
  table: CloudTable
  upserts: CloudRow[]
  deletes: string[]
}

/** What changed in the app's database since the snapshot: rows to add or update, and ids to delete. */
export function diff(db: DemoDatabase, snap: Snapshot): TableChanges[] {
  const out: TableChanges[] = []
  for (const t of CLOUD_TABLES) {
    if (t.readOnly) continue
    const before = snap.get(t.key) ?? new Map<string, string>()
    const seen = new Set<string>()
    const upserts: CloudRow[] = []
    for (const r of db[t.key] as unknown[]) {
      const id = t.id(r)
      seen.add(id)
      const json = JSON.stringify(r)
      const old = before.get(id)
      if (old === json) continue
      // History is written once and never changed
      if (t.appendOnly && old !== undefined) continue
      upserts.push(toRow(t, r))
    }
    const deletes = t.appendOnly ? [] : [...before.keys()].filter((id) => !seen.has(id))
    if (upserts.length || deletes.length) out.push({ table: t, upserts, deletes })
  }
  return out
}
