import { daysPast, todayISO } from '@/lib/dates'
import { latency, newId, read, write } from '../store'
import type {
  DemoDatabase,
  HealthStatus,
  Id,
  MilestoneState,
  PartyRef,
  PortalAudience,
  PortalResourceKind,
  ProjectStage,
  Rfi,
  ServiceTicketStatus,
  SubmittalStatus,
  User,
  WarrantyCoverage,
} from '../types'
import { notify } from './notify'
import { issueNumber } from './issues'
import { currentApproval, isExternalUser, portalAudience, portalItemLink, projectFor, requireClient, requireExternal, requireInternal } from './portal'
import { isTaskComplete, PHASE_LABEL } from './projectSchedule'
import { respondToRfi, rfiNumber } from './rfis'
import { isCovered, warrantyState } from './service'
import { milestoneState } from './statusReports'
import { submittalNumber } from './submittals'
import { partyName, userRef } from './workflow'
import { projectRefOf } from '@/lib/projectRef'

/**
 * The client portal's project hub: everything an owner wants in one place,
 * built from the same records the Div team works in. Each function checks
 * access through projectFor, and maps records to a client safe view so costs,
 * internal notes and other projects never reach the portal. Contractors get a
 * narrower slice (schedule, site activity, messages); client only sections
 * call requireClient.
 */

const nowIso = () => new Date().toISOString()

/** Who on the owner's side a party is. True for client users and for contacts at the client org. */
function isOwnerParty(db: DemoDatabase, projectId: Id, ref: PartyRef | null): boolean {
  if (!ref) return false
  const project = db.projects.find((p) => p.id === projectId)
  if (!project) return false
  if (ref.kind === 'user') return db.users.find((u) => u.id === ref.id)?.orgId === project.clientOrgId
  const org = db.organizations.find((o) => o.id === project.clientOrgId)
  return db.contacts.find((c) => c.id === ref.id)?.company === org?.name
}

// ---------- Waiting on you ----------

export type WaitingKind = 'signOff' | 'changeOrder' | 'rfi' | 'invite' | 'closeout'

export interface WaitingItem {
  kind: WaitingKind
  id: Id
  ref: string
  title: string
  ask: string
  since: string
  dueDate: string | null
  link: string
}

/** Everything that needs a decision or answer from the owner, oldest first. */
export function buildWaiting(db: DemoDatabase, projectId: Id): WaitingItem[] {
  const out: WaitingItem[] = []
  db.issues
    .filter((i) => i.projectId === projectId && i.clientVisible)
    .forEach((i) => {
      const a = currentApproval(db, i.id)
      if (a?.status === 'requested')
        out.push({ kind: 'signOff', id: i.id, ref: issueNumber(i.seq), title: i.title, ask: a.requestNote, since: a.requestedAt, dueDate: i.dueDate, link: portalItemLink(i) })
    })
  db.changeOrders
    .filter((c) => c.projectId === projectId && c.status === 'sent')
    .forEach((c) =>
      out.push({
        kind: 'changeOrder',
        id: c.id,
        ref: c.number,
        title: c.title,
        ask: 'Review the scope and price, then sign or decline.',
        since: c.sentAt ?? c.updatedAt,
        dueDate: null,
        link: `/portal/projects/${projectRefOf(projectId)}/change-orders/${c.id}`,
      }),
    )
  db.rfis
    .filter((r) => r.projectId === projectId && r.clientVisible && r.status === 'Open' && isOwnerParty(db, projectId, r.ballInCourt))
    .forEach((r) =>
      out.push({
        kind: 'rfi',
        id: r.id,
        ref: rfiNumber(r.seq),
        title: r.subject,
        ask: r.question,
        since: r.sentAt ?? r.createdAt,
        dueDate: r.dueDate,
        link: `/portal/projects/${projectRefOf(projectId)}?tab=decisions#${r.id}`,
      }),
    )
  // Closeout signatures the PM asked the owner for
  const closeout = db.closeouts?.find((c) => c.projectId === projectId && !c.closedAt)
  if (closeout) {
    const link = `/portal/projects/${projectRefOf(projectId)}?tab=closeout`
    closeout.training
      .filter((t) => t.signature.requestedAt && !t.signature.signedAt)
      .forEach((t) =>
        out.push({ kind: 'closeout', id: t.id, ref: 'Training', title: t.title, ask: 'Sign that your team received this training.', since: t.signature.requestedAt!, dueDate: null, link }),
      )
    const fa = closeout.finalAcceptance
    if (fa.requestedAt && !fa.signedAt)
      out.push({ kind: 'closeout', id: `${projectId}-final`, ref: 'Final', title: 'Final acceptance of the systems', ask: 'Accept the installed systems. Open punch items stay on the list.', since: fa.requestedAt, dueDate: null, link })
  }
  return out.sort((a, b) => a.since.localeCompare(b.since))
}

// ---------- Overview ----------

export interface PortalMilestone {
  id: Id
  name: string
  start: string
  target: string
  percentComplete: number
  state: MilestoneState
  /** Days later than the approved plan, 0 when on plan */
  slipDays: number
}

export interface PortalLookahead {
  id: Id
  name: string
  phase: string
  start: string
  finish: string
  percentComplete: number
  isMilestone: boolean
}

export interface PortalSchedule {
  percentComplete: number
  health: HealthStatus | null
  milestones: PortalMilestone[]
  /** Work in the next three weeks, and anything running now */
  lookahead: PortalLookahead[]
  phases: { phase: ProjectStage; label: string; start: string; finish: string; percentComplete: number }[]
}

const between = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000)

export function buildPortalSchedule(db: DemoDatabase, projectId: Id, today = todayISO()): PortalSchedule {
  const milestones = db.milestones
    .filter((m) => m.projectId === projectId)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((m) => ({
      id: m.id,
      name: m.name,
      start: m.start,
      target: m.target,
      percentComplete: m.percentComplete,
      state: milestoneState(m, today),
      slipDays: m.baselineTarget ? Math.max(0, between(m.baselineTarget, m.target)) : 0,
    }))
  const tasks = db.scheduleTasks.filter((t) => t.projectId === projectId)
  const horizon = new Date(Date.parse(today) + 21 * 86_400_000).toISOString().slice(0, 10)
  const lookahead = tasks
    .filter((t) => !isTaskComplete(t) && t.start <= horizon && t.finish >= today)
    .sort((a, b) => a.start.localeCompare(b.start) || a.sortOrder - b.sortOrder)
    .map((t) => ({ id: t.id, name: t.name, phase: PHASE_LABEL[t.phase], start: t.start, finish: t.finish, percentComplete: t.percentComplete, isMilestone: t.kind === 'milestone' }))
  const phases = (['engineering', 'procurement', 'install', 'commissioning', 'closeout'] as ProjectStage[])
    .map((phase) => {
      const ts = tasks.filter((t) => t.phase === phase)
      if (!ts.length) return null
      const weight = ts.reduce((s, t) => s + Math.max(1, between(t.start, t.finish)), 0)
      const done = ts.reduce((s, t) => s + Math.max(1, between(t.start, t.finish)) * t.percentComplete, 0)
      return {
        phase,
        label: PHASE_LABEL[phase],
        start: ts.reduce((m, t) => (t.start < m ? t.start : m), ts[0].start),
        finish: ts.reduce((m, t) => (t.finish > m ? t.finish : m), ts[0].finish),
        percentComplete: Math.round(done / weight),
      }
    })
    .filter((p): p is NonNullable<typeof p> => !!p)
  const weight = milestones.reduce((s, m) => s + Math.max(1, between(m.start, m.target)), 0)
  const percentComplete = weight ? Math.round(milestones.reduce((s, m) => s + Math.max(1, between(m.start, m.target)) * m.percentComplete, 0) / weight) : 0
  const report = db.statusReports.filter((r) => r.projectId === projectId && r.status === 'published').sort((a, b) => b.weekOf.localeCompare(a.weekOf))[0]
  return { percentComplete, health: report?.health.schedule ?? null, milestones, lookahead, phases }
}

export interface PortalOverview {
  audience: PortalAudience
  waiting: WaitingItem[]
  schedule: PortalSchedule
  latestReport: PortalReport | null
  recentPhotos: PortalPhoto[]
  lastSiteDay: { date: string; crew: number; work: string[] } | null
  team: PortalTeamMember[]
}

export interface PortalTeamMember {
  name: string
  role: string
  email: string
  phone: string | null
  avatarColor: string
}

const TEAM_ROLES: { key: 'pmId' | 'coordinatorId' | 'accountExecId'; label: string }[] = [
  { key: 'pmId', label: 'Project manager' },
  { key: 'coordinatorId', label: 'Project coordinator' },
  { key: 'accountExecId', label: 'Account executive' },
]

/** The Div people a client deals with: PM, coordinator, account exec, site lead and lead engineer. */
export function portalTeam(db: DemoDatabase, projectId: Id): PortalTeamMember[] {
  const p = db.projects.find((x) => x.id === projectId)!
  const user = (id: Id | null | undefined) => (id ? db.users.find((u) => u.id === id) : undefined)
  const out: PortalTeamMember[] = []
  const add = (u: User | undefined, role: string) => {
    if (u && !out.some((m) => m.email === u.email)) out.push({ name: u.name, role, email: u.email, phone: u.phone ?? null, avatarColor: u.avatarColor })
  }
  TEAM_ROLES.forEach((r) => add(user(p[r.key] as Id | undefined), r.label))
  const member = (role: string) => db.projectMembers.find((m) => m.projectId === projectId && m.role === role)?.userId
  add(user(member('lead')), 'Site lead')
  add(user(member('de')), 'Design engineer')
  return out
}

export async function getPortalOverview(projectId: Id): Promise<PortalOverview> {
  await latency()
  const db = read()
  const me = requireExternal(db)
  projectFor(db, me, projectId)
  const audience = portalAudience(me, db) ?? 'client'
  const updates = buildSiteUpdates(db, projectId)
  const last = updates.days[0]
  return {
    audience,
    waiting: audience === 'client' ? buildWaiting(db, projectId) : [],
    schedule: buildPortalSchedule(db, projectId),
    latestReport: audience === 'client' ? (updates.reports[0] ?? null) : null,
    recentPhotos: updates.days.flatMap((d) => d.photos).slice(0, 6),
    lastSiteDay: last ? { date: last.date, crew: last.crew, work: last.work.map((w) => `${w.area}: ${w.description}`) } : null,
    team: portalTeam(db, projectId),
  }
}

export async function getPortalSchedule(projectId: Id): Promise<PortalSchedule> {
  await latency()
  const db = read()
  projectFor(db, requireExternal(db), projectId)
  return buildPortalSchedule(db, projectId)
}

// ---------- Site updates: daily logs and weekly reports ----------

export interface PortalPhoto {
  id: Id
  url: string
  caption: string
  date: string
}

export interface PortalSiteDay {
  id: Id
  date: string
  crew: number
  hours: number
  work: { area: string; description: string }[]
  deliveries: string[]
  photos: PortalPhoto[]
}

export interface PortalReport {
  id: Id
  weekOf: string
  overall: HealthStatus
  summary: string
  completed: string[]
  lookingAhead: string[]
  needFromClient: string[]
  publishedAt: string | null
}

/**
 * What happened on site, from signed daily logs only. Delays, safety and
 * internal notes stay with the team; the owner sees work, crew size, deliveries
 * and photos.
 */
export function buildSiteUpdates(db: DemoDatabase, projectId: Id): { days: PortalSiteDay[]; reports: PortalReport[] } {
  const days = db.siteLogs
    .filter((l) => l.projectId === projectId && l.status === 'signed')
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((l) => ({
      id: l.id,
      date: l.date,
      crew: l.crew.length,
      hours: l.crew.reduce((s, c) => s + (Number.isFinite(c.hours) ? c.hours : 0), 0),
      work: l.work.map((w) => ({ area: w.area, description: w.description })),
      deliveries: l.deliveries.map((d) => d.description).filter(Boolean),
      photos: l.photos.map((p) => ({ id: p.id, url: p.url, caption: p.caption || p.name, date: l.date })),
    }))
  const reports = db.statusReports
    .filter((r) => r.projectId === projectId && r.status === 'published')
    .sort((a, b) => b.weekOf.localeCompare(a.weekOf))
    .map((r) => ({
      id: r.id,
      weekOf: r.weekOf,
      overall: r.health.overall,
      summary: r.narrative.summary,
      completed: r.narrative.completed,
      lookingAhead: r.narrative.lookingAhead,
      needFromClient: r.narrative.needFromClient,
      publishedAt: r.publishedAt,
    }))
  return { days, reports }
}

export async function getPortalSiteUpdates(projectId: Id): Promise<{ days: PortalSiteDay[]; reports: PortalReport[] }> {
  await latency()
  const db = read()
  const me = requireExternal(db)
  projectFor(db, me, projectId)
  const all = buildSiteUpdates(db, projectId)
  // Weekly reports are written for the owner
  return portalAudience(me, db) === 'client' ? all : { days: all.days, reports: [] }
}

// ---------- Decisions: RFIs and submittals ----------

export interface PortalRfi {
  id: Id
  number: string
  subject: string
  question: string
  proposal: string
  status: Rfi['status']
  /** The owner's side is holding the ball */
  waitingOnYou: boolean
  ballInCourtName: string
  dueDate: string | null
  daysPastDue: number
  answer: { body: string; byName: string; at: string } | null
}

export interface PortalSubmittal {
  id: Id
  number: string
  title: string
  status: SubmittalStatus
  reviewerName: string
  action: string | null
  requiredOnSite: string | null
}

export function buildPortalDecisions(db: DemoDatabase, projectId: Id, today = todayISO()) {
  const rfis: PortalRfi[] = db.rfis
    .filter((r) => r.projectId === projectId && r.clientVisible && r.status !== 'Draft' && r.status !== 'Void')
    .sort((a, b) => b.seq - a.seq)
    .map((r) => {
      const answer = db.workflowMessages
        .filter((m) => m.itemKind === 'rfi' && m.itemId === r.id && m.kind === 'answer')
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
      const waitingOnYou = r.status === 'Open' && isOwnerParty(db, projectId, r.ballInCourt)
      return {
        id: r.id,
        number: rfiNumber(r.seq),
        subject: r.subject,
        question: r.question,
        proposal: r.proposal,
        status: r.status,
        waitingOnYou,
        ballInCourtName: partyName(db, r.ballInCourt),
        dueDate: r.dueDate,
        daysPastDue: r.status === 'Open' && r.dueDate ? Math.max(0, daysPast(r.dueDate, today)) : 0,
        answer: answer ? { body: answer.body, byName: partyName(db, answer.author), at: answer.createdAt } : null,
      }
    })
    .sort((a, b) => Number(b.waitingOnYou) - Number(a.waitingOnYou))
  const submittals: PortalSubmittal[] = db.submittals
    .filter((s) => s.projectId === projectId && s.status !== 'Draft')
    .sort((a, b) => a.seq - b.seq)
    .map((s) => ({
      id: s.id,
      number: submittalNumber(s.seq),
      title: s.title,
      status: s.status,
      reviewerName: partyName(db, s.reviewer),
      action: s.action,
      requiredOnSite: s.requiredOnSite,
    }))
  return { rfis, submittals }
}

export async function getPortalDecisions(projectId: Id) {
  await latency()
  const db = read()
  projectFor(db, requireClient(db), projectId)
  return buildPortalDecisions(db, projectId)
}

/** The owner answers an RFI that is waiting on them. It goes back to the Div author, as an official answer. */
export async function answerPortalRfi(rfiId: Id, body: string): Promise<void> {
  await latency()
  if (!body.trim()) throw new Error('Write your answer first')
  const db = read()
  const me = requireClient(db)
  const rfi = db.rfis.find((r) => r.id === rfiId)
  if (!rfi || !rfi.clientVisible) throw new Error('RFI not found')
  projectFor(db, me, rfi.projectId)
  if (rfi.status !== 'Open' || !isOwnerParty(db, rfi.projectId, rfi.ballInCourt)) throw new Error('This RFI is not waiting on you')
  await respondToRfi(rfiId, { body: body.trim(), official: true, author: userRef(me) })
}

// ---------- Messages with the team ----------

export interface PortalThreadMessage {
  id: Id
  authorName: string
  authorTitle: string
  authorColor: string
  side: 'client' | 'diversified'
  body: string
  createdAt: string
  mine: boolean
}

function messageViews(db: DemoDatabase, projectId: Id, me: User): PortalThreadMessage[] {
  const now = nowIso()
  return db.portalMessages
    .filter((m) => m.projectId === projectId && m.createdAt <= now)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((m) => {
      const u = db.users.find((x) => x.id === m.authorId)
      return {
        id: m.id,
        authorName: u?.name ?? 'Unknown',
        authorTitle: u?.title ?? '',
        authorColor: u?.avatarColor ?? '#0762C8',
        side: u && isExternalUser(u, db) ? 'client' : 'diversified',
        body: m.body,
        createdAt: m.createdAt,
        mine: m.authorId === me.id,
      }
    })
}

/** The project conversation. Open to the client, contractors on the project, and the Div team. */
export async function listPortalMessages(projectId: Id): Promise<PortalThreadMessage[]> {
  await latency()
  const db = read()
  const me = requireExternal(db)
  projectFor(db, me, projectId)
  return messageViews(db, projectId, me)
}

/** Staff side of the same conversation, on the project's Client portal tab. */
export async function listClientMessagesForTeam(projectId: Id): Promise<PortalThreadMessage[]> {
  await latency()
  const db = read()
  const me = requireInternal(db)
  return messageViews(db, projectId, me)
}

/** Post to the project conversation. The other side hears about it; never the author. */
export async function sendPortalMessage(projectId: Id, body: string): Promise<void> {
  await latency()
  const text = body.trim()
  if (!text) throw new Error('Write a message first')
  write((db) => {
    const me = db.users.find((u) => u.id === requireExternalOrInternal(db).id)!
    const external = isExternalUser(me, db)
    if (external) projectFor(db, me, projectId)
    const project = db.projects.find((p) => p.id === projectId)
    if (!project) throw new Error('Project not found')
    const at = nowIso()
    db.portalMessages.push({ id: newId('pm'), projectId, authorId: me.id, body: text, createdAt: at })
    const outside = db.projectMembers.filter((m) => m.projectId === projectId && (m.role === 'client' || m.role === 'contractor')).map((m) => m.userId)
    notify(db, {
      event: 'portal.message',
      recipientIds: external ? [project.pmId, project.coordinatorId ?? ''] : outside,
      actorId: me.id,
      title: external ? `${me.name} wrote on ${project.name}` : `${me.name} from Diversified wrote on ${project.name}`,
      body: text,
      link: external ? `/projects/${projectRefOf(projectId)}/client` : `/portal/projects/${projectRefOf(projectId)}?tab=messages`,
      projectId,
      at,
    })
  })
}

function requireExternalOrInternal(db: DemoDatabase): User {
  try {
    return requireExternal(db)
  } catch {
    return requireInternal(db)
  }
}

// ---------- Training and turnover library ----------

export interface PortalResourceView {
  id: Id
  kind: PortalResourceKind
  title: string
  system: string
  length: number
  sharedAt: string | null
  description: string
}

export async function listPortalResources(projectId: Id): Promise<PortalResourceView[]> {
  await latency()
  const db = read()
  projectFor(db, requireClient(db), projectId)
  return db.portalResources
    .filter((r) => r.projectId === projectId)
    .sort((a, b) => (a.sharedAt ? 0 : 1) - (b.sharedAt ? 0 : 1) || a.system.localeCompare(b.system) || a.title.localeCompare(b.title))
    .map(({ projectId: _p, ...r }) => r)
}

// ---------- Warranty and service ----------

export interface PortalService {
  warranties: { id: Id; system: string; coverage: WarrantyCoverage; provider: string; start: string; end: string; state: string; terms: string }[]
  tickets: { id: Id; number: string; title: string; system: string; status: ServiceTicketStatus; openedAt: string; scheduledFor: string | null; resolvedAt: string | null; inWarranty: boolean }[]
  systems: string[]
  serviceLine: { phone: string; email: string; hours: string }
}

/** The Div service desk. Fictional numbers for the demo. */
export const SERVICE_LINE = { phone: '(800) 555-0142', email: 'service@onediversified.example', hours: 'Around the clock for system down, 7 AM to 7 PM ET for everything else' }

export async function getPortalService(projectId: Id): Promise<PortalService> {
  await latency()
  const db = read()
  projectFor(db, requireClient(db), projectId)
  const today = todayISO()
  const systems = [...new Set(db.issues.filter((i) => i.projectId === projectId && i.system).map((i) => i.system))].sort()
  return {
    warranties: db.warranties
      .filter((w) => w.projectId === projectId)
      .map((w) => ({ id: w.id, system: w.system, coverage: w.coverage, provider: w.provider, start: w.start, end: w.end, state: warrantyState(w, today), terms: w.terms })),
    tickets: db.serviceTickets
      .filter((t) => t.projectId === projectId)
      .sort((a, b) => b.openedAt.localeCompare(a.openedAt))
      .map((t) => ({ id: t.id, number: t.number, title: t.title, system: t.system, status: t.status, openedAt: t.openedAt, scheduledFor: t.scheduledFor, resolvedAt: t.resolvedAt, inWarranty: t.inWarranty })),
    systems,
    serviceLine: SERVICE_LINE,
  }
}

export interface PortalServiceRequest {
  title: string
  system: string
  details: string
  /** System down on a service day goes to the on call tech */
  urgent: boolean
}

/** The owner reports a problem. It becomes a service ticket and the PM and service lead hear about it. */
export async function requestPortalService(projectId: Id, input: PortalServiceRequest): Promise<{ number: string }> {
  await latency()
  if (!input.title.trim()) throw new Error('Tell us what is not working')
  return write((db) => {
    const me = requireClient(db)
    const project = projectFor(db, me, projectId)
    const today = todayISO()
    const handoff = db.serviceHandoffs.find((h) => h.projectId === projectId)
    const number = `SVC-${Math.max(4100, ...db.serviceTickets.map((t) => Number(t.number.replace(/\D/g, '')) || 0)) + 1}`
    const system = input.system || 'Not sure'
    db.serviceTickets.push({
      id: newId('svc'),
      projectId,
      number,
      title: input.details.trim() ? `${input.title.trim()}. ${input.details.trim()}` : input.title.trim(),
      system,
      priority: input.urgent ? 'Critical' : 'Medium',
      status: 'Open',
      reportedBy: `${me.name} (portal)`,
      assigneeId: null,
      inWarranty: isCovered(db, projectId, system, today),
      openedAt: nowIso(),
      scheduledFor: null,
      resolvedAt: null,
    })
    notify(db, {
      event: 'portal.serviceRequested',
      recipientIds: [project.pmId, handoff?.serviceLeadId ?? ''],
      actorId: me.id,
      title: `${input.urgent ? 'Urgent: ' : ''}${me.name} reported a problem at ${project.name}`,
      body: `${number}, ${system}: ${input.title.trim()}`,
      link: `/projects/${projectRefOf(projectId)}/service`,
      projectId,
    })
    return { number }
  })
}

// ---------- People ----------

export interface PortalPeople {
  team: PortalTeamMember[]
  /** People from the owner's side with a login, and colleagues invited or asked for */
  yourSide: { name: string; title: string; email: string; avatarColor: string; status: 'active' | 'invited' | 'requested' }[]
  /** Outside firms on the project with portal access */
  contractors: { name: string; company: string }[]
  canRequest: boolean
}

export async function getPortalPeople(projectId: Id): Promise<PortalPeople> {
  await latency()
  const db = read()
  const me = requireExternal(db)
  projectFor(db, me, projectId)
  const audience = portalAudience(me, db)
  const role = audience === 'client' ? 'client' : 'contractor'
  const members = db.projectMembers
    .filter((m) => m.projectId === projectId && m.role === role)
    .map((m) => db.users.find((u) => u.id === m.userId))
    .filter((u): u is User => !!u && (audience === 'client' || u.orgId === me.orgId))
  const now = nowIso()
  const invited = db.portalInvites.filter(
    (i) =>
      i.projectIds.includes(projectId) &&
      i.audience === audience &&
      (i.status === 'requested' || (i.status === 'pending' && i.expiresAt >= now)) &&
      (audience === 'client' || i.orgId === me.orgId),
  )
  return {
    team: portalTeam(db, projectId),
    yourSide: [
      ...members.map((u) => ({ name: u.name, title: u.title, email: u.email, avatarColor: u.avatarColor, status: 'active' as const })),
      ...invited.map((i) => ({ name: i.name, title: i.company, email: i.email, avatarColor: '#4A5578', status: i.status === 'requested' ? ('requested' as const) : ('invited' as const) })),
    ],
    contractors:
      audience === 'client'
        ? db.projectMembers
            .filter((m) => m.projectId === projectId && m.role === 'contractor')
            .map((m) => db.users.find((u) => u.id === m.userId))
            .filter((u): u is User => !!u)
            .map((u) => ({ name: u.name, company: db.organizations.find((o) => o.id === u.orgId)?.name ?? '' }))
        : [],
    canRequest: audience === 'client',
  }
}
