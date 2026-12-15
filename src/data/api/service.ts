import { daysPast, now, shiftISO, todayISO } from '@/lib/dates'
import { latency, newId, read, write } from '../store'
import type { DemoDatabase, HandoffItem, Id, IssuePriority, ServiceHandoff, ServiceTicket, ServiceTicketStatus, User, Warranty } from '../types'
import { notify } from './notify'
import { requireCurrentUser } from './session'
import { projectRefOf } from '@/lib/projectRef'

/**
 * Warranty, service and hypercare. At closeout the project team hands the
 * site to service: warranty dates per system, a handoff checklist service
 * signs off, the hypercare window from D365, and service tickets that know
 * whether they are in warranty.
 */

export const HANDOFF_ITEMS: Omit<HandoffItem, 'done' | 'doneById' | 'doneAt'>[] = [
  { key: 'asbuilts', label: 'As Built drawings issued and in SharePoint' },
  { key: 'manuals', label: 'O&M manuals and warranty letters delivered' },
  { key: 'training', label: 'Owner training complete and signed' },
  { key: 'spares', label: 'Spare parts and attic stock turned over' },
  { key: 'passwords', label: 'Device credentials and configs backed up' },
  { key: 'punch', label: 'Punch list closed or accepted by the owner' },
  { key: 'contacts', label: 'Owner support contacts and escalation path agreed' },
  { key: 'registration', label: 'Manufacturer warranties registered' },
]

export const newHandoff = (projectId: Id): ServiceHandoff => ({
  projectId,
  serviceLeadId: null,
  items: HANDOFF_ITEMS.map((i) => ({ ...i, done: false, doneById: null, doneAt: null })),
  acceptedById: null,
  acceptedAt: null,
  hypercareStart: null,
  hypercareEnd: null,
  d365SyncedAt: null,
})

export type WarrantyState = 'Not started' | 'Active' | 'Expiring' | 'Expired'

/** Expiring means within 60 days of the end date */
export function warrantyState(w: Pick<Warranty, 'start' | 'end'>, today: string): WarrantyState {
  if (today < w.start) return 'Not started'
  if (today > w.end) return 'Expired'
  if (daysPast(today, w.end) <= 60) return 'Expiring'
  return 'Active'
}

export type HypercareState = 'Not set' | 'Not started' | 'Active' | 'Ended'

export function hypercareState(h: Pick<ServiceHandoff, 'hypercareStart' | 'hypercareEnd'>, today: string): HypercareState {
  if (!h.hypercareStart || !h.hypercareEnd) return 'Not set'
  if (today < h.hypercareStart) return 'Not started'
  if (today > h.hypercareEnd) return 'Ended'
  return 'Active'
}

/** A ticket is in warranty when a warranty for its system covers today */
export function isCovered(db: Pick<DemoDatabase, 'warranties'>, projectId: Id, system: string, today: string): boolean {
  return db.warranties.some((w) => w.projectId === projectId && w.system === system && w.start <= today && today <= w.end)
}

export interface ServiceView {
  handoff: ServiceHandoff
  hypercare: { state: HypercareState; daysLeft: number | null; percentUsed: number }
  warranties: (Warranty & { state: WarrantyState; daysLeft: number })[]
  tickets: (ServiceTicket & { assignee: Pick<User, 'id' | 'name' | 'avatarColor'> | null })[]
  serviceLead: Pick<User, 'id' | 'name' | 'avatarColor'> | null
  handoffDone: number
  systems: string[]
  canAccept: boolean
}

/** Pure, exported for tests */
export function buildServiceView(db: DemoDatabase, projectId: Id, today: string, me: Pick<User, 'id'> | null): ServiceView {
  const handoff = db.serviceHandoffs.find((h) => h.projectId === projectId) ?? newHandoff(projectId)
  const state = hypercareState(handoff, today)
  const span = handoff.hypercareStart && handoff.hypercareEnd ? Math.max(1, daysPast(handoff.hypercareStart, handoff.hypercareEnd)) : 1
  const used = handoff.hypercareStart ? Math.min(span, Math.max(0, daysPast(handoff.hypercareStart, today))) : 0
  const person = (id: Id | null) => {
    const u = id ? db.users.find((x) => x.id === id) : null
    return u ? { id: u.id, name: u.name, avatarColor: u.avatarColor } : null
  }
  const warranties = db.warranties
    .filter((w) => w.projectId === projectId)
    .map((w) => ({ ...w, state: warrantyState(w, today), daysLeft: Math.max(0, daysPast(today, w.end)) }))
    .sort((a, b) => a.end.localeCompare(b.end))
  const handoffDone = handoff.items.filter((i) => i.done).length
  return {
    handoff,
    hypercare: {
      state,
      daysLeft: handoff.hypercareEnd && state !== 'Ended' ? Math.max(0, daysPast(today, handoff.hypercareEnd)) : null,
      percentUsed: state === 'Active' ? Math.round((used / span) * 100) : state === 'Ended' ? 100 : 0,
    },
    warranties,
    tickets: db.serviceTickets
      .filter((t) => t.projectId === projectId)
      .sort((a, b) => Number(a.status === 'Resolved') - Number(b.status === 'Resolved') || b.openedAt.localeCompare(a.openedAt))
      .map((t) => ({ ...t, assignee: person(t.assigneeId) })),
    serviceLead: person(handoff.serviceLeadId),
    handoffDone,
    systems: [...new Set([...warranties.map((w) => w.system), ...db.lookups.filter((l) => l.list === 'system').map((l) => l.value)])],
    canAccept:
      !handoff.acceptedAt &&
      handoffDone === handoff.items.length &&
      !!me &&
      (me.id === handoff.serviceLeadId || db.users.find((u) => u.id === me.id)?.appRole === 'admin'),
  }
}

export async function getServiceView(projectId: Id): Promise<ServiceView> {
  await latency()
  const db = read()
  return buildServiceView(db, projectId, todayISO(), db.users.find((u) => u.id === requireCurrentUser().id) ?? null)
}

function ensureHandoff(db: DemoDatabase, projectId: Id): ServiceHandoff {
  let h = db.serviceHandoffs.find((x) => x.projectId === projectId)
  if (!h) {
    h = newHandoff(projectId)
    db.serviceHandoffs.push(h)
  }
  return h
}

/**
 * Mock of reading the hypercare window from the D365 project. D365 holds a
 * hypercare end date; we treat substantial completion as the start.
 */
export async function syncHypercareFromD365(projectId: Id): Promise<ServiceHandoff> {
  await latency()
  requireCurrentUser()
  return write((db) => {
    const p = db.projects.find((x) => x.id === projectId)
    if (!p) throw new Error('Project not found')
    const h = ensureHandoff(db, projectId)
    h.hypercareStart = p.substantialCompletion
    h.hypercareEnd = shiftISO(p.substantialCompletion, 90)
    h.d365SyncedAt = now().toISOString()
    return h
  })
}

export async function setHandoffItem(projectId: Id, key: string, done: boolean): Promise<void> {
  await latency()
  const me = requireCurrentUser()
  write((db) => {
    const h = ensureHandoff(db, projectId)
    if (h.acceptedAt) throw new Error('Service already accepted this handoff')
    const item = h.items.find((i) => i.key === key)
    if (!item) throw new Error('Unknown checklist item')
    const at = now().toISOString()
    db.activity.push({
      id: newId('a'),
      entity: 'service',
      entityId: projectId,
      projectId,
      actorId: me.id,
      action: 'updated',
      field: `handoff:${key}`,
      oldValue: String(item.done),
      newValue: String(done),
      at,
    })
    Object.assign(item, { done, doneById: done ? me.id : null, doneAt: done ? at : null })
  })
}

export async function setServiceLead(projectId: Id, userId: Id): Promise<void> {
  await latency()
  const me = requireCurrentUser()
  write((db) => {
    const h = ensureHandoff(db, projectId)
    h.serviceLeadId = userId
    const p = db.projects.find((x) => x.id === projectId)
    notify(db, {
      event: 'service.handoff',
      recipientIds: [userId],
      actorId: me.id,
      title: `${p?.code} is coming to service`,
      body: `${me.name} named you service lead for ${p?.name}. Review the handoff checklist and accept it when it is complete.`,
      link: `/projects/${projectRefOf(projectId)}/service`,
      projectId,
    })
  })
}

export async function acceptServiceHandoff(projectId: Id): Promise<void> {
  await latency()
  const me = requireCurrentUser()
  write((db) => {
    const h = ensureHandoff(db, projectId)
    if (h.items.some((i) => !i.done)) throw new Error('Finish the handoff checklist first')
    const at = now().toISOString()
    h.acceptedById = me.id
    h.acceptedAt = at
    const p = db.projects.find((x) => x.id === projectId)
    db.activity.push({ id: newId('a'), entity: 'service', entityId: projectId, projectId, actorId: me.id, action: 'accepted', at })
    notify(db, {
      event: 'service.handoff',
      recipientIds: [p?.pmId ?? ''],
      actorId: me.id,
      title: `Service accepted ${p?.code}`,
      body: `${me.name} accepted the service handoff for ${p?.name}. Hypercare runs to ${h.hypercareEnd ?? 'the date in D365'}.`,
      link: `/projects/${projectRefOf(projectId)}/service`,
      projectId,
      at,
    })
  })
}

export interface TicketInput {
  title: string
  system: string
  priority: IssuePriority
  reportedBy: string
  assigneeId: Id | null
  scheduledFor: string | null
}

export async function createServiceTicket(projectId: Id, input: TicketInput): Promise<ServiceTicket> {
  await latency()
  const me = requireCurrentUser()
  if (!input.title.trim()) throw new Error('Describe the problem')
  return write((db) => {
    const today = todayISO()
    const seq = db.serviceTickets.length + 4100
    const h = db.serviceHandoffs.find((x) => x.projectId === projectId)
    const t: ServiceTicket = {
      id: newId('svc'),
      projectId,
      number: `SVC-${seq}`,
      ...input,
      title: input.title.trim(),
      status: input.scheduledFor ? 'Scheduled' : 'Open',
      inWarranty: isCovered(db, projectId, input.system, today),
      openedAt: now().toISOString(),
      resolvedAt: null,
    }
    db.serviceTickets.push(t)
    const p = db.projects.find((x) => x.id === projectId)
    // During hypercare the project PM hears about every ticket
    const inHypercare = h ? hypercareState(h, today) === 'Active' : false
    notify(db, {
      event: 'service.ticket',
      recipientIds: [t.assigneeId ?? '', ...(inHypercare ? [p?.pmId ?? ''] : []), h?.serviceLeadId ?? ''],
      actorId: me.id,
      title: `${t.number} on ${p?.code}: ${t.title}`,
      body: `${t.system}, ${t.priority}. ${t.inWarranty ? 'In warranty.' : 'Not covered, billable.'}${inHypercare ? ' Project is in hypercare.' : ''}`,
      link: `/projects/${projectRefOf(projectId)}/service`,
      projectId,
    })
    return t
  })
}

export async function setTicketStatus(id: Id, status: ServiceTicketStatus): Promise<void> {
  await latency()
  requireCurrentUser()
  write((db) => {
    const t = db.serviceTickets.find((x) => x.id === id)
    if (!t) throw new Error('Ticket not found')
    t.status = status
    t.resolvedAt = status === 'Resolved' ? now().toISOString() : null
  })
}
