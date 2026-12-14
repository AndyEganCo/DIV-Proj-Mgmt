import { callCloudRpc, cloudConfigured, reloadFromCloud, removeIssuePhotoFolder } from '../cloud/sync'
import { latency, newId, read, write } from '../store'
import type { DeletedIssue, Id, Issue, ISODateTime, ProjectMember, User } from '../types'
import { issueNumber } from './issues'
import { requireCurrentUser } from './session'

/**
 * Deleting issues. A delete is soft: the issue moves to Deleted issues with its updates, people
 * and photos, keeps its number, and can be restored. An admin can then delete it for good,
 * which removes its photos too. History (the activity rows) always stays.
 *
 * Who may delete or restore: the person who logged the issue, a PM on the project team, or an
 * admin. On the beta the database enforces this (supabase/migrations/*_issue_delete.sql); the
 * same rule here only decides which buttons show.
 */

export interface DeleteRights {
  meId: Id
  admin: boolean
  /** Projects where the signed in person is a PM on the project team */
  pmProjectIds: Id[]
}

export function deleteRightsFor(me: Pick<User, 'id' | 'appRole'>, members: Pick<ProjectMember, 'projectId' | 'userId' | 'role'>[]): DeleteRights {
  return {
    meId: me.id,
    admin: me.appRole === 'admin',
    pmProjectIds: members.filter((m) => m.userId === me.id && m.role === 'pm').map((m) => m.projectId),
  }
}

export function canDeleteIssue(rights: DeleteRights, issue: Pick<Issue, 'projectId' | 'createdById'>): boolean {
  return rights.admin || issue.createdById === rights.meId || rights.pmProjectIds.includes(issue.projectId)
}

/** The signed in person's delete rights, from the project teams they can see. */
export async function getDeleteRights(): Promise<DeleteRights> {
  await latency()
  return deleteRightsFor(requireCurrentUser(), read().projectMembers)
}

const NOT_ALLOWED = 'You can delete issues you logged, or any issue on a project where you are the PM.'

/** Moves issues to Deleted issues. All or nothing. Returns how many were deleted. */
export async function deleteIssues(ids: Id[]): Promise<number> {
  await latency()
  const me = requireCurrentUser()
  if (!ids.length) return 0
  if (cloudConfigured()) {
    const n = await callCloudRpc<number>('delete_issues', { ids })
    await reloadFromCloud()
    return n
  }
  return write((db) => {
    const rights = deleteRightsFor(me, db.projectMembers)
    const issues = db.issues.filter((i) => ids.includes(i.id))
    if (issues.some((i) => !canDeleteIssue(rights, i))) throw new Error(NOT_ALLOWED)
    const gone = new Set(issues.map((i) => i.id))
    const nowIso = new Date().toISOString()
    for (const issue of issues) {
      db.deletedIssues.push({
        issue,
        deletedAt: nowIso,
        deletedById: me.id,
        people: db.issuePeople.filter((p) => p.issueId === issue.id),
        comments: db.comments.filter((c) => c.issueId === issue.id),
        attachments: db.attachments.filter((a) => a.issueId === issue.id),
      })
      db.activity.push({ id: newId('a'), entity: 'issue', entityId: issue.id, projectId: issue.projectId, actorId: me.id, action: 'deleted', at: nowIso })
    }
    db.issues = db.issues.filter((i) => !gone.has(i.id))
    db.issuePeople = db.issuePeople.filter((p) => !gone.has(p.issueId))
    db.comments = db.comments.filter((c) => !gone.has(c.issueId))
    db.attachments = db.attachments.filter((a) => !gone.has(a.issueId))
    return issues.length
  })
}

/** Brings deleted issues back, with their updates, people and photos. */
export async function restoreIssues(ids: Id[]): Promise<number> {
  await latency()
  const me = requireCurrentUser()
  if (!ids.length) return 0
  if (cloudConfigured()) {
    const n = await callCloudRpc<number>('restore_issues', { ids })
    await reloadFromCloud()
    return n
  }
  return write((db) => {
    const rights = deleteRightsFor(me, db.projectMembers)
    const back = db.deletedIssues.filter((d) => ids.includes(d.issue.id))
    if (back.some((d) => !canDeleteIssue(rights, d.issue))) throw new Error('You can restore issues you logged, or any issue on a project where you are the PM.')
    const nowIso = new Date().toISOString()
    for (const d of back) {
      db.issues.push(d.issue)
      db.issuePeople.push(...d.people)
      db.comments.push(...d.comments)
      db.attachments.push(...d.attachments)
      db.activity.push({ id: newId('a'), entity: 'issue', entityId: d.issue.id, projectId: d.issue.projectId, actorId: me.id, action: 'restored', at: nowIso })
    }
    db.deletedIssues = db.deletedIssues.filter((d) => !back.includes(d))
    return back.length
  })
}

export interface DeletedIssueRow {
  id: Id
  projectId: Id
  /** Project number and issue number, for example HOWATLAN-0020648 #42 */
  label: string
  title: string
  deletedAt: ISODateTime
  deletedByName: string
  photoCount: number
}

/** Deleted issues the signed in person may restore, newest first. */
export async function listDeletedIssues(): Promise<DeletedIssueRow[]> {
  await latency()
  const me = requireCurrentUser()
  type Entry = Pick<DeletedIssue, 'issue' | 'deletedAt' | 'deletedById'> & { photoCount: number }
  let list: Entry[]
  if (cloudConfigured()) {
    list = await callCloudRpc<Entry[]>('deleted_issues')
  } else {
    const db = read()
    const rights = deleteRightsFor(me, db.projectMembers)
    list = db.deletedIssues.filter((d) => canDeleteIssue(rights, d.issue)).map((d) => ({ ...d, photoCount: d.attachments.length }))
  }
  const db = read()
  const names = new Map(db.users.map((u) => [u.id, u.name]))
  const projects = new Map([...db.projectDirectory.map((p) => [p.id, p.number] as const), ...db.projects.map((p) => [p.id, p.code] as const)])
  return list
    .map((d) => ({
      id: d.issue.id,
      projectId: d.issue.projectId,
      label: `${projects.get(d.issue.projectId) ?? ''} ${issueNumber(d.issue.seq)}`.trim(),
      title: d.issue.title,
      deletedAt: d.deletedAt,
      deletedByName: names.get(d.deletedById) ?? 'Unknown',
      photoCount: d.photoCount,
    }))
    .sort((a, b) => b.deletedAt.localeCompare(a.deletedAt))
}

/** Deletes a deleted issue for good, with its photos. Admin only. History stays. */
export async function purgeIssue(id: Id): Promise<void> {
  await latency()
  const me = requireCurrentUser()
  if (me.appRole !== 'admin') throw new Error('Only an admin can delete an issue for good.')
  if (cloudConfigured()) {
    const projectId = (await listDeletedIssues()).find((d) => d.id === id)?.projectId
    if (!projectId) throw new Error('Issue not found')
    // Storage files cannot be removed from SQL: the photos go first, then the database refuses the purge if any remain
    await removeIssuePhotoFolder(projectId, id)
    await callCloudRpc('purge_issue', { issue_id: id })
    await reloadFromCloud()
    return
  }
  write((db) => {
    const d = db.deletedIssues.find((x) => x.issue.id === id)
    if (!d) throw new Error('Delete the issue first')
    db.activity.push({ id: newId('a'), entity: 'issue', entityId: id, projectId: d.issue.projectId, actorId: me.id, action: 'purged', at: new Date().toISOString() })
    db.deletedIssues = db.deletedIssues.filter((x) => x !== d)
  })
}
