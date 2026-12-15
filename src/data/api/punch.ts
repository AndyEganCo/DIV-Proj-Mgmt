import { latency, newId, read, write } from '../store'
import type { DemoDatabase, Id, Issue, IssuePriority, Location } from '../types'
import { CLOSED_STATUSES, issueNumber } from './issues'
import { notify } from './notify'
import { requireCurrentUser } from './session'
import { projectRefOf } from '@/lib/projectRef'

/**
 * Punch walk. Punch items are ordinary issues tagged `punch`, so they show up
 * in the issue list, the bell and the meeting view like any other issue. This
 * module adds the fast field entry, the bulk review and the report.
 */
export const PUNCH_TAG = 'punch'
export const isPunch = (i: Pick<Issue, 'tags'>) => i.tags.includes(PUNCH_TAG)

export const NO_ROOM = 'No room'

export function locationLabel(l: Pick<Location, 'building' | 'floor' | 'room'> | null | undefined) {
  if (!l) return NO_ROOM
  return `${l.building} · ${l.room}`
}

export interface PunchItem extends Issue {
  number: string
  location: Location | null
  photoCount: number
  /** First photo, for thumbnails */
  photoUrl: string | null
}

export interface PunchRoomGroup {
  locationId: Id | null
  label: string
  items: PunchItem[]
  open: number
}

function toPunchItem(db: DemoDatabase, issue: Issue): PunchItem {
  const photos = db.attachments.filter((a) => a.issueId === issue.id && a.kind === 'photo')
  return {
    ...issue,
    number: issueNumber(issue.seq),
    location: db.locations.find((l) => l.id === issue.locationId) ?? null,
    photoCount: photos.length,
    photoUrl: photos[0]?.url ?? null,
  }
}

export interface PunchFilter {
  /** Only open items */
  open?: boolean
  /** Only items the client can see. Used for the client copy of the report. */
  clientVisible?: boolean
  locationId?: Id | 'none'
}

export async function listPunchItems(projectId: Id, filter: PunchFilter = {}): Promise<PunchItem[]> {
  await latency()
  const db = read()
  return db.issues
    .filter((i) => i.projectId === projectId && isPunch(i))
    .filter((i) => filter.open === undefined || CLOSED_STATUSES.includes(i.status) !== filter.open)
    .filter((i) => !filter.clientVisible || i.clientVisible)
    .filter((i) => !filter.locationId || (filter.locationId === 'none' ? !i.locationId : i.locationId === filter.locationId))
    .map((i) => toPunchItem(db, i))
    .sort((a, b) => a.seq - b.seq)
}

/**
 * Group punch items by room, in the order rooms are listed for the project, so
 * the list and the report read the way you walk the building. Items with no
 * room go last.
 */
export function groupByRoom(items: PunchItem[], locations: Location[]): PunchRoomGroup[] {
  const order = new Map(locations.map((l, i) => [l.id, i]))
  const groups = new Map<string, PunchRoomGroup>()
  for (const item of items) {
    const key = item.locationId ?? ''
    let g = groups.get(key)
    if (!g) {
      g = { locationId: item.locationId, label: locationLabel(item.location), items: [], open: 0 }
      groups.set(key, g)
    }
    g.items.push(item)
    if (!CLOSED_STATUSES.includes(item.status)) g.open++
  }
  const rank = (g: PunchRoomGroup) => (g.locationId ? (order.get(g.locationId) ?? 9_998) : 9_999)
  return [...groups.values()].sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label))
}

export interface NewPunchItem {
  projectId: Id
  title: string
  locationId?: Id | null
  priority?: IssuePriority
  system?: string
  assigneeId?: Id | null
  dueDate?: string | null
}

/**
 * Log one punch item during a walk. Quiet on purpose: a walk logs dozens of
 * items in a few minutes, so nobody is notified per item. finishPunchWalk sends
 * one summary, and bulk assign tells each assignee once.
 */
export async function createPunchItem(input: NewPunchItem): Promise<Issue> {
  await latency()
  const me = requireCurrentUser()
  const title = input.title.trim()
  if (!title) throw new Error('Add a short title')
  return write((db) => {
    const project = db.projects.find((p) => p.id === input.projectId)
    if (!project) throw new Error('Project not found')
    if (input.locationId && !db.locations.some((l) => l.id === input.locationId && l.projectId === project.id))
      throw new Error('That room is not on this project')
    const seq = Math.max(0, ...db.issues.filter((i) => i.projectId === project.id).map((i) => i.seq)) + 1
    const nowIso = new Date().toISOString()
    const issue: Issue = {
      id: newId('i'),
      projectId: project.id,
      seq,
      title,
      description: '',
      activityArea: 'Punch list',
      system: input.system ?? '',
      reason: '',
      locationId: input.locationId ?? null,
      priority: input.priority ?? 'Medium',
      status: 'Not Started',
      startDate: nowIso.slice(0, 10),
      dueDate: input.dueDate ?? null,
      closedDate: null,
      nextStep: '',
      ownerPmId: project.pmId,
      assigneeId: input.assigneeId ?? null,
      meetingAgenda: false,
      clientVisible: false,
      tags: [PUNCH_TAG],
      documentRevisionId: null,
      blockedByIssueIds: [],
      createdAt: nowIso,
      createdById: me.id,
      updatedAt: nowIso,
      updatedById: me.id,
    }
    db.issues.push(issue)
    db.activity.push({ id: newId('a'), entity: 'issue', entityId: issue.id, projectId: project.id, actorId: me.id, action: 'created', field: 'punch walk', at: nowIso })
    return issue
  })
}

/** One notice to the PM when a walk ends, instead of one per item. */
export async function finishPunchWalk(projectId: Id, issueIds: Id[]): Promise<{ count: number; rooms: number }> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const project = db.projects.find((p) => p.id === projectId)
    if (!project) throw new Error('Project not found')
    const items = db.issues.filter((i) => issueIds.includes(i.id) && i.projectId === projectId)
    const rooms = new Set(items.map((i) => i.locationId ?? '')).size
    if (!items.length) return { count: 0, rooms: 0 }
    const n = items.length
    notify(db, {
      event: 'issue.created',
      recipientIds: [project.pmId],
      actorId: me.id,
      title: `${me.name} logged ${n} punch ${n === 1 ? 'item' : 'items'} on ${project.code}`,
      body: `Punch walk on ${project.name}: ${n} ${n === 1 ? 'item' : 'items'} across ${rooms} ${rooms === 1 ? 'room' : 'rooms'}. Review and assign them from the punch list.`,
      link: `/projects/${projectRefOf(projectId)}/punch`,
      projectId,
    })
    return { count: n, rooms }
  })
}

export interface PunchBulkPatch {
  /** null unassigns */
  assigneeId?: Id | null
  priority?: IssuePriority
  dueDate?: string | null
  clientVisible?: boolean
}

const BULK_FIELDS = ['assigneeId', 'priority', 'dueDate', 'clientVisible'] as const

/**
 * Apply the same change to many punch items. Every changed field is audited
 * per item, and each new assignee gets one notice listing their items, not
 * one per item.
 */
export async function bulkUpdatePunch(issueIds: Id[], patch: PunchBulkPatch): Promise<{ updated: number; notified: Id[] }> {
  await latency()
  const me = requireCurrentUser()
  const fields = BULK_FIELDS.filter((f) => f in patch)
  if (!issueIds.length || !fields.length) return { updated: 0, notified: [] }
  return write((db) => {
    const nowIso = new Date().toISOString()
    const newlyAssigned = new Map<Id, Issue[]>()
    let updated = 0
    for (const id of issueIds) {
      const issue = db.issues.find((i) => i.id === id)
      if (!issue) continue
      const before = { ...issue }
      const changed = fields.filter((f) => patch[f] !== undefined && issue[f] !== patch[f])
      if (!changed.length) continue
      for (const f of changed) {
        ;(issue as unknown as Record<string, unknown>)[f] = patch[f]
        db.activity.push({
          id: newId('a'),
          entity: 'issue',
          entityId: issue.id,
          projectId: issue.projectId,
          actorId: me.id,
          action: 'updated',
          field: f,
          oldValue: before[f] == null ? null : String(before[f]),
          newValue: issue[f] == null ? null : String(issue[f]),
          at: nowIso,
        })
      }
      issue.updatedAt = nowIso
      issue.updatedById = me.id
      updated++
      if (changed.includes('assigneeId') && issue.assigneeId) newlyAssigned.set(issue.assigneeId, [...(newlyAssigned.get(issue.assigneeId) ?? []), issue])
    }

    const notified: Id[] = []
    for (const [userId, items] of newlyAssigned) {
      const projectIds = [...new Set(items.map((i) => i.projectId))]
      const project = db.projects.find((p) => p.id === projectIds[0])!
      const n = items.length
      const sample = items
        .slice(0, 3)
        .map((i) => `${issueNumber(i.seq)} ${i.title}`)
        .join('; ')
      const sent = notify(db, {
        event: 'issue.assigned',
        recipientIds: [userId],
        actorId: me.id,
        title: n === 1 ? `${project.code} ${issueNumber(items[0].seq)} assigned to you` : `${n} punch items on ${project.code} assigned to you`,
        body: n === 1 ? items[0].title : `${me.name} assigned you ${n} punch items. ${sample}${n > 3 ? `, and ${n - 3} more` : ''}.`,
        link: n === 1 ? `/projects/${projectRefOf(project.id)}/issues/${items[0].id}` : `/projects/${projectRefOf(project.id)}/punch?assignee=${userId}`,
        projectId: project.id,
      })
      notified.push(...sent)
    }
    return { updated, notified }
  })
}

export interface PunchReport {
  project: { id: Id; code: string; number: string; name: string; siteAddress: string; client: string; pm: string }
  generatedAt: string
  generatedBy: string
  groups: PunchRoomGroup[]
  totals: { all: number; open: number; closed: number; clientVisible: number }
}

/** Data for the printable punch report, grouped by room. */
export async function getPunchReport(projectId: Id, opts: { clientCopy?: boolean; includeClosed?: boolean } = {}): Promise<PunchReport | null> {
  const items = await listPunchItems(projectId, { clientVisible: opts.clientCopy, open: opts.includeClosed ? undefined : true })
  const db = read()
  const project = db.projects.find((p) => p.id === projectId)
  if (!project) return null
  const me = requireCurrentUser()
  const all = db.issues.filter((i) => i.projectId === projectId && isPunch(i))
  const open = all.filter((i) => !CLOSED_STATUSES.includes(i.status)).length
  return {
    project: {
      id: project.id,
      code: project.code,
      number: project.number,
      name: project.name,
      siteAddress: project.siteAddress,
      client: db.organizations.find((o) => o.id === project.clientOrgId)?.name ?? '',
      pm: db.users.find((u) => u.id === project.pmId)?.name ?? '',
    },
    generatedAt: new Date().toISOString(),
    generatedBy: me.name,
    groups: groupByRoom(
      items,
      db.locations.filter((l) => l.projectId === projectId),
    ),
    totals: { all: all.length, open, closed: all.length - open, clientVisible: all.filter((i) => i.clientVisible).length },
  }
}
