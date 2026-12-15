import { featureOn, type FeatureKey } from '@/app/features'
import type { Checklist, DemoDatabase } from '../types'
import { rebaseChecklist } from './checklistMerge'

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
  /** Rows are added and deleted, never changed (issue photos) */
  insertOnly?: boolean
  /** Read only from the browser (people are managed in Supabase Auth) */
  readOnly?: boolean
  /**
   * Rows the server creates (profiles, made when a person is added in Supabase Auth). The
   * browser only updates `data`, and loads them itself (see loadFromCloud).
   */
  updateOnly?: boolean
  /** The record as sent in `data`, when it differs from the store's record */
  toData?: (record: unknown) => Rec
  /** Loaded and saved only while this feature is on, so a switched off feature needs no table yet */
  feature?: FeatureKey
  /**
   * The record came back from a save while it was changed again here. Returns the record to keep:
   * the server's copy with the newer local changes on top, which the next save then sends.
   * Without it the local record is kept as it is and sent again.
   */
  rebase?: (local: unknown, server: unknown, sent: unknown) => unknown
}

type Rec = Record<string, unknown>
const str = (r: unknown, k: string) => String((r as Rec)[k] ?? '')

/** In push order: a row's parents go first. Deletes run in reverse. */
export const CLOUD_TABLES: CloudTable[] = [
  {
    key: 'users',
    table: 'profiles',
    id: (r) => str(r, 'id'),
    updateOnly: true,
    // id, email and app role are columns the server guards; title, team and the rest are data
    toData: (r) => {
      const { id: _id, email: _email, appRole: _role, ...data } = r as Rec
      return data
    },
  },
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
  // Photo rows. The image itself is in Storage (see uploadIssuePhoto); the server fills in path and uploader.
  {
    key: 'attachments',
    table: 'issue_attachments',
    id: (r) => str(r, 'id'),
    insertOnly: true,
    toData: (r) => {
      const { url: _url, ...data } = r as Rec
      return data
    },
  },
  // Install and commissioning checklists. The server merges tasks one by one (private.checklist_guard).
  {
    key: 'checklists',
    table: 'checklists',
    id: (r) => str(r, 'id'),
    projectId: (r) => str(r, 'projectId'),
    feature: 'checklists',
    rebase: (local, server, sent) => rebaseChecklist(local as Checklist, server as Checklist, sent as Checklist),
  },
  // Purchase orders, their items and shipments. Items and shipments take their PO and project on the server.
  { key: 'purchaseOrders', table: 'purchase_orders', id: (r) => str(r, 'id'), projectId: (r) => str(r, 'projectId'), feature: 'purchaseOrders' },
  { key: 'poLines', table: 'po_lines', id: (r) => str(r, 'id'), feature: 'purchaseOrders' },
  // Shipments on a PO take the PO's project on the server; tracking with no PO sends its own
  { key: 'shipments', table: 'shipments', id: (r) => str(r, 'id'), projectId: (r) => str(r, 'projectId') || null, feature: 'purchaseOrders' },
  // Weekly meeting minutes. History about them takes its project from the row on the server.
  { key: 'minutes', table: 'meeting_minutes', id: (r) => str(r, 'id'), projectId: (r) => str(r, 'projectId'), feature: 'meeting' },
  // RFIs. The server gives out the number (seq) and the author; thread entries take their project,
  // time and logger from the server and are never changed. Both go before activity.
  { key: 'rfis', table: 'rfis', id: (r) => str(r, 'id'), projectId: (r) => str(r, 'projectId'), feature: 'rfis' },
  { key: 'workflowMessages', table: 'workflow_messages', id: (r) => str(r, 'id'), insertOnly: true, feature: 'rfis' },
  // Issue history takes its project from the issue on the server. Status report, PO and shipment
  // history send their project (the server keeps it on insert when there is no issue, and takes
  // the PO's or shipment's own project when that row still exists); the rest send none.
  {
    key: 'activity',
    table: 'activity',
    id: (r) => str(r, 'id'),
    appendOnly: true,
    projectId: (r) => (['statusReport', 'purchaseOrder', 'shipment'].includes(str(r, 'entity')) ? str(r, 'projectId') || null : null),
  },
  // Weekly status reports. The server stamps the author and the publish, and freezes a published report.
  { key: 'statusReports', table: 'status_reports', id: (r) => str(r, 'id'), projectId: (r) => str(r, 'projectId') },
  { key: 'imports', table: 'imports', id: (r) => str(r, 'id'), projectId: (r) => str(r, 'projectId') },
  // Team schedule. The server sets the person, project and requester columns from the record.
  { key: 'teams', table: 'teams', id: (r) => str(r, 'id') },
  { key: 'viewScopes', table: 'view_scopes', id: (r) => str(r, 'id') },
  { key: 'assignments', table: 'assignments', id: (r) => str(r, 'id') },
  { key: 'timeOff', table: 'time_off', id: (r) => str(r, 'id') },
  { key: 'moveRequests', table: 'move_requests', id: (r) => str(r, 'id') },
  { key: 'assignmentRequests', table: 'assignment_requests', id: (r) => str(r, 'id') },
]

/** Whether a table is in use in this build (its feature, if any, is on). */
export const cloudTableOn = (t: CloudTable) => !t.feature || featureOn(t.feature)

export interface CloudRow {
  id: string
  project_id?: string | null
  data: Rec
}

/** The row to send for a record. */
export function toRow(t: CloudTable, record: unknown): CloudRow {
  const row: CloudRow = { id: t.id(record), data: t.toData ? t.toData(record) : (record as Rec) }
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
    if (t.readOnly || !cloudTableOn(t)) continue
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
      if ((t.appendOnly || t.insertOnly) && old !== undefined) continue
      // People are added on the server, never from here
      if (t.updateOnly && old === undefined) continue
      upserts.push(toRow(t, r))
    }
    const deletes = t.appendOnly || t.updateOnly ? [] : [...before.keys()].filter((id) => !seen.has(id))
    if (upserts.length || deletes.length) out.push({ table: t, upserts, deletes })
  }
  return out
}
