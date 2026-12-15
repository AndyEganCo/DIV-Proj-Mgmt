import { bringOntoTeam } from './issueTeam'
import { formatDate } from '@/lib/dates'
import { latency, newId, read, write } from '../store'
import type { ActivityEntry, DemoDatabase, Id, Issue, IssuePerson, IssuePersonRole, IssueStatus, User } from '../types'
import { isClosed, issueNumber, updateIssue } from './issues'
import { notify } from './notify'
import { requireCurrentUser } from './session'
import { projectRefOf } from '@/lib/projectRef'

/**
 * Issue detail rules: who may close, cancel and reopen, the close note,
 * people on an issue, watching, and a readable history.
 */

// ---------- Permissions ----------

/**
 * Close rules from the plan. Anyone working the issue (owner PM, assignee,
 * responsible person) can mark it Complete. Only the owner PM or an admin can
 * cancel it.
 */
export function canCloseIssue(
  user: Pick<User, 'id' | 'appRole'>,
  issue: Pick<Issue, 'id' | 'ownerPmId' | 'assigneeId'>,
  status: Extract<IssueStatus, 'Complete' | 'Cancelled'> = 'Complete',
  people: Pick<IssuePerson, 'issueId' | 'personId' | 'role'>[] = [],
): boolean {
  if (user.appRole === 'admin' || user.id === issue.ownerPmId) return true
  if (status === 'Cancelled') return false
  return user.id === issue.assigneeId || people.some((p) => p.issueId === issue.id && p.personId === user.id && p.role === 'responsible')
}

/** Only the owner PM or an admin can reopen a closed issue. */
export function canReopenIssue(user: Pick<User, 'id' | 'appRole'>, issue: Pick<Issue, 'ownerPmId'>): boolean {
  return user.appRole === 'admin' || user.id === issue.ownerPmId
}

// ---------- Close and reopen ----------

function addSystemComment(db: DemoDatabase, issue: Issue, authorId: Id, body: string) {
  const createdAt = new Date().toISOString()
  db.comments.push({ id: newId('cm'), issueId: issue.id, authorId, body, mentionIds: [], createdAt })
}

/** Close an issue as Complete or Cancelled. The note is required and saved as an update. */
export async function closeIssue(issueId: Id, status: Extract<IssueStatus, 'Complete' | 'Cancelled'>, note: string): Promise<Issue> {
  await latency()
  const me = requireCurrentUser()
  const db = read()
  const issue = db.issues.find((i) => i.id === issueId)
  if (!issue) throw new Error('Issue not found')
  if (isClosed(issue.status)) throw new Error('Issue is already closed')
  if (!canCloseIssue(me, issue, status, db.issuePeople)) {
    throw new Error(status === 'Cancelled' ? 'Only the owner PM or an admin can cancel an issue' : 'You are not working this issue')
  }
  const text = note.trim()
  if (!text) throw new Error('Add a short note to close the issue')
  write((d) => addSystemComment(d, d.issues.find((i) => i.id === issueId)!, me.id, `${status === 'Complete' ? 'Closed as complete' : 'Cancelled'}: ${text}`))
  return updateIssue(issueId, { status }, { note: text })
}

/** Reopen a closed issue. Owner PM or admin only. */
export async function reopenIssue(issueId: Id, status: IssueStatus = 'In Progress', note = ''): Promise<Issue> {
  await latency()
  const me = requireCurrentUser()
  const issue = read().issues.find((i) => i.id === issueId)
  if (!issue) throw new Error('Issue not found')
  if (!isClosed(issue.status)) throw new Error('Issue is not closed')
  if (isClosed(status)) throw new Error('Pick an open status')
  if (!canReopenIssue(me, issue)) throw new Error('Only the owner PM or an admin can reopen an issue')
  const text = note.trim()
  if (text) write((d) => addSystemComment(d, d.issues.find((i) => i.id === issueId)!, me.id, `Reopened: ${text}`))
  return updateIssue(issueId, { status })
}

// ---------- People ----------

export const PERSON_ROLE_LABELS: Record<IssuePersonRole, string> = {
  responsible: 'Responsible',
  consulted: 'Consulted',
  informComplete: 'Inform on complete',
  watcher: 'Watching',
}

function personLabel(db: DemoDatabase, id: Id) {
  return db.users.find((u) => u.id === id)?.name ?? db.contacts.find((c) => c.id === id)?.name ?? 'Unknown'
}

function issueLabel(db: DemoDatabase, issue: Issue) {
  const code = db.projects.find((p) => p.id === issue.projectId)?.code ?? ''
  return `${code} ${issueNumber(issue.seq)}`
}

function audit(db: DemoDatabase, issue: Issue, actorId: Id, field: IssuePersonRole, oldValue: string | null, newValue: string | null) {
  db.activity.push({ id: newId('a'), entity: 'issue', entityId: issue.id, projectId: issue.projectId, actorId, action: 'people', field, oldValue, newValue, at: new Date().toISOString() })
}

/** Add a user or outside contact to an issue in a role. Tells them, and logs it. */
export async function addIssuePerson(issueId: Id, personId: Id, role: IssuePersonRole): Promise<void> {
  await latency()
  const me = requireCurrentUser()
  write((db) => {
    const issue = db.issues.find((i) => i.id === issueId)
    if (!issue) throw new Error('Issue not found')
    if (db.issuePeople.some((p) => p.issueId === issueId && p.personId === personId && p.role === role)) return
    const personKind = db.users.some((u) => u.id === personId) ? 'user' : 'contact'
    if (personKind === 'contact' && !db.contacts.some((c) => c.id === personId)) throw new Error('Person not found')
    db.issuePeople.push({ issueId, personId, personKind, role })
    audit(db, issue, me.id, role, null, personId)
    if (personKind === 'user') bringOntoTeam(db, issue.projectId, personId, me)
    if (role !== 'watcher') {
      notify(db, {
        event: 'issue.changed',
        recipientIds: [personId],
        actorId: me.id,
        title: `${me.name} added you to ${issueLabel(db, issue)} as ${PERSON_ROLE_LABELS[role].toLowerCase()}`,
        body: issue.title,
        link: `/projects/${projectRefOf(issue.projectId)}/issues/${issue.id}`,
        projectId: issue.projectId,
      })
    }
  })
}

export async function removeIssuePerson(issueId: Id, personId: Id, role: IssuePersonRole): Promise<void> {
  await latency()
  const me = requireCurrentUser()
  write((db) => {
    const issue = db.issues.find((i) => i.id === issueId)
    if (!issue) throw new Error('Issue not found')
    const before = db.issuePeople.length
    db.issuePeople = db.issuePeople.filter((p) => !(p.issueId === issueId && p.personId === personId && p.role === role))
    if (db.issuePeople.length !== before) audit(db, issue, me.id, role, personId, null)
  })
}

/** Watch or stop watching an issue as the signed in user. */
export async function setWatching(issueId: Id, watching: boolean): Promise<void> {
  const me = requireCurrentUser()
  return watching ? addIssuePerson(issueId, me.id, 'watcher') : removeIssuePerson(issueId, me.id, 'watcher')
}

// ---------- Drawing revisions an issue can point at ----------

export interface RevisionOption {
  id: Id
  label: string
}

/** Drawing set revisions on a project, newest first, for "found on drawing revision". */
export async function listDrawingRevisionOptions(projectId: Id): Promise<RevisionOption[]> {
  await latency()
  const db = read()
  return revisionOptions(db, projectId)
}

function revisionOptions(db: DemoDatabase, projectId: Id): RevisionOption[] {
  const docs = db.documents.filter((d) => d.projectId === projectId && d.type === 'Drawing Set')
  return db.revisions
    .filter((r) => docs.some((d) => d.id === r.documentId))
    .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt))
    .map((r) => ({ id: r.id, label: revisionLabel(db, r.id) }))
}

function revisionLabel(db: DemoDatabase, revisionId: Id) {
  const rev = db.revisions.find((r) => r.id === revisionId)
  if (!rev) return 'Unknown revision'
  const doc = db.documents.find((d) => d.id === rev.documentId)
  return `${doc?.number ?? ''} ${rev.label}${rev.status === 'superseded' ? ' (superseded)' : ''}`.trim()
}

// ---------- History ----------

export const FIELD_LABELS: Record<string, string> = {
  status: 'Status',
  priority: 'Priority',
  dueDate: 'Due date',
  startDate: 'Start date',
  assigneeId: 'Assignee',
  ownerPmId: 'Owner PM',
  title: 'Title',
  description: 'Description',
  nextStep: 'Next step',
  system: 'System',
  activityArea: 'Activity area',
  reason: 'Reason',
  locationId: 'Location',
  meetingAgenda: 'Meeting agenda',
  clientVisible: 'Client visible',
  tags: 'Tags',
  documentRevisionId: 'Found on drawing',
  clientApproval: 'Client sign off',
  ...PERSON_ROLE_LABELS,
}

const CLIENT_APPROVAL_LABELS: Record<string, string> = { requested: 'Waiting on client', approved: 'Signed off', rejected: 'Sent back' }

export interface HistoryEntry {
  id: Id
  at: string
  actorId: Id
  actorName: string
  /** One plain sentence, e.g. "changed Status from In Progress to Complete" */
  summary: string
  field: string | null
  fieldLabel: string | null
  oldText: string | null
  newText: string | null
}

/** Turn a stored audit value into something a person can read. */
export function readableValue(db: DemoDatabase, field: string | undefined, value: string | null | undefined): string | null {
  if (value == null || value === '') return null
  switch (field) {
    case 'assigneeId':
    case 'ownerPmId':
    case 'responsible':
    case 'consulted':
    case 'informComplete':
    case 'watcher':
      return personLabel(db, value)
    case 'dueDate':
    case 'startDate':
      return formatDate(value.slice(0, 10))
    case 'meetingAgenda':
    case 'clientVisible':
      return value === 'true' ? 'Yes' : 'No'
    case 'locationId': {
      const l = db.locations.find((x) => x.id === value)
      return l ? `${l.building}, ${l.room}` : 'Unknown location'
    }
    case 'documentRevisionId':
      return revisionLabel(db, value)
    case 'clientApproval':
      return CLIENT_APPROVAL_LABELS[value] ?? value
    default:
      return value
  }
}

function describe(db: DemoDatabase, a: ActivityEntry): HistoryEntry {
  const fieldLabel = a.field ? (FIELD_LABELS[a.field] ?? a.field) : null
  const oldText = readableValue(db, a.field, a.oldValue)
  const newText = readableValue(db, a.field, a.newValue)
  let summary: string
  if (a.action === 'created') summary = 'logged this issue'
  else if (a.action === 'deleted') summary = 'deleted this issue'
  else if (a.action === 'restored') summary = 'restored this issue'
  else if (a.action === 'people') summary = newText ? `added ${newText} as ${fieldLabel?.toLowerCase()}` : `removed ${oldText} from ${fieldLabel?.toLowerCase()}`
  else if (a.field === 'description') summary = 'edited the description'
  else if (a.field) summary = `changed ${fieldLabel}${oldText ? ` from ${oldText}` : ''} to ${newText ?? 'blank'}`
  else summary = a.action
  return { id: a.id, at: a.at, actorId: a.actorId, actorName: personLabel(db, a.actorId), summary, field: a.field ?? null, fieldLabel, oldText, newText }
}

/** The issue's audit log with names and readable values, newest first. */
export async function getIssueHistory(issueId: Id): Promise<HistoryEntry[]> {
  await latency()
  const db = read()
  return db.activity
    .filter((a) => a.entity === 'issue' && a.entityId === issueId)
    // Newest first. Reverse before the stable sort so entries written in the same millisecond keep their real order.
    .reverse()
    .sort((a, b) => b.at.localeCompare(a.at))
    .map((a) => describe(db, a))
}
