import { bringOntoTeam } from './issueTeam'
import { latency, newId, read, write } from '../store'
import type { DemoDatabase, Id, Issue, IssueComment, IssuePerson, IssueStatus } from '../types'
import { notify } from './notify'
import { requireCurrentUser } from './session'
import { projectRefOf } from '@/lib/projectRef'

export const CLOSED_STATUSES: IssueStatus[] = ['Complete', 'Cancelled']
export const isClosed = (s: IssueStatus) => CLOSED_STATUSES.includes(s)

export function issueNumber(seq: number) {
  return `T-${String(seq).padStart(4, '0')}`
}

export interface IssueFilter {
  projectId?: Id
  assigneeId?: Id
  open?: boolean
  meetingAgenda?: boolean
  search?: string
}

export async function listIssues(filter: IssueFilter = {}): Promise<Issue[]> {
  await latency()
  const q = filter.search?.toLowerCase().trim()
  return read()
    .issues.filter((i) => !filter.projectId || i.projectId === filter.projectId)
    .filter((i) => !filter.assigneeId || i.assigneeId === filter.assigneeId)
    .filter((i) => filter.open === undefined || isClosed(i.status) !== filter.open)
    .filter((i) => !filter.meetingAgenda || i.meetingAgenda)
    .filter((i) => !q || i.title.toLowerCase().includes(q) || issueNumber(i.seq).toLowerCase().includes(q))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export async function getIssue(id: Id) {
  await latency()
  const db = read()
  const issue = db.issues.find((i) => i.id === id)
  if (!issue) return null
  return {
    issue,
    people: db.issuePeople.filter((p) => p.issueId === id),
    comments: db.comments.filter((c) => c.issueId === id).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    activity: db.activity.filter((a) => a.entity === 'issue' && a.entityId === id).sort((a, b) => a.at.localeCompare(b.at)),
    attachments: db.attachments.filter((a) => a.issueId === id),
  }
}

function link(issue: Issue) {
  return `/projects/${projectRefOf(issue.projectId)}/issues/${issue.id}`
}
function label(db: DemoDatabase, issue: Issue) {
  const code = db.projects.find((p) => p.id === issue.projectId)?.code ?? ''
  return `${code} ${issueNumber(issue.seq)}`
}
function peopleWith(db: DemoDatabase, issueId: Id, ...roles: IssuePerson['role'][]) {
  return db.issuePeople.filter((p) => p.issueId === issueId && roles.includes(p.role)).map((p) => p.personId)
}

export type NewIssue = Pick<Issue, 'projectId' | 'title'> &
  Partial<Omit<Issue, 'id' | 'seq' | 'createdAt' | 'createdById' | 'updatedAt' | 'updatedById' | 'closedDate'>> & {
    people?: Omit<IssuePerson, 'issueId'>[]
  }

export async function createIssue(input: NewIssue): Promise<Issue> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const project = db.projects.find((p) => p.id === input.projectId)
    if (!project) throw new Error('Project not found')
    // Deleted issues keep their numbers, so a restore never clashes
    const taken = [...db.issues, ...(db.deletedIssues ?? []).map((d) => d.issue)].filter((i) => i.projectId === input.projectId).map((i) => i.seq)
    const seq = Math.max(0, ...taken) + 1
    const nowIso = new Date().toISOString()
    const { people = [], ...fields } = input
    const issue: Issue = {
      description: '',
      activityArea: '',
      system: '',
      reason: '',
      locationId: null,
      priority: 'Medium',
      status: 'Not Started',
      startDate: nowIso.slice(0, 10),
      dueDate: null,
      nextStep: '',
      ownerPmId: project.pmId,
      assigneeId: null,
      meetingAgenda: false,
      clientVisible: false,
      tags: [],
      documentRevisionId: null,
      blockedByIssueIds: [],
      ...fields,
      id: newId('i'),
      seq,
      closedDate: null,
      createdAt: nowIso,
      createdById: me.id,
      updatedAt: nowIso,
      updatedById: me.id,
    }
    db.issues.push(issue)
    bringOntoTeam(db, issue.projectId, issue.assigneeId, me)
    people.forEach((p) => db.issuePeople.push({ ...p, issueId: issue.id }))
    db.activity.push({ id: newId('a'), entity: 'issue', entityId: issue.id, projectId: issue.projectId, actorId: me.id, action: 'created', at: nowIso })
    notify(db, {
      event: 'issue.created',
      recipientIds: [issue.assigneeId ?? '', issue.ownerPmId, ...peopleWith(db, issue.id, 'responsible', 'watcher')],
      actorId: me.id,
      title: `New issue ${label(db, issue)}: ${issue.title}`,
      body: `${me.name} logged a ${issue.priority.toLowerCase()} priority issue on ${project.name}.`,
      link: link(issue),
      projectId: issue.projectId,
    })
    return issue
  })
}

export type IssuePatch = Partial<Omit<Issue, 'id' | 'projectId' | 'seq' | 'createdAt' | 'createdById' | 'closedDate'>>

const TRACKED: (keyof Issue)[] = ['status', 'priority', 'dueDate', 'assigneeId', 'title', 'nextStep', 'system', 'activityArea', 'reason', 'locationId', 'meetingAgenda', 'clientVisible', 'startDate', 'ownerPmId', 'description', 'tags', 'documentRevisionId']

const auditValue = (v: unknown) => (v == null ? null : Array.isArray(v) ? v.join(', ') : String(v))

export async function updateIssue(id: Id, patch: IssuePatch, opts: { note?: string } = {}): Promise<Issue> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const issue = db.issues.find((i) => i.id === id)
    if (!issue) throw new Error('Issue not found')
    const before = { ...issue }
    const nowIso = new Date().toISOString()
    Object.assign(issue, patch, { updatedAt: nowIso, updatedById: me.id })

    // Closed date follows status so the two never disagree
    if (isClosed(issue.status) && !isClosed(before.status)) issue.closedDate = nowIso.slice(0, 10)
    if (!isClosed(issue.status)) issue.closedDate = null

    const changed = TRACKED.filter((k) => JSON.stringify(before[k]) !== JSON.stringify(issue[k]))
    if (changed.includes('assigneeId')) bringOntoTeam(db, issue.projectId, issue.assigneeId, me)
    changed.forEach((field) =>
      db.activity.push({
        id: newId('a'),
        entity: 'issue',
        entityId: id,
        projectId: issue.projectId,
        actorId: me.id,
        action: 'updated',
        field,
        oldValue: auditValue(before[field]),
        newValue: auditValue(issue[field]),
        at: nowIso,
      }),
    )

    const name = label(db, issue)
    if (changed.includes('assigneeId') && issue.assigneeId) {
      notify(db, { event: 'issue.assigned', recipientIds: [issue.assigneeId], actorId: me.id, title: `${name} assigned to you`, body: issue.title, link: link(issue), projectId: issue.projectId })
    }
    if (isClosed(issue.status) && !isClosed(before.status)) {
      notify(db, {
        event: 'issue.closed',
        recipientIds: [issue.ownerPmId, issue.assigneeId ?? '', ...peopleWith(db, id, 'informComplete', 'watcher', 'responsible')],
        actorId: me.id,
        title: `${name} ${issue.status === 'Complete' ? 'completed' : 'cancelled'}`,
        body: opts.note ? `${issue.title}. ${me.name}: ${opts.note}` : issue.title,
        link: link(issue),
        projectId: issue.projectId,
      })
    } else if (changed.some((k) => k === 'status' || k === 'dueDate' || k === 'priority')) {
      const what = changed.filter((k) => k === 'status' || k === 'dueDate' || k === 'priority').map((k) => `${k === 'dueDate' ? 'due date' : k} is now ${issue[k] ?? 'blank'}`)
      notify(db, {
        event: 'issue.changed',
        recipientIds: [issue.assigneeId ?? '', ...peopleWith(db, id, 'responsible', 'watcher')],
        actorId: me.id,
        title: `${name} updated`,
        body: `${me.name}: ${what.join(', ')}`,
        link: link(issue),
        projectId: issue.projectId,
      })
    }
    return issue
  })
}

/** Post an update. With shareWithClient on a client visible issue, the client sees it in the portal and gets a notice. */
export async function addComment(issueId: Id, body: string, mentionIds: Id[] = [], opts: { shareWithClient?: boolean; parentId?: Id } = {}): Promise<IssueComment> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const issue = db.issues.find((i) => i.id === issueId)
    if (!issue) throw new Error('Issue not found')
    const shared = !!opts.shareWithClient
    if (shared && !issue.clientVisible) throw new Error('Make the issue client visible before sharing an update')
    // A reply hangs off the top level update, so a reply to a reply joins the same conversation
    let parent: IssueComment | undefined
    if (opts.parentId) {
      const target = db.comments.find((c) => c.id === opts.parentId && c.issueId === issueId)
      if (!target) throw new Error('That update is gone')
      parent = target.parentId ? db.comments.find((c) => c.id === target.parentId && c.issueId === issueId) : target
      if (!parent) throw new Error('That update is gone')
      if (shared) throw new Error('Replies stay internal')
    }
    const comment: IssueComment = { id: newId('cm'), issueId, authorId: me.id, body, mentionIds, createdAt: new Date().toISOString() }
    if (shared) comment.clientVisible = true
    if (parent) comment.parentId = parent.id
    db.comments.push(comment)
    // Anyone at Diversified can be mentioned; staff off the team join it so they can open the issue
    for (const id of mentionIds) bringOntoTeam(db, issue.projectId, id, me)
    if (shared) {
      const clients = db.projectMembers.filter((m) => m.projectId === issue.projectId && m.role === 'client').map((m) => m.userId)
      notify(db, {
        event: 'issue.commented',
        recipientIds: clients,
        actorId: me.id,
        title: `New update on ${issueNumber(issue.seq)}: ${issue.title}`,
        body: `${me.name}: ${body}`,
        link: `/portal/projects/${projectRefOf(issue.projectId)}/items/${issue.id}`,
        projectId: issue.projectId,
      })
    }
    issue.updatedAt = comment.createdAt
    const name = label(db, issue)
    if (mentionIds.length)
      notify(db, { event: 'issue.mentioned', recipientIds: mentionIds, actorId: me.id, title: `${me.name} mentioned you on ${name}`, body, link: link(issue), projectId: issue.projectId })
    if (parent) {
      // Everyone already in the conversation hears about a reply, unless the reply mentions them
      const inThread = [parent.authorId, ...db.comments.filter((c) => c.parentId === parent.id).map((c) => c.authorId)]
      const users = new Set(db.users.map((u) => u.id))
      notify(db, {
        event: 'issue.commented',
        recipientIds: [...new Set(inThread)].filter((id) => users.has(id) && !mentionIds.includes(id)),
        actorId: me.id,
        title: `${me.name} replied on ${name}`,
        body,
        link: link(issue),
        projectId: issue.projectId,
      })
      return comment
    }
    notify(db, {
      event: 'issue.commented',
      recipientIds: [issue.assigneeId ?? '', ...peopleWith(db, issueId, 'watcher')].filter((id) => !mentionIds.includes(id)),
      actorId: me.id,
      title: `New update on ${name}`,
      body: `${me.name}: ${body}`,
      link: link(issue),
      projectId: issue.projectId,
    })
    return comment
  })
}

export async function setIssuePeople(issueId: Id, people: Omit<IssuePerson, 'issueId'>[]) {
  await latency()
  write((db) => {
    db.issuePeople = db.issuePeople.filter((p) => p.issueId !== issueId).concat(people.map((p) => ({ ...p, issueId })))
  })
}
