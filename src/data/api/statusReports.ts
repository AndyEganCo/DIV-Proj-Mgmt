import { daysPast, now, shiftISO, todayISO } from '@/lib/dates'
import { isBeta } from '@/lib/edition'
import { latency, newId, read, write } from '../store'
import type {
  BillingContractStatus,
  DemoDatabase,
  HealthStatus,
  Id,
  KeyRole,
  Milestone,
  MilestoneState,
  PaymentStatus,
  Project,
  ProjectStage,
  ReportMilestone,
  StatusHealth,
  StatusNarrative,
  StatusReport,
  StatusReportSnapshot,
} from '../types'
import { isClosed, issueNumber } from './issues'
import { notify } from './notify'
import { milestoneSlipDays, projectScheduleSummary } from './projectSchedule'
import { isRfiOpen, rfiDaysPastDue, rfiLink, rfiNumber } from './rfis'
import { orderRisk, submittalNumber } from './submittals'
import { partyName } from './workflow'
import { weekStartOf } from './scheduling'
import { siteActivityFor, siteLogSuggestions } from './siteLogs'
import { getCurrentUser, getCurrentUserId, requireCurrentUser } from './session'
import { canEditProjectIn } from './projects'
import { projectRefOf } from '@/lib/projectRef'

/**
 * Project status reports. Replaces the weekly PDF PMs build by hand: the PM
 * writes the narrative and sets health, everything else (team, phase,
 * schedule, client action items, financial log, contacts) comes from project
 * data. Publishing freezes a snapshot so history shows what was sent.
 */

// ---------- Vocabulary ----------

/** The five client facing phases on the report's journey strip */
export const CLIENT_PHASES = [
  { name: 'Project development', detail: 'Discovery and programming' },
  { name: 'Project engineering', detail: 'Design and documentation' },
  { name: 'Project installation', detail: 'Procurement and build' },
  { name: 'System turn on', detail: 'Commissioning and training' },
  { name: 'Ongoing support', detail: 'Post launch care' },
] as const

/** Internal stage to client phase */
export const STAGE_PHASE: Record<ProjectStage, number> = {
  handoff: 0,
  engineering: 1,
  procurement: 2,
  install: 2,
  commissioning: 3,
  closeout: 3,
}

export const KEY_ROLES: KeyRole[] = ['leadership', 'techOps', 'accountExec', 'pm', 'coordinator', 'designEngineer', 'siteLead']
export const KEY_ROLE_LABEL: Record<KeyRole, string> = {
  leadership: 'Leadership',
  techOps: 'Technical operations',
  accountExec: 'Account executive',
  pm: 'Project manager',
  coordinator: 'Coordinator',
  designEngineer: 'Design engineer',
  siteLead: 'Site lead',
}
/** People listed in the report's contact block */
export const CONTACT_ROLES: KeyRole[] = ['accountExec', 'pm', 'coordinator']

// ---------- Pure helpers ----------

export function milestoneState(m: Pick<Milestone, 'start' | 'target' | 'percentComplete' | 'baselineTarget'>, today: string = todayISO()): MilestoneState {
  if (m.percentComplete >= 100) return 'Complete'
  if (m.target < today) return 'Behind'
  // Forecast past the approved baseline
  if (m.baselineTarget && m.target > m.baselineTarget) return 'Behind'
  if (m.start <= today) return 'In progress'
  return 'Not started'
}

export function paymentStatus(invoiced: number, paid: number): PaymentStatus {
  if (invoiced <= 0) return 'Not invoiced'
  if (paid >= invoiced) return 'Paid'
  if (paid > 0) return 'Partly paid'
  return 'Invoiced'
}

/** Rounds to cents so sums of currency read right */
const cents = (n: number) => Math.round(n * 100) / 100

export function financialTotals(originalContract: number, lines: { invoiced: number; paid: number }[], coValues: number[]) {
  const contract = cents(originalContract + coValues.reduce((a, b) => a + b, 0))
  const invoiced = cents(lines.reduce((a, l) => a + l.invoiced, 0))
  const paid = cents(lines.reduce((a, l) => a + l.paid, 0))
  return { contract, invoiced, paid, remaining: cents(contract - invoiced) }
}

/** Monday of the week a report covers */
export const reportWeekOf = (date: string = todayISO()) => weekStartOf(date)

export const emptyNarrative = (): StatusNarrative => ({ summary: '', completed: [], lookingAhead: [], risks: [], needFromClient: [] })

/** A new draft starts from last week's health, with schedule health from the project schedule when there is one */
export function draftHealth(last: StatusHealth | undefined, scheduleHealth: HealthStatus | undefined): StatusHealth {
  const schedule = scheduleHealth ?? last?.schedule ?? 'On track'
  const budget = last?.budget ?? 'On track'
  return { overall: worstHealth({ schedule, budget }), schedule, budget }
}

/** The worst of the three health values */
export function worstHealth(h: Omit<StatusHealth, 'overall'>): HealthStatus {
  const rank: HealthStatus[] = ['On track', 'Needs attention', 'At risk']
  return rank[Math.max(rank.indexOf(h.schedule), rank.indexOf(h.budget))]
}

// ---------- Building the generated sections ----------

function keyTeam(db: DemoDatabase, project: Project): StatusReportSnapshot['team'] {
  const members = db.projectMembers.filter((m) => m.projectId === project.id)
  const ids: Record<KeyRole, Id | null | undefined> = {
    leadership: project.leadershipId,
    techOps: project.techOpsId,
    accountExec: project.accountExecId,
    pm: project.pmId,
    coordinator: project.coordinatorId,
    designEngineer: members.find((m) => m.role === 'de')?.userId,
    siteLead: members.find((m) => m.role === 'lead')?.userId,
  }
  return KEY_ROLES.flatMap((role) => {
    const u = ids[role] ? db.users.find((x) => x.id === ids[role]) : undefined
    return u ? [{ role, userId: u.id, name: u.name, title: u.title, email: u.email, phone: u.phone ?? '' }] : []
  })
}

function phaseEstCompletion(milestones: Milestone[], phase: number): string | null {
  // The milestone that closes each phase, by its place in the standard schedule
  const closing = [0, 0, 2, 4, 5][phase]
  const sorted = [...milestones].sort((a, b) => a.sortOrder - b.sortOrder)
  if (phase === 0) return sorted[0]?.start ?? null
  return sorted[closing]?.target ?? sorted.at(-1)?.target ?? null
}

function financials(db: DemoDatabase, project: Project): StatusReportSnapshot['financials'] {
  const original = project.contractValue ?? 0
  const lines = db.billingLines.filter((l) => l.projectId === project.id).sort((a, b) => a.sortOrder - b.sortOrder)
  const coValues: number[] = []
  const rows = lines.map((l) => {
    let value = cents((original * (l.percentOfContract ?? 0)) / 100)
    let contractStatus: BillingContractStatus = l.contractStatus
    let label = l.label
    if (l.kind === 'changeOrder' && l.documentId) {
      const doc = db.documents.find((d) => d.id === l.documentId)
      const rev = db.revisions.find((r) => r.id === doc?.currentRevisionId)
      value = rev?.value ?? 0
      contractStatus = rev?.purpose === 'Signed' ? 'Executed' : 'Pending'
      label = doc ? `${doc.number} ${doc.title}` : label
      coValues.push(value)
    }
    return { label, value, contractStatus, invoiced: l.invoiced, paid: l.paid, payment: paymentStatus(l.invoiced, l.paid) }
  })
  return { originalContract: original, executedDate: project.contractExecutedDate ?? null, lines: rows, totals: financialTotals(original, rows, coValues) }
}

function actionItems(db: DemoDatabase, projectId: Id, today: string): StatusReportSnapshot['actionItems'] {
  const name = (id: Id | null) => (id ? (db.users.find((u) => u.id === id)?.name ?? db.contacts.find((c) => c.id === id)?.name ?? '') : '')
  const issues: StatusReportSnapshot['actionItems'] = db.issues
    .filter((i) => i.projectId === projectId && i.clientVisible && !isClosed(i.status))
    .map((i) => {
      // An item waiting on the client names the client contact, otherwise the Div owner
      const contact = db.issuePeople.find((p) => p.issueId === i.id && p.personKind === 'contact' && p.role === 'consulted')
      return {
        issueId: i.id,
        number: issueNumber(i.seq),
        title: i.title,
        assignedTo: (contact && i.status === 'Waiting on Info' ? name(contact.personId) : name(i.assigneeId)) || 'Unassigned',
        dueDate: i.dueDate,
        pastDue: !!i.dueDate && daysPast(i.dueDate, today) > 0,
        kind: 'issue' as const,
        link: `/projects/${projectRefOf(projectId)}/issues/${i.id}`,
      }
    })
  // Open RFIs shared with the client, named by who has the ball
  const rfis: StatusReportSnapshot['actionItems'] = db.rfis
    .filter((r) => r.projectId === projectId && r.clientVisible && isRfiOpen(r.status))
    .map((r) => ({
      issueId: r.id,
      number: rfiNumber(r.seq),
      title: r.subject,
      assignedTo: partyName(db, r.ballInCourt) || 'Unassigned',
      dueDate: r.status === 'Open' ? r.dueDate : null,
      pastDue: rfiDaysPastDue(r, today) > 0,
      kind: 'rfi' as const,
      link: rfiLink(r),
    }))
  return [...issues, ...rfis].sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || a.number.localeCompare(b.number))
}

/** Keeps a phase pick in range: whole number 0 to 4, or undefined */
const phaseOrNull = (n: unknown) => (typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < CLIENT_PHASES.length ? n : undefined)

/** The report's own key dates as schedule rows, in the order the PM typed them */
export function reportMilestones(rows: ReportMilestone[], projectId: Id): Milestone[] {
  return rows.map((r, i) => ({ id: `rm-${i}`, projectId, name: r.name, start: r.start, target: r.target, percentComplete: r.percentComplete, sortOrder: i }))
}

/** The standard Div milestones, the same rows the demo's project schedule uses */
export const KEY_DATE_NAMES = [
  'Design completed and approved',
  'Equipment procurement and delivery',
  'On site installation',
  'On site commissioning',
  'Client training and turnover',
  'Punch list',
] as const

/**
 * A starting set of key dates: the standard milestones one after another from `from` to
 * `to` (est. completion), in equal parts. The PM moves them from there.
 */
export function standardKeyDates(from: string, to: string): ReportMilestone[] {
  const end = to > from ? to : shiftISO(from, 7 * KEY_DATE_NAMES.length)
  const days = Math.max(KEY_DATE_NAMES.length, daysPast(from, end))
  const step = days / KEY_DATE_NAMES.length
  return KEY_DATE_NAMES.map((name, i) => {
    const start = shiftISO(from, Math.round(step * i))
    const last = i === KEY_DATE_NAMES.length - 1
    const target = last ? end : shiftISO(from, Math.max(Math.round(step * (i + 1)) - 1, Math.round(step * i)))
    return { name, start, target, percentComplete: 0 }
  })
}

/** Whether a project has its own project schedule (the demo). The beta keeps key dates on the report. */
export const hasProjectSchedule = (db: DemoDatabase, projectId: Id) => db.milestones.some((m) => m.projectId === projectId)

/**
 * Everything on the report that comes from project data, as of a day. A report may bring its
 * own phase pick and key dates (see StatusReport.phaseIndex and .schedule).
 */
export function buildStatusSnapshot(
  db: DemoDatabase,
  projectId: Id,
  today: string = todayISO(),
  report?: Pick<StatusReport, 'phaseIndex' | 'schedule'> | null,
): StatusReportSnapshot | null {
  const project = db.projects.find((p) => p.id === projectId)
  if (!project) return null
  const client = db.organizations.find((o) => o.id === project.clientOrgId)
  const own = report?.schedule?.filter((r) => r.name.trim())
  const milestones = own?.length
    ? reportMilestones(own, projectId)
    : db.milestones.filter((m) => m.projectId === projectId).sort((a, b) => a.sortOrder - b.sortOrder)
  const phaseIndex = phaseOrNull(report?.phaseIndex) ?? STAGE_PHASE[project.stage] ?? 1
  return {
    asOf: today,
    project: { name: project.name, number: project.number, code: project.code, client: client?.name ?? '', siteAddress: project.siteAddress },
    team: keyTeam(db, project),
    phaseIndex,
    // Typed key dates do not map to phases, so the phase date only comes from a project schedule
    phaseEstCompletion: own?.length ? null : phaseEstCompletion(milestones, phaseIndex),
    milestones: milestones.map((m) => ({
      name: m.name,
      start: m.start,
      target: m.target,
      percentComplete: m.percentComplete,
      state: milestoneState(m, today),
      slipDays: Math.max(0, milestoneSlipDays(m)),
    })),
    actionItems: actionItems(db, projectId, today),
    financials: financials(db, project),
    siteActivity: siteActivityFor(db, projectId, today),
  }
}

/**
 * Drafts the list sections from what happened on the project: issues closed,
 * checklists signed and gear received in the period for "completed", and what
 * is due in the next two weeks for "looking ahead". The PM edits from there.
 */
export function suggestNarrative(db: DemoDatabase, projectId: Id, today: string = todayISO(), periodDays = 7): Omit<StatusNarrative, 'summary'> {
  const since = shiftISO(today, -periodDays)
  const ahead = shiftISO(today, 14)
  const issues = db.issues.filter((i) => i.projectId === projectId)
  const rank = { Critical: 0, High: 1, Medium: 2, Low: 3 }

  const completed: string[] = []
  issues
    .filter((i) => i.status === 'Complete' && i.closedDate && i.closedDate > since && i.closedDate <= today)
    .sort((a, b) => rank[a.priority] - rank[b.priority])
    .slice(0, 5)
    .forEach((i) => completed.push(i.title))
  db.checklists
    .filter((c) => c.projectId === projectId && c.signoffs.some((s) => s.role === 'pm' && s.at.slice(0, 10) > since && s.at.slice(0, 10) <= today))
    .forEach((c) => completed.push(`Signed off the ${c.name} checklist${c.scope ? ` for ${c.scope}` : ''}`))
  const pos = db.purchaseOrders.filter((p) => p.projectId === projectId)
  db.shipments
    .filter((s) => pos.some((p) => p.id === s.poId) && s.deliveredDate && s.deliveredDate > since && s.deliveredDate <= today)
    .forEach((s) => {
      const po = pos.find((p) => p.id === s.poId)!
      completed.push(`Received ${po.number} from ${po.vendor}`)
    })

  const lookingAhead: string[] = []
  db.milestones
    .filter((m) => m.projectId === projectId && m.percentComplete < 100)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .forEach((m) => {
      if (m.start > today && m.start <= ahead) lookingAhead.push(`Start ${m.name.toLowerCase()}`)
      else if (m.start <= today && m.target >= today && m.target <= ahead) lookingAhead.push(`Finish ${m.name.toLowerCase()}`)
    })
  issues
    .filter((i) => !isClosed(i.status) && i.dueDate && i.dueDate >= today && i.dueDate <= ahead)
    .sort((a, b) => rank[a.priority] - rank[b.priority] || a.dueDate!.localeCompare(b.dueDate!))
    .slice(0, 4)
    .forEach((i) => lookingAhead.push(i.title))
  db.shipments
    .filter((s) => pos.some((p) => p.id === s.poId) && !s.deliveredDate && s.eta && s.eta >= today && s.eta <= ahead)
    .forEach((s) => {
      const po = pos.find((p) => p.id === s.poId)!
      lookingAhead.push(`Receive ${po.number} from ${po.vendor}`)
    })

  const risks: string[] = []
  issues
    .filter((i) => !isClosed(i.status) && (i.tags.includes('blocking commissioning') || i.priority === 'Critical'))
    .sort((a, b) => rank[a.priority] - rank[b.priority])
    .slice(0, 3)
    .forEach((i) => risks.push(`${i.title}${i.tags.includes('blocking commissioning') ? ' (blocks commissioning)' : ''}`))
  db.shipments
    .filter((s) => pos.some((p) => p.id === s.poId) && s.status === 'Delayed')
    .forEach((s) => {
      const po = pos.find((p) => p.id === s.poId)!
      risks.push(`${po.number} from ${po.vendor} is delayed${s.eta ? `, new ETA ${s.eta}` : ''}`)
    })

  // What the crew logged on site: latest work per area, and lost time worth a client's attention
  const site = siteLogSuggestions(db, projectId, today, periodDays)
  completed.push(...site.completed.filter((line) => !completed.includes(line)))
  risks.push(...site.risks)

  const needFromClient = issues
    .filter((i) => !isClosed(i.status) && i.clientVisible && (i.status === 'Waiting on Info' || i.reason === 'Information Needed' || i.reason === 'Client Request'))
    .slice(0, 4)
    .map((i) => i.title)
  // RFIs waiting on the owner's people
  const clientName = db.organizations.find((o) => o.id === db.projects.find((p) => p.id === projectId)?.clientOrgId)?.name
  db.rfis
    .filter((r) => r.projectId === projectId && r.status === 'Open' && r.ballInCourt?.kind === 'contact')
    .filter((r) => db.contacts.find((c) => c.id === r.ballInCourt!.id)?.company === clientName)
    .slice(0, 3)
    .forEach((r) => needFromClient.push(`Answer ${rfiNumber(r.seq)}: ${r.subject}${r.dueDate ? ` (due ${r.dueDate})` : ''}`))
  // Submittals in review that will hold up ordering
  db.submittals
    .filter((s) => s.projectId === projectId && orderRisk(s, today))
    .slice(0, 2)
    .forEach((s) => risks.push(`${submittalNumber(s.seq)} ${s.title} is not approved and its order by date is ${orderRisk(s, today) === 'late' ? 'past' : 'this week'}`))

  return { completed, lookingAhead, risks, needFromClient }
}

// ---------- Reads ----------

export interface StatusReportListItem {
  id: Id
  weekOf: string
  status: StatusReport['status']
  health: StatusHealth
  summary: string
  createdByName: string
  publishedByName: string | null
  publishedAt: string | null
  updatedAt: string
}

export interface ProjectStatusView {
  projectId: Id
  snapshot: StatusReportSnapshot
  /** Editable schedule rows, in order */
  milestones: (Milestone & { state: MilestoneState })[]
  /** The last published report */
  latest: StatusReport | null
  draft: StatusReport | null
  publishedCount: number
}

const nameOf = (db: DemoDatabase, id: Id | null) => (id ? (db.users.find((u) => u.id === id)?.name ?? 'Someone') : null)
const byWeekDesc = (a: StatusReport, b: StatusReport) => b.weekOf.localeCompare(a.weekOf) || (b.publishedAt ?? b.updatedAt).localeCompare(a.publishedAt ?? a.updatedAt)

export async function getProjectStatus(projectId: Id): Promise<ProjectStatusView | null> {
  await latency()
  const db = read()
  const snapshot = buildStatusSnapshot(db, projectId)
  if (!snapshot) return null
  const reports = db.statusReports.filter((r) => r.projectId === projectId).sort(byWeekDesc)
  const published = reports.filter((r) => r.status === 'published')
  return {
    projectId,
    snapshot,
    milestones: db.milestones
      .filter((m) => m.projectId === projectId)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((m) => ({ ...m, state: milestoneState(m) })),
    latest: published[0] ?? null,
    draft: reports.find((r) => r.status === 'draft') ?? null,
    publishedCount: published.length,
  }
}

export async function listStatusReports(projectId: Id): Promise<StatusReportListItem[]> {
  await latency()
  const db = read()
  return db.statusReports
    .filter((r) => r.projectId === projectId)
    .sort(byWeekDesc)
    .map((r) => ({
      id: r.id,
      weekOf: r.weekOf,
      status: r.status,
      health: r.health,
      summary: r.narrative.summary,
      createdByName: nameOf(db, r.createdById) ?? 'Someone',
      publishedByName: nameOf(db, r.publishedById),
      publishedAt: r.publishedAt,
      updatedAt: r.updatedAt,
    }))
}

export interface StatusReportView {
  report: StatusReport
  /** The frozen snapshot of a published report, or live data for a draft */
  snapshot: StatusReportSnapshot
  /** The project has a project schedule. Without one the PM keeps key dates on the report. */
  projectSchedule: boolean
  /** The signed in person may change this project's reports (the team and leads) */
  canEdit: boolean
  createdByName: string
  publishedByName: string | null
}

export async function getStatusReport(reportId: Id): Promise<StatusReportView | null> {
  await latency()
  const db = read()
  const report = db.statusReports.find((r) => r.id === reportId)
  if (!report) return null
  const snapshot = report.snapshot ?? buildStatusSnapshot(db, report.projectId, todayISO(), report)
  if (!snapshot) return null
  return {
    report,
    snapshot,
    projectSchedule: hasProjectSchedule(db, report.projectId),
    canEdit: canEditProjectIn(db, getCurrentUser(), report.projectId),
    createdByName: nameOf(db, report.createdById) ?? 'Someone', publishedByName: nameOf(db, report.publishedById) }
}

// ---------- Writes ----------

function audit(db: DemoDatabase, report: StatusReport, actorId: Id, action: string) {
  db.activity.push({ id: newId('a'), entity: 'statusReport', entityId: report.id, projectId: report.projectId, actorId, action, at: now().toISOString() })
}

/**
 * Starts this week's report, or returns the open draft. Health, completion
 * date, summary and client asks carry over from the last report; the list
 * sections start from project activity.
 */
export async function createStatusReportDraft(projectId: Id): Promise<StatusReport> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const existing = db.statusReports.find((r) => r.projectId === projectId && r.status === 'draft')
    if (existing) return existing
    const project = db.projects.find((p) => p.id === projectId)
    if (!project) throw new Error('Project not found')
    if (!canEditProjectIn(db, me, projectId)) throw new Error(VIEW_ONLY_ERROR)
    const last = db.statusReports.filter((r) => r.projectId === projectId && r.status === 'published').sort(byWeekDesc)[0]
    const today = todayISO()
    const suggested = suggestNarrative(db, projectId, today, last ? Math.max(7, daysPast(last.weekOf, today)) : 7)
    const at = now().toISOString()
    const report: StatusReport = {
      id: newId('sr'),
      projectId,
      weekOf: reportWeekOf(today),
      status: 'draft',
      health: draftHealth(last?.health, projectScheduleSummary(db, projectId, today)?.health),
      estCompletion: last?.estCompletion ?? project.substantialCompletion,
      narrative: {
        summary: last?.narrative.summary ?? '',
        completed: suggested.completed,
        lookingAhead: suggested.lookingAhead.length ? suggested.lookingAhead : [...(last?.narrative.lookingAhead ?? [])],
        risks: last?.narrative.risks.length ? [...last.narrative.risks] : suggested.risks,
        needFromClient: last?.narrative.needFromClient.length ? [...last.narrative.needFromClient] : suggested.needFromClient,
      },
      snapshot: null,
      ...(last?.phaseIndex !== undefined ? { phaseIndex: last.phaseIndex } : {}),
      // Key dates typed on the last report carry over, so the PM only moves what changed
      ...(last?.schedule?.length || !hasProjectSchedule(db, projectId) ? { schedule: (last?.schedule ?? []).map((m) => ({ ...m })) } : {}),
      createdById: me.id,
      createdAt: at,
      updatedAt: at,
      publishedById: null,
      publishedAt: null,
    }
    db.statusReports.push(report)
    audit(db, report, me.id, 'created')
    return report
  })
}

export type StatusReportPatch = Partial<Pick<StatusReport, 'weekOf' | 'estCompletion' | 'phaseIndex' | 'schedule'>> & {
  health?: Partial<StatusHealth>
  narrative?: Partial<StatusNarrative>
}

const VIEW_ONLY_ERROR = 'Only the project team and leads change status reports.'

/** Problems with typed key dates, or null when they are fine */
export function scheduleProblem(rows: ReportMilestone[]): string | null {
  for (const r of rows) {
    if (!r.name.trim()) continue
    if (!r.start || !r.target) return `Give ${r.name.trim()} a start and target date.`
    if (r.target < r.start) return `${r.name.trim()} ends before it starts.`
  }
  return null
}

const cleanSchedule = (rows: ReportMilestone[]): ReportMilestone[] =>
  rows.map((r) => ({
    name: r.name.slice(0, 120),
    start: r.start,
    target: r.target,
    percentComplete: Math.max(0, Math.min(100, Math.round(Number(r.percentComplete) || 0))),
  }))

const cleanList = (items: string[]) => items.map((s) => s.trim()).filter(Boolean)

export async function updateStatusReportDraft(reportId: Id, patch: StatusReportPatch): Promise<StatusReport> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const report = db.statusReports.find((r) => r.id === reportId)
    if (!report) throw new Error('Report not found')
    if (report.status !== 'draft') throw new Error('A published report cannot be changed. Start a new one.')
    if (!canEditProjectIn(db, me, report.projectId)) throw new Error(VIEW_ONLY_ERROR)
    if (patch.weekOf) report.weekOf = reportWeekOf(patch.weekOf)
    if (patch.phaseIndex !== undefined) report.phaseIndex = phaseOrNull(patch.phaseIndex)
    if (patch.schedule) report.schedule = cleanSchedule(patch.schedule)
    if (patch.health) report.health = { ...report.health, ...patch.health }
    if (patch.estCompletion) report.estCompletion = patch.estCompletion
    if (patch.narrative) {
      const n = patch.narrative
      report.narrative = {
        summary: n.summary ?? report.narrative.summary,
        completed: n.completed ?? report.narrative.completed,
        lookingAhead: n.lookingAhead ?? report.narrative.lookingAhead,
        risks: n.risks ?? report.narrative.risks,
        needFromClient: n.needFromClient ?? report.narrative.needFromClient,
      }
    }
    report.updatedAt = now().toISOString()
    return report
  })
}

/** What has to be filled in before a report can go out */
export function publishProblems(report: Pick<StatusReport, 'narrative'> & Partial<Pick<StatusReport, 'schedule'>>): string[] {
  const problems: string[] = []
  const schedule = report.schedule ? scheduleProblem(report.schedule) : null
  if (schedule) problems.push(schedule)
  if (!report.narrative.summary.trim()) problems.push('Write a status summary.')
  if (!cleanList(report.narrative.completed).length) problems.push('List at least one thing completed this period.')
  if (!cleanList(report.narrative.lookingAhead).length) problems.push('List what is coming up in the next two weeks.')
  return problems
}

/**
 * Freezes the report with today's project data and sends it (mock email) to
 * the project team and the client's owner rep.
 */
export async function publishStatusReport(reportId: Id): Promise<StatusReport> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const report = db.statusReports.find((r) => r.id === reportId)
    if (!report) throw new Error('Report not found')
    if (report.status !== 'draft') throw new Error('This report is already published.')
    if (!canEditProjectIn(db, me, report.projectId)) throw new Error(VIEW_ONLY_ERROR)
    const problems = publishProblems(report)
    if (problems.length) throw new Error(problems[0])
    if (report.schedule) report.schedule = cleanSchedule(report.schedule.filter((r) => r.name.trim()))
    const snapshot = buildStatusSnapshot(db, report.projectId, todayISO(), report)!
    const at = now().toISOString()
    report.narrative = {
      ...report.narrative,
      summary: report.narrative.summary.trim(),
      completed: cleanList(report.narrative.completed),
      lookingAhead: cleanList(report.narrative.lookingAhead),
      risks: cleanList(report.narrative.risks),
      needFromClient: cleanList(report.narrative.needFromClient),
    }
    report.snapshot = snapshot
    report.status = 'published'
    report.publishedById = me.id
    report.publishedAt = at
    report.updatedAt = at
    audit(db, report, me.id, 'published')

    // On the beta the server tells the team (public.notifications) and nothing is emailed
    if (isBeta()) return report
    const project = db.projects.find((p) => p.id === report.projectId)!
    const client = db.organizations.find((o) => o.id === project.clientOrgId)
    const ownerRep = db.contacts.find((c) => c.company === client?.name)
    const team = db.projectMembers.filter((m) => m.projectId === project.id && m.role !== 'viewer').map((m) => m.userId)
    const keyPeople = snapshot.team.map((t) => t.userId)
    notify(db, {
      event: 'statusReport.published',
      recipientIds: [...team, ...keyPeople, ...(ownerRep ? [ownerRep.id] : [])],
      actorId: me.id,
      title: `${project.code} status report, week of ${report.weekOf}`,
      body: `${project.name}: overall ${report.health.overall.toLowerCase()}. ${report.narrative.summary}`,
      link: `/projects/${projectRefOf(project.id)}/status/${report.id}`,
      projectId: project.id,
      at,
    })
    return report
  })
}

export async function deleteStatusReportDraft(reportId: Id): Promise<void> {
  await latency()
  const me = getCurrentUserId()
  write((db) => {
    const report = db.statusReports.find((r) => r.id === reportId)
    if (!report || report.status !== 'draft') return
    if (!canEditProjectIn(db, getCurrentUser(), report.projectId)) throw new Error(VIEW_ONLY_ERROR)
    db.statusReports = db.statusReports.filter((r) => r.id !== reportId)
    if (me) audit(db, report, me, 'deleted')
  })
}

/** PM updates to the schedule shown on the report. Audited like issue fields. */
export async function updateMilestone(id: Id, patch: Partial<Pick<Milestone, 'start' | 'target' | 'percentComplete'>>): Promise<Milestone> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const m = db.milestones.find((x) => x.id === id)
    if (!m) throw new Error('Milestone not found')
    const next = { ...m, ...patch }
    if (next.target < next.start) throw new Error('Target date is before the start date.')
    next.percentComplete = Math.max(0, Math.min(100, Math.round(next.percentComplete)))
    const at = now().toISOString()
    ;(['start', 'target', 'percentComplete'] as const).forEach((field) => {
      if (String(m[field]) !== String(next[field]))
        db.activity.push({ id: newId('a'), entity: 'milestone', entityId: m.id, projectId: m.projectId, actorId: me.id, action: 'updated', field, oldValue: String(m[field]), newValue: String(next[field]), at })
    })
    Object.assign(m, next)
    return m
  })
}

/** The list sections as project activity would write them, for the editor's "Fill from project" buttons */
export async function getStatusSuggestions(projectId: Id, periodDays = 7): Promise<Omit<StatusNarrative, 'summary'>> {
  await latency()
  return suggestNarrative(read(), projectId, todayISO(), periodDays)
}
