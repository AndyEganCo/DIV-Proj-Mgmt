import { latency, read } from '../store'
import { dpcFolderUrl } from '@/lib/dpcFolders'
import type { BomLine, DemoDatabase, DocumentRevision, DocumentType, Id, Issue, ProjectDocument, Transmittal } from '../types'
import { projectRefOf } from '@/lib/projectRef'

/** Display order for the project Documents tab. */
export const DOCUMENT_TYPE_ORDER: DocumentType[] = ['Drawing Set', 'BOM', 'Change Order', 'Submittal']

export const DOCUMENT_TYPE_LABEL: Record<DocumentType, string> = {
  'Drawing Set': 'Drawing sets',
  BOM: 'BOMs',
  'Change Order': 'Change orders',
  Submittal: 'Submittals',
}

/** Mock D365 link for a change order. The real version reads the D365 project contract lines. */
export interface D365ChangeOrderLink {
  d365Number: string
  status: 'Pending approval' | 'Approved'
  syncedAt: string
}

export interface DocumentSummary extends ProjectDocument {
  current: DocumentRevision | null
  revisionCount: number
  /** Mock SharePoint URL for the current revision */
  sharePointUrl: string
  /** Open issues found on any revision of this document */
  openIssueCount: number
  d365: D365ChangeOrderLink | null
}

export interface LinkedIssue {
  issue: Issue
  revisionLabel: string
  revisionStatus: DocumentRevision['status']
}

export interface DocumentDetail {
  document: DocumentSummary
  /** Newest first */
  revisions: DocumentRevision[]
  /** Newest first */
  transmittals: Transmittal[]
  issues: LinkedIssue[]
}

const isOpen = (i: Issue) => i.status !== 'Complete' && i.status !== 'Cancelled'

function revisionsOf(db: DemoDatabase, documentId: Id) {
  return db.revisions.filter((r) => r.documentId === documentId).sort((a, b) => b.issuedAt.localeCompare(a.issuedAt))
}

/** Mock SharePoint link. The real one is the driveItem webUrl with the version appended. */
export function sharePointDocumentUrl(db: DemoDatabase, doc: ProjectDocument, revision?: DocumentRevision | null) {
  const base = db.projects.find((p) => p.id === doc.projectId)?.sharePointUrl ?? 'https://diversified.sharepoint.example'
  // DPC folder for each document type (docs/sharepoint-folders.md)
  const folder = { 'Drawing Set': '4200-IFC', BOM: '1110-BOM', 'Change Order': '1600-CHANGE_ORDERS', Submittal: '4100-PROJECT_SUBMITTALS' }[doc.type]
  const version = revision ? `?version=${revision.sharePointVersionId}` : ''
  return `${dpcFolderUrl(base, folder, doc.number)}${version}`
}

/**
 * Mock of the D365 change order sync. Reads seed data and derives the D365 record
 * the real integration will return. Null for anything that is not a change order.
 */
export function syncChangeOrderFromD365(db: DemoDatabase, doc: ProjectDocument): D365ChangeOrderLink | null {
  if (doc.type !== 'Change Order') return null
  const project = db.projects.find((p) => p.id === doc.projectId)
  const current = db.revisions.find((r) => r.id === doc.currentRevisionId)
  // Change orders run through the CO workflow: D365 has the ones synced after signing, and the ones out for signature
  const co = db.changeOrders?.find((c) => c.documentId === doc.id)
  if (co) {
    if (co.d365) return { d365Number: co.d365.number, status: 'Approved', syncedAt: co.d365.syncedAt }
    if (co.status !== 'sent') return null
  }
  return {
    d365Number: `${project?.number ?? 'PRJ'}-${doc.number}`,
    status: current?.purpose === 'Signed' ? 'Approved' : 'Pending approval',
    syncedAt: current?.issuedAt ?? new Date().toISOString(),
  }
}

function summarize(db: DemoDatabase, doc: ProjectDocument): DocumentSummary {
  const revs = revisionsOf(db, doc.id)
  const revIds = new Set(revs.map((r) => r.id))
  const current = revs.find((r) => r.id === doc.currentRevisionId) ?? null
  return {
    ...doc,
    current,
    revisionCount: revs.length,
    sharePointUrl: sharePointDocumentUrl(db, doc, current),
    openIssueCount: db.issues.filter((i) => i.documentRevisionId && revIds.has(i.documentRevisionId) && isOpen(i)).length,
    d365: syncChangeOrderFromD365(db, doc),
  }
}

export async function listDocuments(projectId: Id): Promise<DocumentSummary[]> {
  await latency()
  const db = read()
  return db.documents
    .filter((d) => d.projectId === projectId)
    .map((d) => summarize(db, d))
    .sort((a, b) => DOCUMENT_TYPE_ORDER.indexOf(a.type) - DOCUMENT_TYPE_ORDER.indexOf(b.type) || a.number.localeCompare(b.number))
}

export async function getDocument(id: Id): Promise<DocumentDetail | null> {
  await latency()
  const db = read()
  const doc = db.documents.find((d) => d.id === id)
  if (!doc) return null
  const revisions = revisionsOf(db, id)
  const byId = new Map(revisions.map((r) => [r.id, r]))
  return {
    document: summarize(db, doc),
    revisions,
    transmittals: db.transmittals.filter((t) => t.documentId === id).sort((a, b) => b.sentAt.localeCompare(a.sentAt)),
    issues: db.issues
      .filter((i) => i.documentRevisionId && byId.has(i.documentRevisionId))
      .sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)) || b.seq - a.seq)
      .map((issue) => {
        const rev = byId.get(issue.documentRevisionId!)!
        return { issue, revisionLabel: rev.label, revisionStatus: rev.status }
      }),
  }
}

/** Where an issue's linked revision lives, for the issue page to link back to it. */
export interface RevisionRef {
  revisionId: Id
  revisionLabel: string
  revisionStatus: DocumentRevision['status']
  documentId: Id
  documentNumber: string
  documentTitle: string
  projectId: Id
  /** Route to the document page with this revision open */
  link: string
}

export async function getRevisionRef(revisionId: Id): Promise<RevisionRef | null> {
  await latency()
  const db = read()
  const rev = db.revisions.find((r) => r.id === revisionId)
  const doc = rev && db.documents.find((d) => d.id === rev.documentId)
  if (!rev || !doc) return null
  return {
    revisionId: rev.id,
    revisionLabel: rev.label,
    revisionStatus: rev.status,
    documentId: doc.id,
    documentNumber: doc.number,
    documentTitle: doc.title,
    projectId: doc.projectId,
    link: `/projects/${projectRefOf(doc.projectId)}/documents/${doc.id}?rev=${rev.id}`,
  }
}

// ---------- BOM compare ----------

export type BomChange = 'added' | 'removed' | 'qty' | 'same'

export interface BomDiffRow {
  key: string
  partNumber: string
  manufacturer: string
  description: string
  room: string
  change: BomChange
  qtyFrom: number
  qtyTo: number
  delta: number
}

export interface BomDiff {
  rows: BomDiffRow[]
  totals: {
    added: number
    removed: number
    changed: number
    unchanged: number
    qtyFrom: number
    qtyTo: number
    qtyDelta: number
  }
}

const lineKey = (l: BomLine) => `${l.partNumber}|${l.room}`

/**
 * Line by line BOM diff. A line is the same part in the same room; quantities of
 * duplicate lines are summed. Rows come back changes first, then unchanged lines.
 */
export function diffBomLines(from: BomLine[], to: BomLine[]): BomDiff {
  const group = (lines: BomLine[]) => {
    const m = new Map<string, BomLine>()
    lines.forEach((l) => {
      const k = lineKey(l)
      const existing = m.get(k)
      m.set(k, existing ? { ...existing, qty: existing.qty + l.qty } : { ...l })
    })
    return m
  }
  const a = group(from)
  const b = group(to)
  const keys = [...new Set([...a.keys(), ...b.keys()])]
  const rank: Record<BomChange, number> = { added: 0, removed: 1, qty: 2, same: 3 }
  const rows: BomDiffRow[] = keys
    .map((key) => {
      const la = a.get(key)
      const lb = b.get(key)
      const line = (lb ?? la)!
      const qtyFrom = la?.qty ?? 0
      const qtyTo = lb?.qty ?? 0
      const change: BomChange = !la ? 'added' : !lb ? 'removed' : qtyFrom !== qtyTo ? 'qty' : 'same'
      return {
        key,
        partNumber: line.partNumber,
        manufacturer: line.manufacturer,
        description: line.description,
        room: line.room,
        change,
        qtyFrom,
        qtyTo,
        delta: qtyTo - qtyFrom,
      }
    })
    .sort((x, y) => rank[x.change] - rank[y.change] || x.partNumber.localeCompare(y.partNumber))
  const count = (c: BomChange) => rows.filter((r) => r.change === c).length
  const qtyFrom = rows.reduce((s, r) => s + r.qtyFrom, 0)
  const qtyTo = rows.reduce((s, r) => s + r.qtyTo, 0)
  return {
    rows,
    totals: { added: count('added'), removed: count('removed'), changed: count('qty'), unchanged: count('same'), qtyFrom, qtyTo, qtyDelta: qtyTo - qtyFrom },
  }
}

/** Compare two revisions of the same BOM. */
export async function compareBom(revAId: Id, revBId: Id): Promise<BomDiff & { from: DocumentRevision; to: DocumentRevision }> {
  await latency()
  const db = read()
  const from = db.revisions.find((r) => r.id === revAId)
  const to = db.revisions.find((r) => r.id === revBId)
  if (!from || !to) throw new Error('Revision not found')
  if (from.documentId !== to.documentId) throw new Error('Revisions belong to different documents')
  if (!from.bomLines || !to.bomLines) throw new Error('Only BOM revisions can be compared')
  return { ...diffBomLines(from.bomLines, to.bomLines), from, to }
}
