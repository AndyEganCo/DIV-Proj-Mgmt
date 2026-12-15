import { now, todayISO } from '@/lib/dates'
import { latency, newId, read, write } from '../store'
import type { ActionItem, DemoDatabase, Id, Issue, MeetingMinutes, User } from '../types'
import { createIssue, isClosed, issueNumber } from './issues'
import { notify } from './notify'
import { requireCurrentUser } from './session'
import { projectRefOf } from '@/lib/projectRef'

/**
 * Meeting minutes for the weekly project call. Attendees, notes, decisions and
 * action items. An action item becomes an issue in one click, and the minutes
 * keep the link so the next call can see where it stands.
 */

export interface ActionItemRow extends ActionItem {
  owner: Pick<User, 'id' | 'name' | 'avatarColor'> | null
  issue: { id: Id; number: string; status: Issue['status'] } | null
}

export interface MinutesView extends Omit<MeetingMinutes, 'actionItems'> {
  actionItems: ActionItemRow[]
  attendees: Pick<User, 'id' | 'name' | 'avatarColor'>[]
  openActions: number
}

const person = (db: DemoDatabase, id: Id | null) => {
  const u = id ? db.users.find((x) => x.id === id) : null
  return u ? { id: u.id, name: u.name, avatarColor: u.avatarColor } : null
}

/** An action item is open until it is done, or until its issue closes */
export function isActionOpen(db: Pick<DemoDatabase, 'issues'>, a: ActionItem): boolean {
  if (a.done) return false
  if (!a.issueId) return true
  const issue = db.issues.find((i) => i.id === a.issueId)
  return !issue || !isClosed(issue.status)
}

export function viewMinutes(db: DemoDatabase, m: MeetingMinutes): MinutesView {
  const actionItems = m.actionItems.map((a) => {
    const issue = a.issueId ? db.issues.find((i) => i.id === a.issueId) : null
    return { ...a, owner: person(db, a.ownerId), issue: issue ? { id: issue.id, number: issueNumber(issue.seq), status: issue.status } : null }
  })
  return {
    ...m,
    actionItems,
    attendees: m.attendeeIds.map((id) => person(db, id)).filter((x): x is NonNullable<typeof x> => !!x),
    openActions: m.actionItems.filter((a) => isActionOpen(db, a)).length,
  }
}

export async function listMinutes(projectId: Id): Promise<MinutesView[]> {
  await latency()
  const db = read()
  return db.minutes
    .filter((m) => m.projectId === projectId)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
    .map((m) => viewMinutes(db, m))
}

export async function getMinutes(id: Id): Promise<MinutesView | null> {
  await latency()
  const db = read()
  const m = db.minutes.find((x) => x.id === id)
  return m ? viewMinutes(db, m) : null
}

/**
 * Starts today's minutes. Attendees default to the working team, and any open
 * action items from the last call carry forward so nothing gets dropped.
 */
export async function startMinutes(projectId: Id): Promise<MeetingMinutes> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const at = now().toISOString()
    const last = db.minutes.filter((m) => m.projectId === projectId).sort((a, b) => b.date.localeCompare(a.date))[0]
    const carried = (last?.actionItems ?? []).filter((a) => isActionOpen(db, a)).map((a) => ({ ...a, id: newId('ai') }))
    const minutes: MeetingMinutes = {
      id: newId('mm'),
      projectId,
      title: 'Weekly project call',
      date: todayISO(),
      attendeeIds: db.projectMembers.filter((m) => m.projectId === projectId && m.role !== 'viewer').map((m) => m.userId),
      guests: last?.guests ?? [],
      notes: '',
      decisions: [],
      actionItems: carried,
      status: 'draft',
      publishedAt: null,
      createdById: me.id,
      createdAt: at,
      updatedAt: at,
    }
    db.minutes.push(minutes)
    db.activity.push({ id: newId('a'), entity: 'minutes', entityId: minutes.id, projectId, actorId: me.id, action: 'created', at })
    return minutes
  })
}

export type MinutesPatch = Partial<Pick<MeetingMinutes, 'title' | 'date' | 'attendeeIds' | 'guests' | 'notes' | 'decisions' | 'actionItems'>>

export async function saveMinutes(id: Id, patch: MinutesPatch): Promise<MeetingMinutes> {
  await latency()
  requireCurrentUser()
  return write((db) => {
    const m = db.minutes.find((x) => x.id === id)
    if (!m) throw new Error('Minutes not found')
    Object.assign(m, patch, { updatedAt: now().toISOString() })
    return m
  })
}

export const newActionItem = (text = ''): ActionItem => ({ id: newId('ai'), text, ownerId: null, dueDate: null, issueId: null, done: false })

/** Turns an action item into an issue on the project and links it back. */
export async function convertActionToIssue(minutesId: Id, actionId: Id): Promise<Issue> {
  const db = read()
  const m = db.minutes.find((x) => x.id === minutesId)
  const a = m?.actionItems.find((x) => x.id === actionId)
  if (!m || !a) throw new Error('Action item not found')
  if (a.issueId) throw new Error('Already an issue')
  if (!a.text.trim()) throw new Error('Write the action item first')
  const issue = await createIssue({
    projectId: m.projectId,
    title: a.text.trim(),
    description: `Action item from the ${m.title.toLowerCase()} on ${m.date}.`,
    assigneeId: a.ownerId,
    dueDate: a.dueDate,
    meetingAgenda: true,
  })
  write((d) => {
    const mm = d.minutes.find((x) => x.id === minutesId)
    const item = mm?.actionItems.find((x) => x.id === actionId)
    if (!mm || !item) return
    item.issueId = issue.id
    mm.updatedAt = now().toISOString()
  })
  return issue
}

/** Publishes the minutes and sends them to everyone who attended. */
export async function publishMinutes(id: Id): Promise<MeetingMinutes> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const m = db.minutes.find((x) => x.id === id)
    if (!m) throw new Error('Minutes not found')
    const project = db.projects.find((p) => p.id === m.projectId)
    const at = now().toISOString()
    m.status = 'published'
    m.publishedAt = at
    m.updatedAt = at
    db.activity.push({ id: newId('a'), entity: 'minutes', entityId: m.id, projectId: m.projectId, actorId: me.id, action: 'published', at })
    const actions = m.actionItems.filter((a) => a.text.trim())
    const lines = [
      m.decisions.length ? `Decisions: ${m.decisions.join('; ')}.` : '',
      actions.length ? `Action items: ${actions.map((a) => `${a.text} (${person(db, a.ownerId)?.name ?? 'no owner'})`).join('; ')}.` : '',
    ].filter(Boolean)
    notify(db, {
      event: 'minutes.published',
      recipientIds: [...m.attendeeIds, ...actions.map((a) => a.ownerId ?? '')],
      actorId: me.id,
      title: `${project?.code ?? ''} minutes: ${m.title}, ${m.date}`,
      body: lines.join(' ') || m.notes,
      link: `/projects/${projectRefOf(m.projectId)}/meeting/minutes/${m.id}`,
      projectId: m.projectId,
      at,
    })
    return m
  })
}

export async function deleteMinutesDraft(id: Id): Promise<void> {
  await latency()
  requireCurrentUser()
  write((db) => {
    const m = db.minutes.find((x) => x.id === id)
    if (!m || m.status !== 'draft') throw new Error('Only a draft can be deleted')
    db.minutes = db.minutes.filter((x) => x.id !== id)
  })
}
