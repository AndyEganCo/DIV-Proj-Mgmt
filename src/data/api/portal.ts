import { daysPast, todayISO } from '@/lib/dates'
import { latency, newId, read, write } from '../store'
import type {
  ClientApproval,
  ClientApprovalStatus,
  DemoDatabase,
  DocumentType,
  Id,
  Issue,
  IssueStatus,
  PortalAudience,
  ProjectStage,
  RevisionPurpose,
  User,
} from '../types'
import { isClosed, issueNumber } from './issues'
import { notify } from './notify'
import { getCurrentUser, requireCurrentUser } from './session'
import { projectRefOf } from '@/lib/projectRef'

/**
 * Client portal. Everything a client account can see goes through this module,
 * and every function checks access here, the way row level security will in
 * Supabase. A client sees only projects they are on (as a client member of their
 * own organization's project), only items marked client visible, only comments
 * shared with them, and only documents marked for them. Costs, internal notes,
 * next steps and other projects never leave this module.
 */

// ---------- Who is a client ----------

/** A client account belongs to a client organization, not Diversified. */
export function isClientUser(user: Pick<User, 'orgId'> | null = getCurrentUser(), db: DemoDatabase = read()): boolean {
  if (!user) return false
  return db.organizations.find((o) => o.id === user.orgId)?.kind === 'client'
}

/** Anyone outside Diversified with a portal login: client people and invited contractors. */
export function isExternalUser(user: Pick<User, 'orgId'> | null = getCurrentUser(), db: DemoDatabase = read()): boolean {
  if (!user) return false
  const kind = db.organizations.find((o) => o.id === user.orgId)?.kind
  return kind === 'client' || kind === 'subcontractor'
}

/** Which portal a person gets: the owner's view or the contractor's narrower one. */
export function portalAudience(user: Pick<User, 'orgId'> | null = getCurrentUser(), db: DemoDatabase = read()): PortalAudience | null {
  if (!user) return null
  const kind = db.organizations.find((o) => o.id === user.orgId)?.kind
  return kind === 'client' ? 'client' : kind === 'subcontractor' ? 'contractor' : null
}

/** Signed in, outside Diversified. Client only sections use requireClient instead. */
export function requireExternal(db: DemoDatabase): User {
  const me = requireCurrentUser()
  if (!isExternalUser(me, db)) throw new Error('The portal is for client accounts and invited contractors')
  return me
}

export function requireClient(db: DemoDatabase): User {
  const me = requireCurrentUser()
  if (!isClientUser(me, db)) throw new Error('The portal is for client accounts')
  return me
}

export function requireInternal(db: DemoDatabase): User {
  const me = requireCurrentUser()
  if (isExternalUser(me, db)) throw new Error('Client accounts cannot do this')
  return me
}

/** Projects a client may open: a client member of the project, and the project belongs to their organization. */
export function clientProjectIds(db: DemoDatabase, user: Pick<User, 'id' | 'orgId'>): Set<Id> {
  return new Set(
    db.projectMembers
      .filter((m) => m.userId === user.id && m.role === 'client')
      .map((m) => m.projectId)
      .filter((pid) => db.projects.find((p) => p.id === pid)?.clientOrgId === user.orgId),
  )
}

/** Projects an invited contractor may open: they are on it as a contractor. */
export function contractorProjectIds(db: DemoDatabase, user: Pick<User, 'id'>): Set<Id> {
  return new Set(db.projectMembers.filter((m) => m.userId === user.id && m.role === 'contractor').map((m) => m.projectId))
}

/** Projects anyone outside Diversified may open in the portal. */
export function externalProjectIds(db: DemoDatabase, user: Pick<User, 'id' | 'orgId'>): Set<Id> {
  const audience = portalAudience(user, db)
  return audience === 'client' ? clientProjectIds(db, user) : audience === 'contractor' ? contractorProjectIds(db, user) : new Set()
}

/** The one place someone outside Div is let into a project. Unknown and forbidden look the same, so nothing leaks. */
export function projectFor(db: DemoDatabase, user: User, projectId: Id) {
  const project = externalProjectIds(db, user).has(projectId) ? db.projects.find((p) => p.id === projectId) : undefined
  if (!project) throw new Error('Project not found')
  return project
}

/** A contractor sees the items assigned to them. */
const assignedTo = (issue: Issue, user: Pick<User, 'id'>) => issue.assigneeId === user.id

/** The one place someone outside Div is let into an item: shared with a client, or assigned to a contractor. */
function itemFor(db: DemoDatabase, user: User, issueId: Id) {
  const issue = db.issues.find((i) => i.id === issueId)
  const audience = portalAudience(user, db)
  const allowed = issue && externalProjectIds(db, user).has(issue.projectId) && (audience === 'client' ? issue.clientVisible : audience === 'contractor' && assignedTo(issue, user))
  if (!issue || !allowed) throw new Error('Item not found')
  return issue
}

// ---------- Approvals ----------

/** The newest approval request on an issue, if any. */
export function currentApproval(db: DemoDatabase, issueId: Id): ClientApproval | null {
  return (
    db.clientApprovals
      .filter((a) => a.issueId === issueId)
      .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt) || b.id.localeCompare(a.id))[0] ?? null
  )
}

const nameOf = (db: DemoDatabase, id: Id | null) => (id ? (db.users.find((u) => u.id === id)?.name ?? 'Unknown') : '')

function issueRef(db: DemoDatabase, issue: Issue) {
  return `${db.projects.find((p) => p.id === issue.projectId)?.code ?? ''} ${issueNumber(issue.seq)}`
}

const internalLink = (issue: Issue) => `/projects/${projectRefOf(issue.projectId)}/issues/${issue.id}`
export const portalItemLink = (issue: Pick<Issue, 'id' | 'projectId'>) => `/portal/projects/${projectRefOf(issue.projectId)}/items/${issue.id}`

const clientMembers = (db: DemoDatabase, projectId: Id) =>
  db.projectMembers.filter((m) => m.projectId === projectId && m.role === 'client').map((m) => m.userId)

export interface ApprovalView {
  status: ClientApprovalStatus
  requestNote: string
  requestedAt: string
  requestedByName: string
  decidedAt: string | null
  decidedByName: string
  decisionNote: string
}

function approvalView(db: DemoDatabase, a: ClientApproval | null): ApprovalView | null {
  if (!a) return null
  return {
    status: a.status,
    requestNote: a.requestNote,
    requestedAt: a.requestedAt,
    requestedByName: nameOf(db, a.requestedById),
    decidedAt: a.decidedAt,
    decidedByName: nameOf(db, a.decidedById),
    decisionNote: a.decisionNote,
  }
}

// ---------- Portal reads ----------

export interface PortalProject {
  id: Id
  name: string
  code: string
  clientName: string
  siteAddress: string
  stage: ProjectStage
  installDate: string
  substantialCompletion: string
  /** Positive when the date is ahead */
  daysToCompletion: number
  pm: { name: string; email: string; title: string; phone: string | null } | null
  /** client: the owner's full view. contractor: schedule, assigned items, drawings and messages. */
  audience: PortalAudience
  counts: { needsSignOff: number; open: number; closed: number; documents: number }
}

const visibleIssues = (db: DemoDatabase, projectId: Id, user?: User) => {
  const contractor = user && portalAudience(user, db) === 'contractor'
  return db.issues.filter((i) => i.projectId === projectId && (contractor ? assignedTo(i, user) : i.clientVisible))
}

function toPortalProject(db: DemoDatabase, projectId: Id, user: User): PortalProject {
  const p = db.projects.find((x) => x.id === projectId)!
  const pm = db.users.find((u) => u.id === p.pmId)
  const audience = portalAudience(user, db) ?? 'client'
  const items = visibleIssues(db, p.id, user)
  return {
    id: p.id,
    name: p.name,
    code: p.code,
    clientName: db.organizations.find((o) => o.id === p.clientOrgId)?.name ?? '',
    siteAddress: p.siteAddress,
    stage: p.stage,
    installDate: p.installDate,
    substantialCompletion: p.substantialCompletion,
    daysToCompletion: -daysPast(p.substantialCompletion, todayISO()),
    pm: pm ? { name: pm.name, email: pm.email, title: pm.title, phone: pm.phone ?? null } : null,
    audience,
    counts: {
      needsSignOff: items.filter((i) => currentApproval(db, i.id)?.status === 'requested').length,
      open: items.filter((i) => !isClosed(i.status)).length,
      closed: items.filter((i) => isClosed(i.status)).length,
      documents: db.documents.filter((d) => d.projectId === p.id && d.clientVisible && (audience === 'client' || d.type === 'Drawing Set')).length,
    },
  }
}

/** The signed in client's projects. */
export async function listPortalProjects(): Promise<PortalProject[]> {
  await latency()
  const db = read()
  const me = requireExternal(db)
  return [...externalProjectIds(db, me)].map((id) => toPortalProject(db, id, me)).sort((a, b) => a.name.localeCompare(b.name))
}

export async function getPortalProject(projectId: Id): Promise<PortalProject> {
  await latency()
  const db = read()
  const me = requireExternal(db)
  return toPortalProject(db, projectFor(db, me, projectId).id, me)
}

/** What a client sees of an issue. No assignee, next step, costs or internal tags. */
export interface PortalItem {
  id: Id
  projectId: Id
  number: string
  title: string
  description: string
  status: IssueStatus
  isPunch: boolean
  location: string
  dueDate: string | null
  closedDate: string | null
  updatedAt: string
  approval: ApprovalView | null
  sharedUpdates: number
}

function toPortalItem(db: DemoDatabase, issue: Issue): PortalItem {
  const loc = db.locations.find((l) => l.id === issue.locationId)
  return {
    id: issue.id,
    projectId: issue.projectId,
    number: issueNumber(issue.seq),
    title: issue.title,
    description: issue.description,
    status: issue.status,
    isPunch: issue.tags.includes('punch'),
    location: loc ? `${loc.building}, ${loc.room}` : '',
    dueDate: issue.dueDate,
    closedDate: issue.closedDate,
    updatedAt: issue.updatedAt,
    approval: approvalView(db, currentApproval(db, issue.id)),
    sharedUpdates: db.comments.filter((c) => c.issueId === issue.id && c.clientVisible).length,
  }
}

/** Client visible items on a project: sign off requests first, then open, then closed. */
export async function listPortalItems(projectId: Id): Promise<PortalItem[]> {
  await latency()
  const db = read()
  const me = requireExternal(db)
  projectFor(db, me, projectId)
  const rank = (i: PortalItem) => (i.approval?.status === 'requested' ? 0 : isClosed(i.status) ? 2 : 1)
  return visibleIssues(db, projectId, me)
    .filter((i) => i.status !== 'Cancelled')
    .map((i) => toPortalItem(db, i))
    .sort((a, b) => rank(a) - rank(b) || b.updatedAt.localeCompare(a.updatedAt))
}

export interface PortalComment {
  id: Id
  authorName: string
  authorColor: string
  /** 'client' for the owner's people, 'diversified' for ours */
  side: 'client' | 'diversified'
  body: string
  createdAt: string
}

export interface PortalItemDetail extends PortalItem {
  photos: { id: Id; name: string; url: string }[]
  comments: PortalComment[]
}

export async function getPortalItem(issueId: Id): Promise<PortalItemDetail> {
  await latency()
  const db = read()
  const me = requireExternal(db)
  const issue = itemFor(db, me, issueId)
  const nowIso = new Date().toISOString()
  return {
    ...toPortalItem(db, issue),
    photos: db.attachments.filter((a) => a.issueId === issue.id && a.kind === 'photo').map((a) => ({ id: a.id, name: a.name, url: a.url })),
    comments: db.comments
      .filter((c) => c.issueId === issue.id && c.clientVisible && c.createdAt <= nowIso)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((c) => {
        const author = db.users.find((u) => u.id === c.authorId)
        return {
          id: c.id,
          authorName: author?.name ?? 'Unknown',
          authorColor: author?.avatarColor ?? '#0762C8',
          side: author && isExternalUser(author, db) ? 'client' : 'diversified',
          body: c.body,
          createdAt: c.createdAt,
        }
      }),
  }
}

export interface PortalDocument {
  id: Id
  type: DocumentType
  number: string
  title: string
  revisionLabel: string
  purpose: RevisionPurpose | null
  issuedAt: string | null
}

/** Documents marked for the client, current revision only. No change order values. */
export async function listPortalDocuments(projectId: Id): Promise<PortalDocument[]> {
  await latency()
  const db = read()
  const me = requireExternal(db)
  projectFor(db, me, projectId)
  const contractor = portalAudience(me, db) === 'contractor'
  return db.documents
    .filter((d) => d.projectId === projectId && d.clientVisible && (!contractor || d.type === 'Drawing Set'))
    .map((d) => {
      const rev = db.revisions.find((r) => r.id === d.currentRevisionId)
      return {
        id: d.id,
        type: d.type,
        number: d.number,
        title: d.title,
        revisionLabel: rev?.label ?? '',
        purpose: rev?.purpose ?? null,
        issuedAt: rev?.issuedAt ?? null,
      }
    })
    .sort((a, b) => a.number.localeCompare(b.number))
}

// ---------- Portal writes ----------

/** The client adds a message on an item. It is shared, and the PM and assignee hear about it. */
export async function addPortalComment(issueId: Id, body: string): Promise<void> {
  await latency()
  const text = body.trim()
  if (!text) throw new Error('Write a message first')
  write((db) => {
    const me = requireExternal(db)
    const issue = itemFor(db, me, issueId)
    const createdAt = new Date().toISOString()
    db.comments.push({ id: newId('cm'), issueId, authorId: me.id, body: text, mentionIds: [], createdAt, clientVisible: true })
    issue.updatedAt = createdAt
    notify(db, {
      event: 'client.commented',
      recipientIds: [issue.ownerPmId, issue.assigneeId ?? ''],
      actorId: me.id,
      title: `${me.name} replied on ${issueRef(db, issue)}`,
      body: text,
      link: internalLink(issue),
      projectId: issue.projectId,
    })
  })
}

export type ClientDecision = Extract<ClientApprovalStatus, 'approved' | 'rejected'>

/** The client signs off on an item, or sends it back with a reason. The PM and whoever asked are told. */
export async function decideClientApproval(issueId: Id, decision: ClientDecision, note = ''): Promise<void> {
  await latency()
  const text = note.trim()
  if (decision === 'rejected' && !text) throw new Error('Tell the team what still needs work')
  write((db) => {
    const me = requireClient(db)
    const issue = itemFor(db, me, issueId)
    const approval = currentApproval(db, issueId)
    if (approval?.status !== 'requested') throw new Error('Nothing is waiting for your sign off on this item')
    const at = new Date().toISOString()
    Object.assign(approval, { status: decision, decidedById: me.id, decidedAt: at, decisionNote: text })
    db.activity.push({
      id: newId('a'),
      entity: 'issue',
      entityId: issue.id,
      projectId: issue.projectId,
      actorId: me.id,
      action: 'updated',
      field: 'clientApproval',
      oldValue: 'requested',
      newValue: decision,
      at,
    })
    const verdict = decision === 'approved' ? 'Signed off' : 'Sent back'
    db.comments.push({
      id: newId('cm'),
      issueId,
      authorId: me.id,
      body: text ? `${verdict}: ${text}` : `${verdict}.`,
      mentionIds: [],
      createdAt: at,
      clientVisible: true,
    })
    issue.updatedAt = at
    notify(db, {
      event: decision === 'approved' ? 'client.approved' : 'client.rejected',
      recipientIds: [issue.ownerPmId, approval.requestedById],
      actorId: me.id,
      title: `${me.name} ${decision === 'approved' ? 'signed off on' : 'sent back'} ${issueRef(db, issue)}`,
      body: text ? `${issue.title}. "${text}"` : issue.title,
      link: internalLink(issue),
      projectId: issue.projectId,
    })
  })
}

// ---------- Internal side: asking for sign off ----------

/** Owner PM, the project's PM, or an admin may ask the client to sign off. */
export function canRequestClientApproval(
  db: DemoDatabase,
  user: Pick<User, 'id' | 'appRole'>,
  issue: Pick<Issue, 'projectId' | 'ownerPmId'>,
): boolean {
  if (user.appRole === 'admin' || user.id === issue.ownerPmId) return true
  return db.projects.find((p) => p.id === issue.projectId)?.pmId === user.id
}

/**
 * Share an item with the client and ask them to sign off. Marks it client
 * visible (audited) and tells the client contacts on the project.
 */
export async function requestClientApproval(issueId: Id, note: string): Promise<void> {
  await latency()
  const text = note.trim()
  if (!text) throw new Error('Say what you are asking the client to sign off on')
  write((db) => {
    const me = requireInternal(db)
    const issue = db.issues.find((i) => i.id === issueId)
    if (!issue) throw new Error('Issue not found')
    if (!canRequestClientApproval(db, me, issue)) throw new Error('Only the PM or an admin can ask the client to sign off')
    if (issue.status === 'Cancelled') throw new Error('This issue is cancelled')
    if (currentApproval(db, issueId)?.status === 'requested') throw new Error('Already waiting on the client')
    const clients = clientMembers(db, issue.projectId)
    if (!clients.length) throw new Error('No client contact has portal access on this project yet')
    const at = new Date().toISOString()
    if (!issue.clientVisible) {
      issue.clientVisible = true
      db.activity.push({
        id: newId('a'),
        entity: 'issue',
        entityId: issue.id,
        projectId: issue.projectId,
        actorId: me.id,
        action: 'updated',
        field: 'clientVisible',
        oldValue: 'false',
        newValue: 'true',
        at,
      })
    }
    db.clientApprovals.push({
      id: newId('ca'),
      issueId,
      projectId: issue.projectId,
      status: 'requested',
      requestedById: me.id,
      requestedAt: at,
      requestNote: text,
      decidedById: null,
      decidedAt: null,
      decisionNote: '',
    })
    db.activity.push({
      id: newId('a'),
      entity: 'issue',
      entityId: issue.id,
      projectId: issue.projectId,
      actorId: me.id,
      action: 'updated',
      field: 'clientApproval',
      oldValue: null,
      newValue: 'requested',
      at,
    })
    issue.updatedAt = at
    issue.updatedById = me.id
    notify(db, {
      event: 'client.approvalRequested',
      recipientIds: clients,
      actorId: me.id,
      title: `Please review ${issueNumber(issue.seq)}: ${issue.title}`,
      body: `${me.name}: ${text}`,
      link: portalItemLink(issue),
      projectId: issue.projectId,
    })
  })
}

export interface ClientSignOff {
  /** The client contacts with portal access on this project */
  clientNames: string[]
  canRequest: boolean
  approval: ApprovalView | null
}

/** For the internal issue page: where client sign off stands. */
export async function getClientSignOff(issueId: Id): Promise<ClientSignOff> {
  await latency()
  const db = read()
  const me = requireInternal(db)
  const issue = db.issues.find((i) => i.id === issueId)
  if (!issue) throw new Error('Issue not found')
  return {
    clientNames: clientMembers(db, issue.projectId).map((id) => nameOf(db, id)),
    canRequest: canRequestClientApproval(db, me, issue),
    approval: approvalView(db, currentApproval(db, issueId)),
  }
}
