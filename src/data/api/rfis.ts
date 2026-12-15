import { daysPast, shiftISO, todayISO } from '@/lib/dates'
import { latency, newId, read, write } from '../store'
import type { Contact, DemoDatabase, Id, PartyRef, Rfi, RfiImpact, RfiStatus, WorkflowMessage } from '../types'
import { canEditProjectIn } from './projects'
import { issueNumber } from './issues'
import { notify } from './notify'
import { requireCurrentUser } from './session'
import {
  activityViews,
  addMessage,
  audit,
  messageViews,
  partyInfo,
  partyName,
  partyOptions,
  recipientIds,
  RFI_TURNAROUND_DAYS,
  userRef,
  type ActivityView,
  type MessageView,
  type PartyInfo,
} from './workflow'
import { projectRefOf } from '@/lib/projectRef'
import { joinParts } from '@/lib/utils'

/**
 * RFIs: Div asks the architect, engineer, GC or owner a question, the ball
 * sits with them until they answer, then comes back to Div to review and
 * close. Draft, Open, Answered, Closed (or Void).
 */

/** Two digits like Div's RFI form (RFI-05), more once a job passes 99 */
export const rfiNumber = (seq: number) => `RFI-${String(seq).padStart(2, '0')}`
export const rfiLink = (rfi: Pick<Rfi, 'id' | 'projectId'>) => `/projects/${projectRefOf(rfi.projectId)}/rfis/${rfi.id}`
export const OPEN_RFI_STATUSES: RfiStatus[] = ['Open', 'Answered']
export const isRfiOpen = (s: RfiStatus) => OPEN_RFI_STATUSES.includes(s)

/** Days past due, only while the RFI waits on the party who must answer. */
export function rfiDaysPastDue(rfi: Pick<Rfi, 'status' | 'dueDate'>, today = todayISO()) {
  if (rfi.status !== 'Open' || !rfi.dueDate) return 0
  return Math.max(0, daysPast(rfi.dueDate, today))
}

/** Calendar days from send to answer (or to today if still open). */
export function rfiDaysOpen(rfi: Pick<Rfi, 'sentAt' | 'answeredAt' | 'closedAt'>, today = todayISO()) {
  if (!rfi.sentAt) return null
  const end = (rfi.answeredAt ?? rfi.closedAt)?.slice(0, 10) ?? today
  return Math.max(0, daysPast(rfi.sentAt.slice(0, 10), end))
}

// ---------- Reads ----------

export interface RfiRow {
  id: Id
  projectId: Id
  number: string
  seq: number
  subject: string
  status: RfiStatus
  specSection: string
  drawingRef: string
  assignedTo: PartyInfo | null
  ballInCourt: PartyInfo | null
  authorName: string
  dueDate: string | null
  sentAt: string | null
  answeredAt: string | null
  daysOpen: number | null
  daysPastDue: number
  costImpact: RfiImpact
  scheduleImpact: RfiImpact
  responseCount: number
  attachmentCount: number
  clientVisible: boolean
  revisionLabel: string | null
}

function toRow(db: DemoDatabase, rfi: Rfi, today: string): RfiRow {
  const msgs = db.workflowMessages.filter((m) => m.itemKind === 'rfi' && m.itemId === rfi.id)
  const rev = rfi.revisionId ? db.revisions.find((r) => r.id === rfi.revisionId) : null
  const doc = rev ? db.documents.find((d) => d.id === rev.documentId) : null
  return {
    id: rfi.id,
    projectId: rfi.projectId,
    number: rfiNumber(rfi.seq),
    seq: rfi.seq,
    subject: rfi.subject,
    status: rfi.status,
    specSection: rfi.specSection,
    drawingRef: rfi.drawingRef,
    assignedTo: partyInfo(db, rfi.assignedTo),
    ballInCourt: partyInfo(db, rfi.ballInCourt),
    authorName: db.users.find((u) => u.id === rfi.authorId)?.name ?? '',
    dueDate: rfi.dueDate,
    sentAt: rfi.sentAt,
    answeredAt: rfi.answeredAt,
    daysOpen: rfiDaysOpen(rfi, today),
    daysPastDue: rfiDaysPastDue(rfi, today),
    costImpact: rfi.costImpact,
    scheduleImpact: rfi.scheduleImpact,
    responseCount: msgs.filter((m) => m.kind !== 'question').length,
    attachmentCount: msgs.reduce((n, m) => n + m.attachments.length, 0),
    clientVisible: rfi.clientVisible,
    revisionLabel: rev && doc ? `${doc.number} ${rev.label}` : null,
  }
}

export function listRfiRows(db: DemoDatabase, projectId: Id, today = todayISO()): RfiRow[] {
  return db.rfis
    .filter((r) => r.projectId === projectId)
    .sort((a, b) => b.seq - a.seq)
    .map((r) => toRow(db, r, today))
}

export async function listRfis(projectId: Id): Promise<RfiRow[]> {
  await latency()
  return listRfiRows(read(), projectId)
}

export interface RfiStats {
  open: number
  inDivCourt: number
  pastDue: number
  /** Average calendar days from send to answer, over answered RFIs */
  avgDaysToAnswer: number | null
}

export function rfiStats(rows: RfiRow[]): RfiStats {
  const open = rows.filter((r) => isRfiOpen(r.status))
  const answered = rows.filter((r) => r.answeredAt && r.daysOpen != null)
  return {
    open: open.length,
    inDivCourt: open.filter((r) => r.ballInCourt?.internal).length,
    pastDue: rows.filter((r) => r.daysPastDue > 0).length,
    avgDaysToAnswer: answered.length ? Math.round((answered.reduce((n, r) => n + (r.daysOpen ?? 0), 0) / answered.length) * 10) / 10 : null,
  }
}

export interface RfiDetail {
  rfi: Rfi
  row: RfiRow
  project: { id: Id; code: string; name: string }
  author: PartyInfo | null
  distribution: PartyInfo[]
  messages: MessageView[]
  activity: ActivityView[]
  revision: { id: Id; label: string; documentId: Id; documentNumber: string; documentTitle: string; link: string; current: boolean } | null
  issue: { id: Id; number: string; title: string; link: string } | null
}

export async function getRfi(id: Id): Promise<RfiDetail | null> {
  await latency()
  const db = read()
  const rfi = db.rfis.find((r) => r.id === id)
  const project = rfi && db.projects.find((p) => p.id === rfi.projectId)
  if (!rfi || !project) return null
  const rev = rfi.revisionId ? db.revisions.find((r) => r.id === rfi.revisionId) : null
  const doc = rev ? db.documents.find((d) => d.id === rev.documentId) : rfi.documentId ? db.documents.find((d) => d.id === rfi.documentId) : null
  const issue = rfi.issueId ? db.issues.find((i) => i.id === rfi.issueId) : null
  return {
    rfi: { ...rfi },
    row: toRow(db, rfi, todayISO()),
    project: { id: project.id, code: project.code, name: project.name },
    author: partyInfo(db, userRef(rfi.authorId)),
    distribution: rfi.distribution.map((p) => partyInfo(db, p)).filter((p): p is PartyInfo => !!p),
    messages: messageViews(db, 'rfi', rfi.id),
    activity: activityViews(db, 'rfi', rfi.id),
    revision:
      rev && doc
        ? { id: rev.id, label: rev.label, documentId: doc.id, documentNumber: doc.number, documentTitle: doc.title, link: `/projects/${projectRefOf(doc.projectId)}/documents/${doc.id}?rev=${rev.id}`, current: rev.status === 'current' }
        : null,
    issue: issue ? { id: issue.id, number: `${project.code} ${issueNumber(issue.seq)}`, title: issue.title, link: `/projects/${projectRefOf(project.id)}/issues/${issue.id}` } : null,
  }
}

export interface WorkflowFormOptions {
  parties: PartyInfo[]
  drawings: { revisionId: Id; documentId: Id; label: string; current: boolean }[]
  issues: { id: Id; label: string }[]
}

/** Pickers for the new RFI and new submittal forms. */
export async function getWorkflowFormOptions(projectId: Id): Promise<WorkflowFormOptions> {
  await latency()
  const db = read()
  const project = db.projects.find((p) => p.id === projectId)
  const docs = db.documents.filter((d) => d.projectId === projectId && (d.type === 'Drawing Set' || d.type === 'Submittal' || d.type === 'BOM'))
  const drawings = docs.flatMap((d) =>
    db.revisions
      .filter((r) => r.documentId === d.id && r.status !== 'void')
      .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt))
      .map((r) => ({ revisionId: r.id, documentId: d.id, label: `${d.number} ${r.label}${r.status === 'current' ? ' (current)' : ''}`, current: r.status === 'current' })),
  )
  const issues = db.issues
    .filter((i) => i.projectId === projectId && i.status !== 'Complete' && i.status !== 'Cancelled')
    .sort((a, b) => b.seq - a.seq)
    .map((i) => ({ id: i.id, label: `${project?.code ?? ''} ${issueNumber(i.seq)} ${i.title}`.trim() }))
  return { parties: partyOptions(db, projectId), drawings, issues }
}

// ---------- Writes ----------

export interface NewRfi {
  projectId: Id
  subject: string
  question: string
  proposal?: string
  specSection?: string
  drawingRef?: string
  revisionId?: Id | null
  issueId?: Id | null
  assignedTo: PartyRef
  distribution?: PartyRef[]
  costImpact?: RfiImpact
  scheduleImpact?: RfiImpact
  dueDate?: string | null
  clientVisible?: boolean
  attachments?: WorkflowMessage['attachments']
  /** Send now, or save as a draft */
  send: boolean
}

export async function createRfi(input: NewRfi): Promise<Rfi> {
  await latency()
  const me = requireCurrentUser()
  if (!input.subject.trim()) throw new Error('Add a subject.')
  if (!input.question.trim()) throw new Error('Add the question.')
  return write((db) => {
    const project = db.projects.find((p) => p.id === input.projectId)
    if (!project) throw new Error('Project not found')
    const seq = Math.max(0, ...db.rfis.filter((r) => r.projectId === input.projectId).map((r) => r.seq)) + 1
    const nowIso = new Date().toISOString()
    const rev = input.revisionId ? db.revisions.find((r) => r.id === input.revisionId) : null
    const rfi: Rfi = {
      id: newId('rfi'),
      projectId: project.id,
      seq,
      subject: input.subject.trim(),
      question: input.question.trim(),
      proposal: input.proposal?.trim() ?? '',
      specSection: input.specSection?.trim() ?? '',
      drawingRef: input.drawingRef?.trim() ?? '',
      documentId: rev?.documentId ?? null,
      revisionId: rev?.id ?? null,
      issueId: input.issueId ?? null,
      status: 'Draft',
      ballInCourt: userRef(me),
      assignedTo: input.assignedTo,
      authorId: me.id,
      distribution: input.distribution ?? [],
      costImpact: input.costImpact ?? 'None',
      scheduleImpact: input.scheduleImpact ?? 'None',
      dueDate: input.dueDate ?? null,
      sentAt: null,
      answeredAt: null,
      closedAt: null,
      clientVisible: input.clientVisible ?? false,
      createdAt: nowIso,
      updatedAt: nowIso,
    }
    db.rfis.push(rfi)
    audit(db, { entity: 'rfi', entityId: rfi.id, projectId: rfi.projectId, actorId: me.id, action: 'created' })
    if (input.attachments?.length)
      addMessage(db, { itemKind: 'rfi', itemId: rfi.id, author: userRef(me), loggedById: null, kind: 'note', body: 'Attached for reference.', attachments: input.attachments })
    if (input.send) sendInDb(db, rfi, me.id)
    return { ...rfi }
  })
}

function sendInDb(db: DemoDatabase, rfi: Rfi, actorId: Id) {
  const nowIso = new Date().toISOString()
  const project = db.projects.find((p) => p.id === rfi.projectId)!
  const before = rfi.status
  rfi.status = 'Open'
  rfi.sentAt = nowIso
  rfi.ballInCourt = rfi.assignedTo
  rfi.dueDate = rfi.dueDate ?? shiftISO(nowIso.slice(0, 10), RFI_TURNAROUND_DAYS)
  rfi.updatedAt = nowIso
  addMessage(db, { itemKind: 'rfi', itemId: rfi.id, author: userRef(actorId), loggedById: null, kind: 'question', body: rfi.question })
  audit(db, { entity: 'rfi', entityId: rfi.id, projectId: rfi.projectId, actorId, action: 'sent', field: 'status', oldValue: before, newValue: 'Open' })
  const author = db.users.find((u) => u.id === actorId)
  notify(db, {
    event: 'rfi.sent',
    recipientIds: [...recipientIds(rfi.assignedTo, ...rfi.distribution), project.pmId],
    actorId,
    title: `${project.code} ${rfiNumber(rfi.seq)}: ${rfi.subject}`,
    body: `${author?.name ?? 'Diversified'} sent an RFI on ${project.name}. Response needed by ${rfi.dueDate}.`,
    link: rfiLink(rfi),
    projectId: rfi.projectId,
  })
}

export async function sendRfi(id: Id): Promise<Rfi> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const rfi = db.rfis.find((r) => r.id === id)
    if (!rfi) throw new Error('RFI not found')
    if (rfi.status !== 'Draft') throw new Error('Only a draft can be sent.')
    sendInDb(db, rfi, me.id)
    return { ...rfi }
  })
}

export interface RfiResponseInput {
  body: string
  /** Who wrote it. Defaults to the signed in user. Set to the outside party when logging an answer that came by email. */
  author?: PartyRef
  /** The official answer moves the RFI to Answered and hands the ball back to Div */
  official: boolean
  attachments?: WorkflowMessage['attachments']
}

export async function respondToRfi(id: Id, input: RfiResponseInput): Promise<Rfi> {
  await latency()
  const me = requireCurrentUser()
  if (!input.body.trim()) throw new Error('Write the response.')
  return write((db) => {
    const rfi = db.rfis.find((r) => r.id === id)
    if (!rfi) throw new Error('RFI not found')
    if (rfi.status === 'Closed' || rfi.status === 'Void') throw new Error('This RFI is closed.')
    if (input.official && rfi.status !== 'Open') throw new Error('Only an open RFI can be answered.')
    const project = db.projects.find((p) => p.id === rfi.projectId)!
    const author = input.author ?? userRef(me)
    const loggedById = author.kind === 'user' && author.id === me.id ? null : me.id
    const nowIso = new Date().toISOString()
    addMessage(db, { itemKind: 'rfi', itemId: rfi.id, author, loggedById, kind: input.official ? 'answer' : 'response', body: input.body.trim(), attachments: input.attachments ?? [] })
    rfi.updatedAt = nowIso
    const who = partyName(db, author)
    if (input.official) {
      rfi.status = 'Answered'
      rfi.answeredAt = nowIso
      const oldBall = partyName(db, rfi.ballInCourt)
      rfi.ballInCourt = userRef(rfi.authorId)
      audit(db, { entity: 'rfi', entityId: rfi.id, projectId: rfi.projectId, actorId: me.id, action: 'answered', field: 'status', oldValue: 'Open', newValue: 'Answered' })
      audit(db, { entity: 'rfi', entityId: rfi.id, projectId: rfi.projectId, actorId: me.id, action: 'updated', field: 'ballInCourt', oldValue: oldBall, newValue: partyName(db, rfi.ballInCourt) })
      notify(db, {
        event: 'rfi.answered',
        recipientIds: [rfi.authorId, project.pmId, ...recipientIds(...rfi.distribution)],
        actorId: me.id,
        title: `${project.code} ${rfiNumber(rfi.seq)} answered`,
        body: `${who} answered "${rfi.subject}". Review and close, or ask a follow up.`,
        link: rfiLink(rfi),
        projectId: rfi.projectId,
      })
    } else {
      audit(db, { entity: 'rfi', entityId: rfi.id, projectId: rfi.projectId, actorId: me.id, action: 'responded' })
    }
    return { ...rfi }
  })
}

/** Div is not satisfied with the answer: send a follow up and hand the ball back. */
export async function followUpRfi(id: Id, body: string, attachments: WorkflowMessage['attachments'] = []): Promise<Rfi> {
  await latency()
  const me = requireCurrentUser()
  if (!body.trim()) throw new Error('Write the follow up question.')
  return write((db) => {
    const rfi = db.rfis.find((r) => r.id === id)
    if (!rfi) throw new Error('RFI not found')
    if (rfi.status !== 'Answered') throw new Error('Only an answered RFI takes a follow up.')
    const project = db.projects.find((p) => p.id === rfi.projectId)!
    const nowIso = new Date().toISOString()
    addMessage(db, { itemKind: 'rfi', itemId: rfi.id, author: userRef(me), loggedById: null, kind: 'question', body: body.trim(), attachments })
    rfi.status = 'Open'
    rfi.answeredAt = null
    rfi.ballInCourt = rfi.assignedTo
    rfi.dueDate = shiftISO(nowIso.slice(0, 10), RFI_TURNAROUND_DAYS)
    rfi.updatedAt = nowIso
    audit(db, { entity: 'rfi', entityId: rfi.id, projectId: rfi.projectId, actorId: me.id, action: 'followUp', field: 'status', oldValue: 'Answered', newValue: 'Open' })
    notify(db, {
      event: 'rfi.sent',
      recipientIds: [...recipientIds(rfi.assignedTo, ...rfi.distribution), project.pmId],
      actorId: me.id,
      title: `${project.code} ${rfiNumber(rfi.seq)} follow up: ${rfi.subject}`,
      body: `${me.name} needs more on this RFI. Response needed by ${rfi.dueDate}.`,
      link: rfiLink(rfi),
      projectId: rfi.projectId,
    })
    return { ...rfi }
  })
}

export async function closeRfi(id: Id, note = ''): Promise<Rfi> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const rfi = db.rfis.find((r) => r.id === id)
    if (!rfi) throw new Error('RFI not found')
    if (!isRfiOpen(rfi.status)) throw new Error('Only an open or answered RFI can be closed.')
    const project = db.projects.find((p) => p.id === rfi.projectId)!
    const nowIso = new Date().toISOString()
    const before = rfi.status
    if (note.trim()) addMessage(db, { itemKind: 'rfi', itemId: rfi.id, author: userRef(me), loggedById: null, kind: 'note', body: note.trim() })
    rfi.status = 'Closed'
    rfi.closedAt = nowIso
    rfi.ballInCourt = null
    rfi.updatedAt = nowIso
    audit(db, { entity: 'rfi', entityId: rfi.id, projectId: rfi.projectId, actorId: me.id, action: 'closed', field: 'status', oldValue: before, newValue: 'Closed' })
    notify(db, {
      event: 'rfi.closed',
      recipientIds: [rfi.authorId, project.pmId, ...recipientIds(rfi.assignedTo, ...rfi.distribution)],
      actorId: me.id,
      title: `${project.code} ${rfiNumber(rfi.seq)} closed`,
      body: note.trim() ? `${rfi.subject}. ${me.name}: ${note.trim()}` : rfi.subject,
      link: rfiLink(rfi),
      projectId: rfi.projectId,
    })
    return { ...rfi }
  })
}

export async function voidRfi(id: Id, reason: string): Promise<Rfi> {
  await latency()
  const me = requireCurrentUser()
  if (!reason.trim()) throw new Error('Say why the RFI is void.')
  return write((db) => {
    const rfi = db.rfis.find((r) => r.id === id)
    if (!rfi) throw new Error('RFI not found')
    if (rfi.status === 'Closed' || rfi.status === 'Void') throw new Error('This RFI is already closed.')
    const before = rfi.status
    addMessage(db, { itemKind: 'rfi', itemId: rfi.id, author: userRef(me), loggedById: null, kind: 'note', body: `Void: ${reason.trim()}` })
    rfi.status = 'Void'
    rfi.ballInCourt = null
    rfi.closedAt = new Date().toISOString()
    rfi.updatedAt = rfi.closedAt
    audit(db, { entity: 'rfi', entityId: rfi.id, projectId: rfi.projectId, actorId: me.id, action: 'voided', field: 'status', oldValue: before, newValue: 'Void' })
    return { ...rfi }
  })
}

export type RfiPatch = Partial<Pick<Rfi, 'dueDate' | 'clientVisible' | 'costImpact' | 'scheduleImpact' | 'specSection' | 'drawingRef' | 'subject' | 'proposal'>>
const RFI_TRACKED: (keyof RfiPatch)[] = ['dueDate', 'clientVisible', 'costImpact', 'scheduleImpact', 'specSection', 'drawingRef', 'subject', 'proposal']

export async function updateRfi(id: Id, patch: RfiPatch): Promise<Rfi> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const rfi = db.rfis.find((r) => r.id === id)
    if (!rfi) throw new Error('RFI not found')
    const before = { ...rfi }
    Object.assign(rfi, patch, { updatedAt: new Date().toISOString() })
    RFI_TRACKED.filter((k) => before[k] !== rfi[k]).forEach((field) =>
      audit(db, { entity: 'rfi', entityId: id, projectId: rfi.projectId, actorId: me.id, action: 'updated', field, oldValue: before[field] == null ? null : String(before[field]), newValue: rfi[field] == null ? null : String(rfi[field]) }),
    )
    return { ...rfi }
  })
}

// ---------- Outside parties ----------

export interface OutsideContactInput {
  name: string
  company: string
  role?: string
  email?: string
}

/**
 * Adds an architect, engineer, GC or owner rep to the contact list from an RFI, so the RFI
 * can be sent to them. Anyone who can change the project can do it. A contact with the same
 * email is reused, not added twice.
 */
export async function addOutsideContact(projectId: Id, input: OutsideContactInput): Promise<Contact> {
  await latency()
  const me = requireCurrentUser()
  const name = input.name.trim().replace(/\s+/g, ' ')
  const company = input.company.trim().replace(/\s+/g, ' ')
  const role = input.role?.trim() ?? ''
  const email = input.email?.trim().toLowerCase() ?? ''
  if (!name) throw new Error('Enter their name.')
  if (!company) throw new Error('Enter their company.')
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a full email address, or leave it blank.')
  if (name.length > 120 || company.length > 120 || role.length > 120 || email.length > 254) throw new Error('That is too long.')
  return write((db) => {
    if (!canEditProjectIn(db, me, projectId)) throw new Error('Only the project team and leads can change this project.')
    const same = email ? db.contacts.find((c) => c.email.toLowerCase() === email) : undefined
    if (same) return { ...same }
    const contact: Contact = { id: newId('c'), name, company, role, email }
    db.contacts.push(contact)
    return { ...contact }
  })
}

// ---------- Log export ----------

/** Column names from Div's RFI Tracker workbook, so the export opens like the sheet PMs keep today. */
export const RFI_LOG_HEADERS = [
  'RFI #',
  'Title',
  'Question summary',
  'Submitted To',
  'Submitted By',
  'Date Submitted',
  'Response Needed By',
  'Response Status',
  'Response Date',
  'Responded By',
  'Response Summary',
  'Response Location',
  'RFI Status',
  'Follow-up Action',
  'Ball in Court',
  'Follow-up Due',
  'Days Outstanding',
  'Cost/Schedule Impact',
  'Closed Date',
  'Notes',
] as const
export type RfiLogHeader = (typeof RFI_LOG_HEADERS)[number]
export type LogCell = string | number | null

export interface LogExport<H extends string> {
  fileName: string
  sheetName: string
  title: string
  headers: readonly H[]
  dateColumns: H[]
  rows: Record<H, LogCell>[]
}

/** The RFI log as rows, in the column order PMs keep in their Excel log. */
export function buildRfiLog(db: DemoDatabase, projectId: Id, today = todayISO()): LogExport<RfiLogHeader> {
  const project = db.projects.find((p) => p.id === projectId)
  const rows = db.rfis
    .filter((r) => r.projectId === projectId)
    .sort((a, b) => a.seq - b.seq)
    .map((rfi) => {
      const row = toRow(db, rfi, today)
      const answer = db.workflowMessages
        .filter((m) => m.itemKind === 'rfi' && m.itemId === rfi.id && m.kind === 'answer')
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
      const tracker = trackerStatus(rfi, row.daysPastDue)
      const impacts = [rfi.costImpact !== 'None' && `Cost ${rfi.costImpact === 'Yes' ? 'impact' : 'TBD'}`, rfi.scheduleImpact !== 'None' && `Schedule ${rfi.scheduleImpact === 'Yes' ? 'impact' : 'TBD'}`].filter(Boolean)
      return {
        'RFI #': row.number,
        Title: rfi.subject,
        'Question summary': rfi.question,
        'Submitted To': row.assignedTo ? joinParts([row.assignedTo.name, row.assignedTo.company]) : '',
        'Submitted By': row.authorName ? `${row.authorName}, Diversified` : '',
        'Date Submitted': rfi.sentAt?.slice(0, 10) ?? null,
        'Response Needed By': rfi.dueDate,
        'Response Status': answer ? 'Responded' : rfi.sentAt ? 'Awaiting response' : 'Not sent',
        'Response Date': answer?.createdAt.slice(0, 10) ?? null,
        'Responded By': answer ? partyName(db, answer.author) : '',
        'Response Summary': answer?.body ?? '',
        'Response Location': answer?.attachments[0]?.name ?? (answer ? 'Project hub' : ''),
        'RFI Status': tracker,
        'Follow-up Action':
          tracker === 'Open follow-up required' ? `Follow up with ${row.assignedTo?.name ?? 'the reviewer'} for a response` : tracker === 'Open review response' ? 'Review the response and close' : '',
        'Ball in Court': row.ballInCourt?.name ?? '',
        'Follow-up Due': tracker === 'Open follow-up required' ? today : tracker === 'Open review response' && rfi.answeredAt ? shiftISO(rfi.answeredAt.slice(0, 10), 3) : null,
        'Days Outstanding': rfi.status === 'Open' || rfi.status === 'Answered' ? row.daysOpen : null,
        'Cost/Schedule Impact': impacts.length ? impacts.join(', ') : 'None',
        'Closed Date': rfi.closedAt?.slice(0, 10) ?? null,
        Notes: [rfi.status === 'Void' && 'Void', rfi.specSection && `Spec ${rfi.specSection}`, rfi.drawingRef, row.revisionLabel].filter(Boolean).join('. '),
      } satisfies Record<RfiLogHeader, LogCell>
    })
  return {
    fileName: `${project?.code ?? 'Project'} RFI log ${today}.xlsx`,
    sheetName: 'RFI log',
    title: `${project?.code ?? ''} ${project?.name ?? ''} RFI log`.trim(),
    headers: RFI_LOG_HEADERS,
    dateColumns: ['Date Submitted', 'Response Needed By', 'Response Date', 'Follow-up Due', 'Closed Date'],
    rows,
  }
}

/** The status words on Div's RFI Tracker */
export function trackerStatus(rfi: Pick<Rfi, 'status'>, daysPastDue: number) {
  if (rfi.status === 'Draft') return 'Draft'
  if (rfi.status === 'Answered') return 'Open review response'
  if (rfi.status === 'Open') return daysPastDue > 0 ? 'Open follow-up required' : 'Open'
  return 'Closed'
}

export async function exportRfiLog(projectId: Id) {
  await latency()
  return buildRfiLog(read(), projectId)
}
