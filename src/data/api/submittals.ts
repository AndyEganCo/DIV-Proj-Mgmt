import { daysPast, shiftISO, todayISO } from '@/lib/dates'
import { latency, newId, read, write } from '../store'
import type { DemoDatabase, Id, PartyRef, Submittal, SubmittalAction, SubmittalStatus, SubmittalType, WorkflowMessage } from '../types'
import { notify } from './notify'
import type { LogCell, LogExport } from './rfis'
import { requireCurrentUser } from './session'
import {
  activityViews,
  addMessage,
  audit,
  messageViews,
  partyInfo,
  partyName,
  recipientIds,
  SUBMITTAL_TURNAROUND_DAYS,
  userRef,
  type ActivityView,
  type MessageView,
  type PartyInfo,
} from './workflow'
import { projectRefOf } from '@/lib/projectRef'

/**
 * Submittals: Div sends product data, shop drawings or samples to the
 * architect or engineer, who returns them with an action. Approved and
 * Approved as noted close the submittal and release the gear for order.
 * Revise and resubmit or Rejected hand it back to Div for a new revision.
 */

export const submittalNumber = (seq: number) => `SUB-${String(seq).padStart(3, '0')}`
export const submittalLink = (s: Pick<Submittal, 'id' | 'projectId'>) => `/projects/${projectRefOf(s.projectId)}/submittals/${s.id}`
export const APPROVED_ACTIONS: SubmittalAction[] = ['Approved', 'Approved as noted']
export const isSubmittalOpen = (s: SubmittalStatus) => s !== 'Closed'

/** Last day the submittal can come back approved and still leave the lead time before gear is needed on site. */
export function orderByDate(s: Pick<Submittal, 'requiredOnSite' | 'leadTimeDays'>) {
  if (!s.requiredOnSite || s.leadTimeDays == null) return null
  return shiftISO(s.requiredOnSite, -s.leadTimeDays)
}

/** Days past the review due date, only while the reviewer has it. */
export function submittalDaysPastDue(s: Pick<Submittal, 'status' | 'dueDate'>, today = todayISO()) {
  if (s.status !== 'Submitted' || !s.dueDate) return 0
  return Math.max(0, daysPast(s.dueDate, today))
}

/** Not approved yet and the order by date is within a week or gone: the gear will be late to site. */
export function orderRisk(s: Pick<Submittal, 'status' | 'action' | 'requiredOnSite' | 'leadTimeDays'>, today = todayISO()): 'late' | 'soon' | null {
  if (s.status === 'Closed' && s.action && APPROVED_ACTIONS.includes(s.action)) return null
  const by = orderByDate(s)
  if (!by) return null
  const left = -daysPast(by, today)
  if (left < 0) return 'late'
  if (left <= 7) return 'soon'
  return null
}

// ---------- Reads ----------

export interface SubmittalRow {
  id: Id
  projectId: Id
  number: string
  seq: number
  revision: number
  title: string
  type: SubmittalType
  specSection: string
  status: SubmittalStatus
  action: SubmittalAction | null
  reviewer: PartyInfo | null
  ballInCourt: PartyInfo | null
  preparedByName: string
  dueDate: string | null
  submittedAt: string | null
  returnedAt: string | null
  requiredOnSite: string | null
  leadTimeDays: number | null
  orderBy: string | null
  orderRisk: 'late' | 'soon' | null
  daysPastDue: number
  attachmentCount: number
  documentLabel: string | null
}

function toRow(db: DemoDatabase, s: Submittal, today: string): SubmittalRow {
  const msgs = db.workflowMessages.filter((m) => m.itemKind === 'submittal' && m.itemId === s.id)
  const rev = s.revisionId ? db.revisions.find((r) => r.id === s.revisionId) : null
  const doc = s.documentId ? db.documents.find((d) => d.id === s.documentId) : null
  return {
    id: s.id,
    projectId: s.projectId,
    number: submittalNumber(s.seq),
    seq: s.seq,
    revision: s.revision,
    title: s.title,
    type: s.type,
    specSection: s.specSection,
    status: s.status,
    action: s.action,
    reviewer: partyInfo(db, s.reviewer),
    ballInCourt: partyInfo(db, s.ballInCourt),
    preparedByName: db.users.find((u) => u.id === s.preparedById)?.name ?? '',
    dueDate: s.dueDate,
    submittedAt: s.submittedAt,
    returnedAt: s.returnedAt,
    requiredOnSite: s.requiredOnSite,
    leadTimeDays: s.leadTimeDays,
    orderBy: orderByDate(s),
    orderRisk: orderRisk(s, today),
    daysPastDue: submittalDaysPastDue(s, today),
    attachmentCount: msgs.reduce((n, m) => n + m.attachments.length, 0),
    documentLabel: doc ? `${doc.number}${rev ? ` ${rev.label}` : ''}` : null,
  }
}

export function listSubmittalRows(db: DemoDatabase, projectId: Id, today = todayISO()): SubmittalRow[] {
  return db.submittals
    .filter((s) => s.projectId === projectId)
    .sort((a, b) => b.seq - a.seq)
    .map((s) => toRow(db, s, today))
}

export async function listSubmittals(projectId: Id): Promise<SubmittalRow[]> {
  await latency()
  return listSubmittalRows(read(), projectId)
}

export interface SubmittalStats {
  open: number
  inReview: number
  needsResubmittal: number
  orderRisk: number
}

export function submittalStats(rows: SubmittalRow[]): SubmittalStats {
  return {
    open: rows.filter((r) => isSubmittalOpen(r.status)).length,
    inReview: rows.filter((r) => r.status === 'Submitted').length,
    needsResubmittal: rows.filter((r) => r.status === 'Returned').length,
    orderRisk: rows.filter((r) => r.orderRisk).length,
  }
}

export interface SubmittalDetail {
  submittal: Submittal
  row: SubmittalRow
  project: { id: Id; code: string; name: string }
  preparedBy: PartyInfo | null
  distribution: PartyInfo[]
  messages: MessageView[]
  activity: ActivityView[]
  document: { id: Id; number: string; title: string; link: string; revisions: { id: Id; label: string; status: string; link: string }[] } | null
}

export async function getSubmittal(id: Id): Promise<SubmittalDetail | null> {
  await latency()
  const db = read()
  const s = db.submittals.find((x) => x.id === id)
  const project = s && db.projects.find((p) => p.id === s.projectId)
  if (!s || !project) return null
  const doc = s.documentId ? db.documents.find((d) => d.id === s.documentId) : null
  const docLink = doc ? `/projects/${projectRefOf(doc.projectId)}/documents/${doc.id}` : ''
  return {
    submittal: { ...s },
    row: toRow(db, s, todayISO()),
    project: { id: project.id, code: project.code, name: project.name },
    preparedBy: partyInfo(db, userRef(s.preparedById)),
    distribution: s.distribution.map((p) => partyInfo(db, p)).filter((p): p is PartyInfo => !!p),
    messages: messageViews(db, 'submittal', s.id),
    activity: activityViews(db, 'submittal', s.id),
    document: doc
      ? {
          id: doc.id,
          number: doc.number,
          title: doc.title,
          link: docLink,
          revisions: db.revisions
            .filter((r) => r.documentId === doc.id)
            .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt))
            .map((r) => ({ id: r.id, label: r.label, status: r.status, link: `${docLink}?rev=${r.id}` })),
        }
      : null,
  }
}

// ---------- Writes ----------

export interface NewSubmittal {
  projectId: Id
  title: string
  type: SubmittalType
  specSection?: string
  reviewer: PartyRef
  distribution?: PartyRef[]
  /** Link an existing Submittal document. Leave empty to create one for the package. */
  documentId?: Id | null
  requiredOnSite?: string | null
  leadTimeDays?: number | null
  dueDate?: string | null
  note?: string
  attachments?: WorkflowMessage['attachments']
  submit: boolean
}

/** Mock SharePoint upload: a new revision on the submittal's document for each submission. */
function addDocumentRevision(db: DemoDatabase, s: Submittal, actorId: Id, summary: string, fileName?: string) {
  if (!s.documentId) return
  const doc = db.documents.find((d) => d.id === s.documentId)
  if (!doc) return
  const label = `Rev ${s.revision}`
  const existing = db.revisions.find((r) => r.documentId === doc.id && r.label === label)
  if (existing) {
    s.revisionId = existing.id
    return
  }
  db.revisions.filter((r) => r.documentId === doc.id && r.status === 'current').forEach((r) => (r.status = 'superseded'))
  const count = db.revisions.filter((r) => r.documentId === doc.id).length
  const rev = {
    id: newId('rev'),
    documentId: doc.id,
    label,
    purpose: 'For Review' as const,
    status: 'current' as const,
    issuedById: actorId,
    issuedAt: new Date().toISOString(),
    changeSummary: summary,
    sharePointVersionId: `${count + 1}.0`,
    fileName,
  }
  db.revisions.push(rev)
  doc.currentRevisionId = rev.id
  s.revisionId = rev.id
}

export async function createSubmittal(input: NewSubmittal): Promise<Submittal> {
  await latency()
  const me = requireCurrentUser()
  if (!input.title.trim()) throw new Error('Add a title.')
  return write((db) => {
    const project = db.projects.find((p) => p.id === input.projectId)
    if (!project) throw new Error('Project not found')
    const seq = Math.max(0, ...db.submittals.filter((s) => s.projectId === input.projectId).map((s) => s.seq)) + 1
    const nowIso = new Date().toISOString()
    let documentId = input.documentId ?? null
    if (!documentId) {
      // Every package gets a Submittal document, so its files live in the project's SharePoint folder like the rest
      documentId = newId('d')
      db.documents.push({
        id: documentId,
        projectId: project.id,
        type: 'Submittal',
        number: `${project.code}-SUB-${String(seq).padStart(2, '0')}`,
        title: input.title.trim(),
        sharePointItemId: `sp-${documentId}`,
        currentRevisionId: null,
      })
    }
    const s: Submittal = {
      id: newId('sub'),
      projectId: project.id,
      seq,
      revision: 0,
      title: input.title.trim(),
      type: input.type,
      specSection: input.specSection?.trim() ?? '',
      documentId,
      revisionId: db.documents.find((d) => d.id === documentId)?.currentRevisionId ?? null,
      status: 'Draft',
      action: null,
      ballInCourt: userRef(me),
      reviewer: input.reviewer,
      preparedById: me.id,
      distribution: input.distribution ?? [],
      dueDate: input.dueDate ?? null,
      requiredOnSite: input.requiredOnSite ?? null,
      leadTimeDays: input.leadTimeDays ?? null,
      submittedAt: null,
      returnedAt: null,
      closedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    }
    db.submittals.push(s)
    audit(db, { entity: 'submittal', entityId: s.id, projectId: s.projectId, actorId: me.id, action: 'created' })
    if (input.submit) submitInDb(db, s, me.id, input.note ?? '', input.attachments ?? [])
    else if (input.note?.trim() || input.attachments?.length)
      addMessage(db, { itemKind: 'submittal', itemId: s.id, author: userRef(me), loggedById: null, kind: 'note', body: input.note?.trim() || 'Attached for the package.', attachments: input.attachments ?? [], revision: 0 })
    return { ...s }
  })
}

function submitInDb(db: DemoDatabase, s: Submittal, actorId: Id, note: string, attachments: WorkflowMessage['attachments']) {
  const nowIso = new Date().toISOString()
  const project = db.projects.find((p) => p.id === s.projectId)!
  const before = s.status
  s.status = 'Submitted'
  s.action = null
  s.submittedAt = nowIso
  s.returnedAt = null
  s.ballInCourt = s.reviewer
  s.dueDate = before === 'Draft' && s.dueDate ? s.dueDate : shiftISO(nowIso.slice(0, 10), SUBMITTAL_TURNAROUND_DAYS)
  s.updatedAt = nowIso
  addDocumentRevision(db, s, actorId, s.revision === 0 ? 'Submitted for review' : `Resubmittal ${s.revision}`, attachments[0]?.name)
  const label = `${submittalNumber(s.seq)} Rev ${s.revision}`
  addMessage(db, {
    itemKind: 'submittal',
    itemId: s.id,
    author: userRef(actorId),
    loggedById: null,
    kind: 'submitted',
    body: note.trim() || (s.revision === 0 ? 'Submitted for review and approval.' : `Resubmitted as Rev ${s.revision}.`),
    attachments,
    revision: s.revision,
  })
  audit(db, { entity: 'submittal', entityId: s.id, projectId: s.projectId, actorId, action: s.revision === 0 ? 'submitted' : 'resubmitted', field: 'status', oldValue: before, newValue: 'Submitted' })
  notify(db, {
    event: 'submittal.submitted',
    recipientIds: [...recipientIds(s.reviewer, ...s.distribution), project.pmId],
    actorId,
    title: `${project.code} ${label} for review: ${s.title}`,
    body: `Diversified submitted ${s.type.toLowerCase()} on ${project.name}. Review due ${s.dueDate}.`,
    link: submittalLink(s),
    projectId: s.projectId,
  })
}

export async function submitSubmittal(id: Id, input: { note?: string; attachments?: WorkflowMessage['attachments'] } = {}): Promise<Submittal> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const s = db.submittals.find((x) => x.id === id)
    if (!s) throw new Error('Submittal not found')
    if (s.status === 'Draft') {
      submitInDb(db, s, me.id, input.note ?? '', input.attachments ?? [])
    } else if (s.status === 'Returned') {
      s.revision += 1
      submitInDb(db, s, me.id, input.note ?? '', input.attachments ?? [])
    } else {
      throw new Error('Only a draft or a returned submittal can be submitted.')
    }
    return { ...s }
  })
}

export interface SubmittalReturnInput {
  action: SubmittalAction
  body: string
  /** The reviewer, when a Div person logs a review that came back by email */
  author?: PartyRef
  attachments?: WorkflowMessage['attachments']
}

export async function returnSubmittal(id: Id, input: SubmittalReturnInput): Promise<Submittal> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const s = db.submittals.find((x) => x.id === id)
    if (!s) throw new Error('Submittal not found')
    if (s.status !== 'Submitted') throw new Error('Only a submittal in review can be returned.')
    const project = db.projects.find((p) => p.id === s.projectId)!
    const nowIso = new Date().toISOString()
    const author = input.author ?? s.reviewer
    const approved = APPROVED_ACTIONS.includes(input.action)
    addMessage(db, {
      itemKind: 'submittal',
      itemId: s.id,
      author,
      loggedById: author.kind === 'user' && author.id === me.id ? null : me.id,
      kind: 'review',
      action: input.action,
      body: input.body.trim() || input.action,
      attachments: input.attachments ?? [],
      revision: s.revision,
    })
    s.action = input.action
    s.returnedAt = nowIso
    s.updatedAt = nowIso
    s.status = approved ? 'Closed' : 'Returned'
    s.closedAt = approved ? nowIso : null
    s.ballInCourt = approved ? null : userRef(s.preparedById)
    audit(db, { entity: 'submittal', entityId: s.id, projectId: s.projectId, actorId: me.id, action: 'returned', field: 'action', oldValue: null, newValue: input.action })
    audit(db, { entity: 'submittal', entityId: s.id, projectId: s.projectId, actorId: me.id, action: 'updated', field: 'status', oldValue: 'Submitted', newValue: s.status })
    notify(db, {
      event: 'submittal.returned',
      recipientIds: [s.preparedById, project.pmId, ...recipientIds(...s.distribution)],
      actorId: me.id,
      title: `${project.code} ${submittalNumber(s.seq)} Rev ${s.revision}: ${input.action}`,
      body: approved ? `${partyName(db, author)} returned "${s.title}". Released for order.` : `${partyName(db, author)} returned "${s.title}". Revise and resubmit.`,
      link: submittalLink(s),
      projectId: s.projectId,
    })
    return { ...s }
  })
}

export async function addSubmittalNote(id: Id, body: string, attachments: WorkflowMessage['attachments'] = []): Promise<void> {
  await latency()
  const me = requireCurrentUser()
  if (!body.trim()) throw new Error('Write a note.')
  write((db) => {
    const s = db.submittals.find((x) => x.id === id)
    if (!s) throw new Error('Submittal not found')
    addMessage(db, { itemKind: 'submittal', itemId: s.id, author: userRef(me), loggedById: null, kind: 'note', body: body.trim(), attachments, revision: s.revision })
    s.updatedAt = new Date().toISOString()
  })
}

export type SubmittalPatch = Partial<Pick<Submittal, 'dueDate' | 'requiredOnSite' | 'leadTimeDays' | 'specSection' | 'title'>>
const SUB_TRACKED: (keyof SubmittalPatch)[] = ['dueDate', 'requiredOnSite', 'leadTimeDays', 'specSection', 'title']

export async function updateSubmittal(id: Id, patch: SubmittalPatch): Promise<Submittal> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const s = db.submittals.find((x) => x.id === id)
    if (!s) throw new Error('Submittal not found')
    const before = { ...s }
    Object.assign(s, patch, { updatedAt: new Date().toISOString() })
    SUB_TRACKED.filter((k) => before[k] !== s[k]).forEach((field) =>
      audit(db, { entity: 'submittal', entityId: id, projectId: s.projectId, actorId: me.id, action: 'updated', field, oldValue: before[field] == null ? null : String(before[field]), newValue: s[field] == null ? null : String(s[field]) }),
    )
    return { ...s }
  })
}

// ---------- Log export ----------

export const SUBMITTAL_LOG_HEADERS = [
  'Submittal',
  'Rev',
  'Title',
  'Type',
  'Spec section',
  'Status',
  'Action',
  'Ball in court',
  'Reviewer',
  'Company',
  'Submitted',
  'Due',
  'Returned',
  'Days past due',
  'Required on site',
  'Lead time (days)',
  'Order by',
] as const
export type SubmittalLogHeader = (typeof SUBMITTAL_LOG_HEADERS)[number]

export function buildSubmittalLog(db: DemoDatabase, projectId: Id, today = todayISO()): LogExport<SubmittalLogHeader> {
  const project = db.projects.find((p) => p.id === projectId)
  const rows = db.submittals
    .filter((s) => s.projectId === projectId)
    .sort((a, b) => a.seq - b.seq)
    .map((s) => {
      const row = toRow(db, s, today)
      return {
        Submittal: row.number,
        Rev: s.revision,
        Title: s.title,
        Type: s.type,
        'Spec section': s.specSection,
        Status: s.status,
        Action: s.action ?? '',
        'Ball in court': row.ballInCourt?.name ?? '',
        Reviewer: row.reviewer?.name ?? '',
        Company: row.reviewer?.company ?? '',
        Submitted: s.submittedAt?.slice(0, 10) ?? null,
        Due: s.dueDate,
        Returned: s.returnedAt?.slice(0, 10) ?? null,
        'Days past due': row.daysPastDue || null,
        'Required on site': s.requiredOnSite,
        'Lead time (days)': s.leadTimeDays,
        'Order by': row.orderBy,
      } satisfies Record<SubmittalLogHeader, LogCell>
    })
  return {
    fileName: `${project?.code ?? 'Project'} submittal log ${today}.xlsx`,
    sheetName: 'Submittal log',
    title: `${project?.code ?? ''} ${project?.name ?? ''} submittal log`.trim(),
    headers: SUBMITTAL_LOG_HEADERS,
    dateColumns: ['Submitted', 'Due', 'Returned', 'Required on site', 'Order by'],
    rows,
  }
}

export async function exportSubmittalLog(projectId: Id) {
  await latency()
  return buildSubmittalLog(read(), projectId)
}
