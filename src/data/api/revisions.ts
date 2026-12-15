import { latency, newId, read, write } from '../store'
import type { BomLine, DemoDatabase, DocumentRevision, DocumentType, Id, ProjectRole, RevisionPurpose, Transmittal } from '../types'
import { diffBomLines, type BomDiff } from './documents'
import { notify } from './notify'
import { requireCurrentUser } from './session'
import { projectRefOf } from '@/lib/projectRef'
import { joinParts } from '@/lib/utils'

// ---------- Labels ----------

/**
 * Suggest the label for the next revision. Numbers count up (IFC Rev 2 to IFC Rev 3),
 * letters step forward (Rev C to Rev D), DI moves to IFC Rev 1 and a draft CO to Signed.
 */
export function nextRevisionLabel(label: string | null | undefined): string {
  const current = (label ?? '').trim()
  if (!current) return 'Rev 0'
  if (current === 'DI') return 'IFC Rev 1'
  if (current === 'Draft') return 'Signed'
  const num = current.match(/^(.*?)(\d+)$/)
  if (num) return `${num[1]}${Number(num[2]) + 1}`
  const letter = current.match(/^(.*\s)([A-Y])$/)
  if (letter) return `${letter[1]}${String.fromCharCode(letter[2].charCodeAt(0) + 1)}`
  return `${current} Rev 1`
}

/** The purpose a new revision most likely carries, given the current one. */
export function nextRevisionPurpose(current: Pick<DocumentRevision, 'label' | 'purpose'> | null | undefined): RevisionPurpose {
  if (!current) return 'For Review'
  if (current.label === 'DI') return 'IFC'
  if (current.purpose === 'Draft') return 'Signed'
  return current.purpose
}

// ---------- BOM lines from a paste or CSV ----------

export interface BomParseResult {
  lines: BomLine[]
  /** One per bad row, with its 1 based row number in the pasted text */
  errors: { row: number; message: string }[]
}

const HEADER_ALIASES: Record<keyof BomLine, string[]> = {
  partNumber: ['part', 'part number', 'part #', 'part no', 'model', 'model number', 'item'],
  manufacturer: ['manufacturer', 'mfr', 'mfg', 'make', 'brand'],
  description: ['description', 'desc'],
  qty: ['qty', 'quantity', 'count'],
  room: ['room', 'location', 'space', 'area'],
}
const POSITIONAL: (keyof BomLine)[] = ['partNumber', 'manufacturer', 'description', 'qty', 'room']

/** Split one CSV or tab separated row. Handles quoted fields and doubled quotes. */
function splitRow(row: string, delimiter: string): string[] {
  const cells: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < row.length; i++) {
    const ch = row[i]
    if (quoted) {
      if (ch === '"' && row[i + 1] === '"') {
        cell += '"'
        i++
      } else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === delimiter) {
      cells.push(cell.trim())
      cell = ''
    } else cell += ch
  }
  cells.push(cell.trim())
  return cells
}

/**
 * Read BOM lines pasted from Excel (tab separated) or a CSV file. A header row is
 * optional; without one the columns are part, manufacturer, description, qty, room.
 */
export function parseBomCsv(text: string): BomParseResult {
  const rows = text
    .split(/\r?\n/)
    .map((r, i) => ({ text: r, row: i + 1 }))
    .filter((r) => r.text.trim())
  if (!rows.length) return { lines: [], errors: [] }
  const delimiter = rows[0].text.includes('\t') ? '\t' : ','

  let columns = POSITIONAL
  const first = splitRow(rows[0].text, delimiter).map((c) => c.toLowerCase())
  const headerCols = first.map((c) => (Object.keys(HEADER_ALIASES) as (keyof BomLine)[]).find((k) => HEADER_ALIASES[k].includes(c)))
  const hasHeader = headerCols.includes('partNumber') && headerCols.includes('qty')
  if (hasHeader) {
    columns = headerCols as (keyof BomLine)[]
    rows.shift()
  }

  const lines: BomLine[] = []
  const errors: BomParseResult['errors'] = []
  for (const { text: raw, row } of rows) {
    const cells = splitRow(raw, delimiter)
    const get = (k: keyof BomLine) => {
      const idx = columns.indexOf(k)
      return idx >= 0 ? (cells[idx] ?? '') : ''
    }
    const partNumber = get('partNumber')
    const qtyText = get('qty')
    if (!partNumber) {
      errors.push({ row, message: 'Missing part number' })
      continue
    }
    const qty = Number(qtyText.replace(/,/g, ''))
    if (!Number.isInteger(qty) || qty <= 0) {
      errors.push({ row, message: `Qty for ${partNumber} must be a whole number above 0` })
      continue
    }
    lines.push({ partNumber, manufacturer: get('manufacturer'), description: get('description'), qty, room: get('room') })
  }
  return { lines, errors }
}

const csvCell = (v: string | number) => {
  const s = String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** BOM lines as CSV with a header row, for starting a new revision from the current one. */
export function bomLinesToCsv(lines: BomLine[]): string {
  const header = 'Part,Manufacturer,Description,Qty,Room'
  return [header, ...lines.map((l) => [l.partNumber, l.manufacturer, l.description, l.qty, l.room].map(csvCell).join(','))].join('\n')
}

// ---------- Who can issue, and who hears about it ----------

/** Roles that get a new revision by default. Viewers and clients are opt in. */
const DEFAULT_NOTIFY_ROLES: ProjectRole[] = ['pm', 'de', 'lead', 'installer', 'programmer']
const ISSUER_ROLES: ProjectRole[] = ['pm', 'de', 'lead', 'programmer']

export interface RevisionRecipient {
  /** A user id or a contact id */
  id: Id
  kind: 'user' | 'contact'
  name: string
  /** Project role for team members, job title and company for outside contacts */
  detail: string
  defaultSelected: boolean
}

export interface RevisionDraftContext {
  canIssue: boolean
  suggestedLabel: string
  suggestedPurpose: RevisionPurpose
  /** Lines of the current BOM revision, so a new one can start from them */
  currentBomLines: BomLine[] | null
  recipients: RevisionRecipient[]
  /** Open issues logged against the current revision. They will move to a superseded rev. */
  openIssuesOnCurrent: number
  /** SharePoint version the mock upload will get */
  nextSharePointVersion: string
}

const ROLE_LABEL: Record<ProjectRole, string> = {
  pm: 'Project manager',
  pc: 'Project coordinator',
  de: 'Design engineer',
  lead: 'Install lead',
  installer: 'Installer',
  programmer: 'Programmer',
  viewer: 'Viewer',
  client: 'Client',
  contractor: 'Contractor',
}

function canIssueOn(db: DemoDatabase, userId: Id, projectId: Id) {
  const user = db.users.find((u) => u.id === userId)
  if (user?.appRole === 'admin') return true
  return db.projectMembers.some((m) => m.projectId === projectId && m.userId === userId && ISSUER_ROLES.includes(m.role))
}

function projectRecipients(db: DemoDatabase, projectId: Id): RevisionRecipient[] {
  const project = db.projects.find((p) => p.id === projectId)
  const client = db.organizations.find((o) => o.id === project?.clientOrgId)
  const team: RevisionRecipient[] = db.projectMembers
    .filter((m) => m.projectId === projectId)
    .map((m) => ({
      id: m.userId,
      kind: 'user' as const,
      name: db.users.find((u) => u.id === m.userId)?.name ?? 'Unknown',
      detail: ROLE_LABEL[m.role],
      defaultSelected: DEFAULT_NOTIFY_ROLES.includes(m.role),
    }))
  // Owner side contacts and the GC on the job get email transmittals
  const outside: RevisionRecipient[] = db.contacts
    .filter((c) => c.company === client?.name || c.company === 'BrightBuild Construction')
    .map((c) => ({ id: c.id, kind: 'contact' as const, name: c.name, detail: joinParts([c.role, c.company]), defaultSelected: false }))
  return [...team, ...outside]
}

const isOpen = (status: string) => status !== 'Complete' && status !== 'Cancelled'

/** Everything the issue revision form needs to start: suggested label, recipients, current BOM. */
export async function getRevisionDraftContext(documentId: Id): Promise<RevisionDraftContext> {
  await latency()
  const me = requireCurrentUser()
  const db = read()
  const doc = db.documents.find((d) => d.id === documentId)
  if (!doc) throw new Error('Document not found')
  const current = db.revisions.find((r) => r.id === doc.currentRevisionId) ?? null
  return {
    canIssue: canIssueOn(db, me.id, doc.projectId),
    suggestedLabel: nextRevisionLabel(current?.label),
    suggestedPurpose: nextRevisionPurpose(current),
    currentBomLines: doc.type === 'BOM' ? (current?.bomLines ?? []) : null,
    // The person issuing is on the transmittal only if they pick themselves
    recipients: projectRecipients(db, doc.projectId).map((r) => (r.id === me.id ? { ...r, defaultSelected: false } : r)),
    openIssuesOnCurrent: current ? db.issues.filter((i) => i.documentRevisionId === current.id && isOpen(i.status)).length : 0,
    nextSharePointVersion: nextSharePointVersion(db, doc.id),
  }
}

/** Compare pasted BOM lines against the current revision before issuing. */
export async function previewBomRevision(documentId: Id, lines: BomLine[]): Promise<BomDiff & { fromLabel: string }> {
  await latency()
  const db = read()
  const doc = db.documents.find((d) => d.id === documentId)
  if (!doc) throw new Error('Document not found')
  const current = db.revisions.find((r) => r.id === doc.currentRevisionId)
  return { ...diffBomLines(current?.bomLines ?? [], lines), fromLabel: current?.label ?? 'Nothing issued' }
}

// ---------- Issue a revision ----------

export interface NewRevisionInput {
  documentId: Id
  label: string
  purpose: RevisionPurpose
  changeSummary: string
  /** Mock SharePoint upload. The file name is kept; the bytes stay on the device in the demo. */
  fileName?: string | null
  /** Required for a BOM */
  bomLines?: BomLine[]
  /** Change orders only, in USD */
  value?: number
  /** User and contact ids to notify and list on the transmittal */
  recipientIds: Id[]
  /** Transmittal note. Defaults to the label and purpose. */
  note?: string
}

export interface IssuedRevision {
  revision: DocumentRevision
  superseded: DocumentRevision | null
  transmittal: Transmittal
  /** Open issues that were found on the revision this one replaced */
  issuesOnSupersededRev: number
}

/** The SharePoint version id the mock upload will get: the next major version. */
function nextSharePointVersion(db: DemoDatabase, documentId: Id) {
  const majors = db.revisions.filter((r) => r.documentId === documentId).map((r) => Math.floor(Number(r.sharePointVersionId) || 0))
  return `${Math.max(0, ...majors) + 1}.0`
}

/**
 * Issue a new revision. The current revision becomes superseded and the new one
 * current, the project team is notified (document.revised) and a transmittal is logged.
 */
export async function issueRevision(input: NewRevisionInput): Promise<IssuedRevision> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const doc = db.documents.find((d) => d.id === input.documentId)
    if (!doc) throw new Error('Document not found')
    if (!canIssueOn(db, me.id, doc.projectId)) throw new Error('Only the PM, engineers and leads on this project can issue revisions')
    const label = input.label.trim()
    const changeSummary = input.changeSummary.trim().replace(/\.$/, '')
    if (!label) throw new Error('Give the revision a label')
    if (!changeSummary) throw new Error('Say what changed in this revision')
    const siblings = db.revisions.filter((r) => r.documentId === doc.id)
    if (siblings.some((r) => r.label.toLowerCase() === label.toLowerCase())) throw new Error(`${label} already exists on ${doc.number}`)
    if (doc.type === 'BOM' && !input.bomLines?.length) throw new Error('Add the BOM lines for this revision')

    const nowIso = new Date().toISOString()
    const previous = siblings.find((r) => r.id === doc.currentRevisionId) ?? null
    const revision: DocumentRevision = {
      id: newId('rev'),
      documentId: doc.id,
      label,
      purpose: input.purpose,
      status: 'current',
      issuedById: me.id,
      issuedAt: nowIso,
      changeSummary,
      sharePointVersionId: nextSharePointVersion(db, doc.id),
      ...(input.fileName ? { fileName: input.fileName } : {}),
      ...(doc.type === 'BOM' ? { bomLines: input.bomLines!.map((l) => ({ ...l })) } : {}),
      ...(doc.type === 'Change Order' ? { value: input.value ?? previous?.value ?? 0 } : {}),
    }

    if (previous) previous.status = 'superseded'
    db.revisions.push(revision)
    doc.currentRevisionId = revision.id

    const audit = { entity: 'document' as const, entityId: doc.id, projectId: doc.projectId, actorId: me.id, at: nowIso }
    db.activity.push({ id: newId('a'), ...audit, action: 'revised', field: 'currentRevision', oldValue: previous?.label ?? null, newValue: label })
    if (previous)
      db.activity.push({
        id: newId('a'),
        ...audit,
        action: 'superseded',
        field: `${previous.label} status`,
        oldValue: 'current',
        newValue: 'superseded',
      })

    // Who gets it: the people picked on the form, team members and outside contacts alike
    const recipients = [...new Set(input.recipientIds)]
    const nameOf = (id: Id) => db.users.find((u) => u.id === id)?.name ?? db.contacts.find((c) => c.id === id)?.name
    const sentTo = recipients.map(nameOf).filter((n): n is string => !!n)
    const transmittal: Transmittal = {
      id: newId('t'),
      documentId: doc.id,
      revisionId: revision.id,
      sentTo,
      sentById: me.id,
      sentAt: nowIso,
      note: input.note?.trim() || `${label} issued for ${input.purpose}`,
    }
    db.transmittals.push(transmittal)
    db.activity.push({ id: newId('a'), ...audit, action: 'transmitted', field: 'transmittal', oldValue: null, newValue: sentTo.join(', ') })

    const issuesOnSupersededRev = previous ? db.issues.filter((i) => i.documentRevisionId === previous.id && isOpen(i.status)).length : 0
    const issueNote = issuesOnSupersededRev
      ? ` ${issuesOnSupersededRev} open ${issuesOnSupersededRev === 1 ? 'issue was' : 'issues were'} found on ${previous!.label}. Check ${issuesOnSupersededRev === 1 ? 'it' : 'them'} against ${label}.`
      : ''
    const replaces = previous ? ` It replaces ${previous.label}, which is now superseded.` : ''
    notify(db, {
      event: 'document.revised',
      recipientIds: recipients,
      actorId: me.id,
      title: `${doc.number} ${label} issued`,
      body: `${me.name} issued ${doc.title} ${label} for ${input.purpose}. ${changeSummary}.${replaces}${issueNote}`,
      link: `/projects/${projectRefOf(doc.projectId)}/documents/${doc.id}`,
      projectId: doc.projectId,
      at: nowIso,
    })

    return { revision, superseded: previous, transmittal, issuesOnSupersededRev }
  })
}

// ---------- Superseded revision hint for issues ----------

export interface SupersededRevisionHint {
  foundOnLabel: string
  documentNumber: string
  currentLabel: string
  /** Document page with the current revision open */
  currentLink: string
}

/** For an issue found on a revision that has since been replaced: what is current now. Null when still current. */
export async function getSupersededRevisionHint(revisionId: Id): Promise<SupersededRevisionHint | null> {
  await latency()
  const db = read()
  const rev = db.revisions.find((r) => r.id === revisionId)
  if (!rev || rev.status === 'current') return null
  const doc = db.documents.find((d) => d.id === rev.documentId)
  const current = doc && db.revisions.find((r) => r.id === doc.currentRevisionId)
  if (!doc || !current || current.id === rev.id) return null
  return {
    foundOnLabel: rev.label,
    documentNumber: doc.number,
    currentLabel: current.label,
    currentLink: `/projects/${projectRefOf(doc.projectId)}/documents/${doc.id}`,
  }
}

/** Purposes offered on the issue revision form, by document type. */
export const REVISION_PURPOSES: Record<DocumentType, RevisionPurpose[]> = {
  'Drawing Set': ['For Review', 'IFC', 'As Built'],
  BOM: ['For Review', 'IFC', 'As Built'],
  Submittal: ['For Review', 'As Built'],
  'Change Order': ['Draft', 'Signed'],
}
