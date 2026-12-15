import { latency, newId, read, write } from '../store'
import type {
  ChangeOrder,
  ChangeOrderApprovalStep,
  ChangeOrderLine,
  ChangeOrderLineKind,
  ChangeOrderReason,
  ChangeOrderSource,
  ChangeOrderStatus,
  DemoDatabase,
  DocumentRevision,
  Id,
  LaborRole,
  Project,
  User,
} from '../types'
import { appendIrLines } from './d365'
import { issueNumber } from './issues'
import { notify } from './notify'
import { clientProjectIds, isClientUser } from './portal'
import { rfiLink, rfiNumber } from './rfis'
import { requireCurrentUser } from './session'
import { projectRefOf } from '@/lib/projectRef'

/**
 * Change orders: request, scope and pricing, internal approval, client
 * approval in the portal, and the D365 contract sync (mocked). A CO becomes a
 * CO document in SharePoint when it first goes to the client; its current
 * revision carries the sell value, so the status report financial log and the
 * project budget keep reading the document the way they always have.
 */

// ---------- Labels and pricing rules ----------

export const CHANGE_ORDER_STATUS_LABEL: Record<ChangeOrderStatus, string> = {
  requested: 'Requested',
  pricing: 'Pricing',
  review: 'Internal review',
  approved: 'Ready to send',
  sent: 'With client',
  signed: 'Signed',
  declined: 'Declined',
  void: 'Void',
}

export const CHANGE_ORDER_REASONS: ChangeOrderReason[] = ['Owner request', 'Unforeseen condition', 'Design change', 'Code or AHJ', 'Owner furnished equipment']

export const CHANGE_ORDER_SOURCE_LABEL: Record<ChangeOrderSource['kind'], string> = {
  issue: 'Issue',
  rfi: 'RFI',
  field: 'Field request',
  client: 'Client request',
}

/** Standard service rates per hour, internal cost and sell, by the roles on the Div CO form. D365 resource rates later. */
export const LABOR_RATES: Record<LaborRole, { cost: number; price: number }> = {
  'Install tech': { cost: 58, price: 115 },
  'Install lead': { cost: 68, price: 135 },
  Programmer: { cost: 78, price: 165 },
  Engineering: { cost: 82, price: 175 },
  'Project management': { cost: 72, price: 150 },
  'Project coordination': { cost: 52, price: 105 },
}
export const LABOR_ROLES = Object.keys(LABOR_RATES) as LaborRole[]

/** Default equipment margin. Unit price = cost / (1 - margin), as on the Div CO form. */
export const EQUIPMENT_MARGIN = 0.25
export const priceFromMargin = (cost: number, margin = EQUIPMENT_MARGIN) => cents(cost / (1 - margin))

/** Director approval is needed over this sell value, or under the margin floor (the Div CO form's internal checklist) */
export const DIRECTOR_THRESHOLD = 25000
export const MARGIN_FLOOR = 0.2

const cents = (n: number) => Math.round(n * 100) / 100

export interface ChangeOrderTotals {
  cost: number
  price: number
  margin: number
  /** Margin as a share of price, 0 to 1 */
  marginPct: number
  laborHours: number
  laborCost: number
  laborPrice: number
  equipmentCost: number
  equipmentPrice: number
  otherCost: number
  otherPrice: number
}

export function changeOrderTotals(co: Pick<ChangeOrder, 'lines'>): ChangeOrderTotals {
  const by = (kind: ChangeOrderLineKind, f: 'unitCost' | 'unitPrice') =>
    cents(co.lines.filter((l) => l.kind === kind).reduce((s, l) => s + l.qty * l[f], 0))
  const t = {
    laborHours: co.lines.filter((l) => l.kind === 'labor').reduce((s, l) => s + l.qty, 0),
    laborCost: by('labor', 'unitCost'),
    laborPrice: by('labor', 'unitPrice'),
    equipmentCost: by('equipment', 'unitCost'),
    equipmentPrice: by('equipment', 'unitPrice'),
    otherCost: by('other', 'unitCost'),
    otherPrice: by('other', 'unitPrice'),
  }
  const cost = cents(t.laborCost + t.equipmentCost + t.otherCost)
  const price = cents(t.laborPrice + t.equipmentPrice + t.otherPrice)
  const margin = cents(price - cost)
  return { ...t, cost, price, margin, marginPct: price ? margin / price : 0 }
}

/** Which internal approvals a CO needs: engineering always, the director for big or thin COs. */
export function requiredApprovalSteps(co: Pick<ChangeOrder, 'lines'>): ChangeOrderApprovalStep[] {
  const t = changeOrderTotals(co)
  return t.price > 0 && (t.price > DIRECTOR_THRESHOLD || t.marginPct < MARGIN_FLOOR) ? ['engineering', 'director'] : ['engineering']
}

export const APPROVAL_STEP_LABEL: Record<ChangeOrderApprovalStep, string> = {
  engineering: 'Engineering review',
  director: 'Director approval',
}

/** Decisions in the current round, by step */
export function currentApprovals(co: Pick<ChangeOrder, 'approvals' | 'round'>) {
  return co.approvals.filter((a) => a.round === co.round)
}

export const changeOrderLink = (co: Pick<ChangeOrder, 'id' | 'projectId'>) => `/projects/${projectRefOf(co.projectId)}/change-orders/${co.id}`
export const portalChangeOrderLink = (co: Pick<ChangeOrder, 'id' | 'projectId'>) => `/portal/projects/${projectRefOf(co.projectId)}/change-orders/${co.id}`

/** Next CO number on a project: CO-001, CO-002 ... */
export function nextChangeOrderNumber(db: DemoDatabase, projectId: Id): string {
  const used = [
    ...db.changeOrders.filter((c) => c.projectId === projectId).map((c) => c.number),
    ...db.documents.filter((d) => d.projectId === projectId && d.type === 'Change Order').map((d) => d.number),
  ]
  const max = used.reduce((m, n) => Math.max(m, Number(n.replace(/\D/g, '')) || 0), 0)
  return `CO-${String(max + 1).padStart(3, '0')}`
}

// ---------- Who may do what ----------

function projectOf(db: DemoDatabase, projectId: Id): Project {
  const p = db.projects.find((x) => x.id === projectId)
  if (!p) throw new Error('Project not found')
  return p
}

/** The PM, a PM or DE on the team, or an admin builds and sends change orders */
export function canManageChangeOrder(db: DemoDatabase, user: Pick<User, 'id' | 'appRole'>, projectId: Id): boolean {
  if (user.appRole === 'admin') return true
  if (db.projects.find((p) => p.id === projectId)?.pmId === user.id) return true
  return db.projectMembers.some((m) => m.projectId === projectId && m.userId === user.id && (m.role === 'pm' || m.role === 'de'))
}

/** Who can sign off a step. Nobody approves a CO they submitted. */
export function canApproveStep(db: DemoDatabase, user: User, co: ChangeOrder, step: ChangeOrderApprovalStep): boolean {
  if (submitterOf(db, co) === user.id && user.appRole !== 'admin') return false
  if (user.appRole === 'admin') return true
  const project = db.projects.find((p) => p.id === co.projectId)
  if (step === 'engineering') {
    const deOnTeam = db.projectMembers.some((m) => m.projectId === co.projectId && m.userId === user.id && m.role === 'de')
    return deOnTeam || /lead design engineer|director of engineering/i.test(user.title)
  }
  return user.id === project?.leadershipId || /director|vice president|operations manager/i.test(user.title)
}

/** Everyone who could approve a step, for notices */
function approversFor(db: DemoDatabase, co: ChangeOrder, step: ChangeOrderApprovalStep): Id[] {
  const team = new Set(db.projectMembers.filter((m) => m.projectId === co.projectId).map((m) => m.userId))
  const project = db.projects.find((p) => p.id === co.projectId)
  return db.users
    .filter((u) => u.appRole !== 'admin' && !isClientUser(u, db) && canApproveStep(db, u, co, step))
    .filter((u) => (step === 'engineering' ? team.has(u.id) || /lead design engineer/i.test(u.title) : u.id === project?.leadershipId || /director of engineering/i.test(u.title)))
    .map((u) => u.id)
}

function submitterOf(db: DemoDatabase, co: ChangeOrder): Id | null {
  const entry = db.activity
    .filter((a) => a.entity === 'changeOrder' && a.entityId === co.id && a.field === 'status' && a.newValue === 'review')
    .sort((a, b) => b.at.localeCompare(a.at))[0]
  return entry?.actorId ?? null
}

function clientMembers(db: DemoDatabase, projectId: Id): Id[] {
  return db.projectMembers.filter((m) => m.projectId === projectId && m.role === 'client').map((m) => m.userId)
}

function requireInternal(db: DemoDatabase): User {
  const me = requireCurrentUser()
  if (isClientUser(me, db)) throw new Error('Client accounts cannot do this')
  return me
}

function requireManager(db: DemoDatabase, projectId: Id): User {
  const me = requireInternal(db)
  if (!canManageChangeOrder(db, me, projectId)) throw new Error('Only the PM, a DE on the team or an admin can do this')
  return me
}

function findCo(db: DemoDatabase, id: Id): ChangeOrder {
  const co = db.changeOrders.find((c) => c.id === id)
  if (!co) throw new Error('Change order not found')
  return co
}

function audit(db: DemoDatabase, co: ChangeOrder, actorId: Id, action: string, field?: string, oldValue?: string | null, newValue?: string | null, at = new Date().toISOString()) {
  db.activity.push({ id: newId('a'), entity: 'changeOrder', entityId: co.id, projectId: co.projectId, actorId, action, field, oldValue, newValue, at })
}

function setStatus(db: DemoDatabase, co: ChangeOrder, actorId: Id, status: ChangeOrderStatus, at = new Date().toISOString()) {
  if (co.status === status) return
  audit(db, co, actorId, 'updated', 'status', co.status, status, at)
  co.status = status
  co.updatedAt = at
}

// ---------- Reads ----------

export interface ChangeOrderRow extends ChangeOrder {
  totals: ChangeOrderTotals
  requestedByName: string
  /** Where it came from, e.g. "Issue T-0027" or "RFI RFI-05" */
  sourceLabel: string
  /** Steps still waiting in internal review */
  waitingOn: ChangeOrderApprovalStep[]
}

export interface ChangeOrderLog {
  project: { id: Id; code: string; name: string; number: string }
  originalContract: number
  /** Signed COs, sell value */
  approvedTotal: number
  revisedContract: number
  /** With the client */
  pendingClientTotal: number
  /** Requested, pricing, review or ready to send */
  inProgressTotal: number
  /** Margin on signed COs */
  approvedMargin: number
  approvedCost: number
  /** Signed but not yet in D365 */
  unsyncedCount: number
  canManage: boolean
  rows: ChangeOrderRow[]
}

function sourceLabel(db: DemoDatabase, co: ChangeOrder): string {
  const issue = co.source.issueId ? db.issues.find((i) => i.id === co.source.issueId) : undefined
  const rfi = co.source.rfiId ? db.rfis.find((r) => r.id === co.source.rfiId) : undefined
  const detail = issue ? issueNumber(issue.seq) : rfi ? rfiNumber(rfi.seq) : co.source.ref
  return detail ? `${CHANGE_ORDER_SOURCE_LABEL[co.source.kind]}, ${detail}` : CHANGE_ORDER_SOURCE_LABEL[co.source.kind]
}

function rowOf(db: DemoDatabase, co: ChangeOrder): ChangeOrderRow {
  const done = new Set(currentApprovals(co).filter((a) => a.decision === 'approved').map((a) => a.step))
  return {
    ...co,
    totals: changeOrderTotals(co),
    requestedByName: db.users.find((u) => u.id === co.requestedById)?.name ?? 'Unknown',
    sourceLabel: sourceLabel(db, co),
    waitingOn: co.status === 'review' ? requiredApprovalSteps(co).filter((s) => !done.has(s)) : [],
  }
}

/** Totals for a project's CO log. Pure, so the budget and dashboards can reuse it. */
export function buildChangeOrderLog(db: DemoDatabase, projectId: Id, user?: User | null): ChangeOrderLog {
  const project = projectOf(db, projectId)
  const rows = db.changeOrders
    .filter((c) => c.projectId === projectId)
    .map((c) => rowOf(db, c))
    .sort((a, b) => a.number.localeCompare(b.number))
  const sum = (list: ChangeOrderRow[], f: (r: ChangeOrderRow) => number) => cents(list.reduce((s, r) => s + f(r), 0))
  const signed = rows.filter((r) => r.status === 'signed')
  const original = project.contractValue ?? 0
  const approvedTotal = sum(signed, (r) => r.totals.price)
  return {
    project: { id: project.id, code: project.code, name: project.name, number: project.number },
    originalContract: original,
    approvedTotal,
    revisedContract: cents(original + approvedTotal),
    pendingClientTotal: sum(
      rows.filter((r) => r.status === 'sent'),
      (r) => r.totals.price,
    ),
    inProgressTotal: sum(
      rows.filter((r) => ['requested', 'pricing', 'review', 'approved'].includes(r.status)),
      (r) => r.totals.price,
    ),
    approvedMargin: sum(signed, (r) => r.totals.margin),
    approvedCost: sum(signed, (r) => r.totals.cost),
    unsyncedCount: signed.filter((r) => !r.d365).length,
    canManage: !!user && canManageChangeOrder(db, user, projectId),
    rows,
  }
}

export async function listChangeOrders(projectId: Id): Promise<ChangeOrderLog> {
  await latency()
  const db = read()
  const me = requireInternal(db)
  return buildChangeOrderLog(db, projectId, me)
}

export interface ChangeOrderHistoryEntry {
  id: Id
  at: string
  actorName: string
  text: string
}

export type ChangeOrderAction = 'edit' | 'submit' | 'approve' | 'send' | 'revise' | 'void' | 'sync'

export interface ChangeOrderDetail extends ChangeOrderRow {
  project: { id: Id; code: string; name: string; number: string; clientName: string }
  sourceIssue: { id: Id; number: string; title: string } | null
  sourceRfi: { id: Id; number: string; subject: string; link: string } | null
  /** D365 IR line number per CO line id, for equipment lines on the Items Required list */
  irLines: Record<Id, number>
  requiredSteps: ChangeOrderApprovalStep[]
  /** One per required step in the current round */
  steps: { step: ChangeOrderApprovalStep; decision: 'approved' | 'rejected' | null; byName: string | null; at: string | null; note: string }[]
  /** Steps the signed in person may approve now */
  canApprove: ChangeOrderApprovalStep[]
  actions: ChangeOrderAction[]
  clientNames: string[]
  signedRevisionId: Id | null
  history: ChangeOrderHistoryEntry[]
  /** Reasons a submit would be refused, shown before the button */
  submitBlockers: string[]
}

function describeEntry(e: { action: string; field?: string; oldValue?: string | null; newValue?: string | null }): string {
  if (e.action === 'created') return 'Requested the change order'
  if (e.field === 'status') {
    const to = e.newValue as ChangeOrderStatus
    const text: Partial<Record<ChangeOrderStatus, string>> = {
      pricing: e.oldValue === 'review' ? 'Sent back to pricing' : e.oldValue === 'requested' ? 'Started pricing' : 'Reopened for pricing',
      review: 'Submitted for internal approval',
      approved: 'Internal approval complete',
      sent: 'Sent to the client for signature',
      signed: 'Client signed',
      declined: 'Client declined',
      void: 'Voided the change order',
    }
    return text[to] ?? `Status changed to ${CHANGE_ORDER_STATUS_LABEL[to] ?? to}`
  }
  if (e.field === 'approval') return e.newValue ?? 'Approval'
  if (e.field === 'd365') return `Synced to D365 as ${e.newValue}`
  if (e.field === 'lines') return e.newValue ?? 'Changed the lines'
  if (e.field === 'irLines') return `Equipment lines on D365 Items Required: ${e.newValue}`
  if (e.field) return `Changed ${e.field}`
  return e.action
}

function availableActions(db: DemoDatabase, me: User, co: ChangeOrder): ChangeOrderAction[] {
  if (!canManageChangeOrder(db, me, co.projectId)) return []
  const a: ChangeOrderAction[] = []
  if (co.status === 'requested' || co.status === 'pricing') a.push('edit', 'submit')
  if (co.status === 'approved') a.push('send', 'revise')
  if (co.status === 'review' || co.status === 'declined') a.push('revise')
  if (co.status === 'signed' && !co.d365) a.push('sync')
  if (co.status !== 'signed' && co.status !== 'void') a.push('void')
  return a
}

function submitBlockers(co: ChangeOrder): string[] {
  const out: string[] = []
  if (!co.lines.length) out.push('Add at least one priced line')
  if (!co.scope.trim()) out.push('Write the scope of work the client will see')
  if (co.lines.some((l) => l.qty <= 0)) out.push('Every line needs a quantity')
  return out
}

export function buildChangeOrderDetail(db: DemoDatabase, id: Id, me: User): ChangeOrderDetail {
  const co = findCo(db, id)
  const project = projectOf(db, co.projectId)
  const name = (uid: Id | null | undefined) => (uid ? (db.users.find((u) => u.id === uid)?.name ?? 'Unknown') : null)
  const issue = co.source.issueId ? db.issues.find((i) => i.id === co.source.issueId) : undefined
  const rfi = co.source.rfiId ? db.rfis.find((r) => r.id === co.source.rfiId) : undefined
  const required = requiredApprovalSteps(co)
  const round = currentApprovals(co)
  const steps = required.map((step) => {
    const d = round.filter((a) => a.step === step).at(-1)
    return { step, decision: d?.decision ?? null, byName: name(d?.byId), at: d?.at ?? null, note: d?.note ?? '' }
  })
  const doc = co.documentId ? db.documents.find((d) => d.id === co.documentId) : undefined
  const signedRev = doc ? db.revisions.find((r) => r.documentId === doc.id && r.purpose === 'Signed' && r.status === 'current') : undefined
  return {
    ...rowOf(db, co),
    project: {
      id: project.id,
      code: project.code,
      name: project.name,
      number: project.number,
      clientName: db.organizations.find((o) => o.id === project.clientOrgId)?.name ?? '',
    },
    sourceIssue: issue ? { id: issue.id, number: issueNumber(issue.seq), title: issue.title } : null,
    sourceRfi: rfi ? { id: rfi.id, number: rfiNumber(rfi.seq), subject: rfi.subject, link: rfiLink(rfi) } : null,
    irLines: irLineNumbers(db, co),
    requiredSteps: required,
    steps,
    canApprove: co.status === 'review' ? steps.filter((s) => s.decision !== 'approved' && canApproveStep(db, me, co, s.step)).map((s) => s.step) : [],
    actions: availableActions(db, me, co),
    clientNames: clientMembers(db, co.projectId).map((uid) => name(uid) ?? ''),
    signedRevisionId: signedRev?.id ?? null,
    history: db.activity
      .filter((a) => a.entity === 'changeOrder' && a.entityId === co.id)
      .sort((a, b) => b.at.localeCompare(a.at))
      .map((a) => ({ id: a.id, at: a.at, actorName: name(a.actorId) ?? 'Unknown', text: describeEntry(a) })),
    submitBlockers: submitBlockers(co),
  }
}

export async function getChangeOrder(id: Id): Promise<ChangeOrderDetail | null> {
  await latency()
  const db = read()
  const me = requireInternal(db)
  if (!db.changeOrders.some((c) => c.id === id)) return null
  return buildChangeOrderDetail(db, id, me)
}

// ---------- Writes: request and pricing ----------

export interface NewChangeOrder {
  projectId: Id
  title: string
  scope?: string
  reason: ChangeOrderReason
  source: ChangeOrderSource
  scheduleDays?: number
}

/** Anyone on the Div side can request a CO, including from the field. */
export async function createChangeOrder(input: NewChangeOrder): Promise<ChangeOrder> {
  await latency()
  const title = input.title.trim()
  if (!title) throw new Error('Give the change order a title')
  return write((db) => {
    const me = requireInternal(db)
    const project = projectOf(db, input.projectId)
    const at = new Date().toISOString()
    const co: ChangeOrder = {
      id: newId('co'),
      projectId: project.id,
      number: nextChangeOrderNumber(db, project.id),
      title,
      scope: input.scope?.trim() ?? '',
      reason: input.reason,
      source: input.source,
      status: 'requested',
      scheduleDays: Math.max(0, Math.round(input.scheduleDays ?? 0)),
      lines: [],
      requestedById: me.id,
      requestedAt: at,
      round: 0,
      approvals: [],
      documentId: null,
      sentAt: null,
      sentById: null,
      clientDecidedAt: null,
      clientDecidedById: null,
      signatureName: null,
      declineReason: null,
      d365: null,
      updatedAt: at,
    }
    db.changeOrders.push(co)
    audit(db, co, me.id, 'created', undefined, undefined, undefined, at)
    if (co.source.issueId) {
      const issue = db.issues.find((i) => i.id === co.source.issueId)
      if (issue)
        db.activity.push({ id: newId('a'), entity: 'issue', entityId: issue.id, projectId: issue.projectId, actorId: me.id, action: 'updated', field: 'changeOrder', oldValue: null, newValue: co.number, at })
    }
    if (co.source.rfiId) {
      const rfi = db.rfis.find((r) => r.id === co.source.rfiId && r.projectId === co.projectId)
      if (!rfi) throw new Error('That RFI is not on this project')
      co.source = { ...co.source, kind: 'rfi', ref: rfiNumber(rfi.seq) }
      db.activity.push({
        id: newId('a'),
        entity: 'rfi',
        entityId: rfi.id,
        projectId: rfi.projectId,
        actorId: me.id,
        action: 'updated',
        field: 'changeOrder',
        oldValue: null,
        newValue: co.number,
        at,
      })
    }
    // A field request goes to the PM to price
    if (project.pmId !== me.id)
      notify(db, {
        event: 'changeOrder.submitted',
        recipientIds: [project.pmId],
        actorId: me.id,
        title: `${me.name} requested ${co.number}: ${co.title}`,
        body: `${CHANGE_ORDER_SOURCE_LABEL[co.source.kind]}${co.source.ref ? ` ${co.source.ref}` : ''}. Needs scope and pricing.`,
        link: changeOrderLink(co),
        projectId: co.projectId,
        at,
      })
    return co
  })
}

const EDITABLE: ChangeOrderStatus[] = ['requested', 'pricing']

function requireEditable(co: ChangeOrder) {
  if (!EDITABLE.includes(co.status)) throw new Error('Reopen the change order for pricing before you change it')
}

export interface ChangeOrderPatch {
  title?: string
  scope?: string
  reason?: ChangeOrderReason
  scheduleDays?: number
}

export async function updateChangeOrder(id: Id, patch: ChangeOrderPatch): Promise<void> {
  await latency()
  write((db) => {
    const co = findCo(db, id)
    const me = requireManager(db, co.projectId)
    requireEditable(co)
    const at = new Date().toISOString()
    ;(Object.keys(patch) as (keyof ChangeOrderPatch)[]).forEach((k) => {
      let v = patch[k]
      if (v === undefined) return
      if (typeof v === 'string') v = v.trim()
      if (k === 'title' && !v) throw new Error('Give the change order a title')
      if (k === 'scheduleDays') v = Math.max(0, Math.round(Number(v)))
      if (co[k] === v) return
      audit(db, co, me.id, 'updated', k, String(co[k]), String(v), at)
      Object.assign(co, { [k]: v })
    })
    if (co.status === 'requested') setStatus(db, co, me.id, 'pricing', at)
    co.updatedAt = at
  })
}

export type ChangeOrderLineInput = Omit<ChangeOrderLine, 'id' | 'unit'> & { id?: Id }

/** Fill in units and default rates. Labor takes the standard rate; equipment sells at the default margin. */
export function normalizeLine(input: ChangeOrderLineInput): Omit<ChangeOrderLine, 'id'> {
  const qty = Number(input.qty)
  if (!input.description.trim()) throw new Error('Describe the line')
  if (!(qty > 0)) throw new Error('Quantity must be more than zero')
  if (input.kind === 'labor') {
    const role = input.laborRole ?? 'Install tech'
    const rate = LABOR_RATES[role]
    return {
      kind: 'labor',
      description: input.description.trim(),
      laborRole: role,
      qty,
      unit: 'hr',
      unitCost: input.unitCost > 0 ? cents(input.unitCost) : rate.cost,
      unitPrice: input.unitPrice > 0 ? cents(input.unitPrice) : rate.price,
    }
  }
  const unitCost = cents(Math.max(0, Number(input.unitCost) || 0))
  const unitPrice = Number(input.unitPrice) > 0 ? cents(input.unitPrice) : priceFromMargin(unitCost)
  return {
    kind: input.kind,
    description: input.description.trim(),
    manufacturer: input.manufacturer?.trim() || null,
    partNumber: input.partNumber?.trim() || null,
    qty,
    unit: input.kind === 'equipment' ? 'ea' : 'lot',
    unitCost,
    unitPrice,
    irLineId: input.kind === 'equipment' ? (input.irLineId ?? null) : null,
  }
}

/** Add a line, or change one when input.id is set */
export async function saveChangeOrderLine(id: Id, input: ChangeOrderLineInput): Promise<void> {
  await latency()
  write((db) => {
    const co = findCo(db, id)
    const me = requireManager(db, co.projectId)
    requireEditable(co)
    const line = normalizeLine(input)
    const at = new Date().toISOString()
    if (input.id) {
      const i = co.lines.findIndex((l) => l.id === input.id)
      if (i < 0) throw new Error('Line not found')
      co.lines[i] = { ...line, id: input.id }
      audit(db, co, me.id, 'updated', 'lines', null, `Changed line: ${line.description}`, at)
    } else {
      co.lines.push({ ...line, id: newId('col') })
      audit(db, co, me.id, 'updated', 'lines', null, `Added ${line.kind} line: ${line.description}`, at)
    }
    if (co.status === 'requested') setStatus(db, co, me.id, 'pricing', at)
    co.updatedAt = at
  })
}

export async function removeChangeOrderLine(id: Id, lineId: Id): Promise<void> {
  await latency()
  write((db) => {
    const co = findCo(db, id)
    const me = requireManager(db, co.projectId)
    requireEditable(co)
    const line = co.lines.find((l) => l.id === lineId)
    if (!line) throw new Error('Line not found')
    co.lines = co.lines.filter((l) => l.id !== lineId)
    audit(db, co, me.id, 'updated', 'lines', null, `Removed line: ${line.description}`)
    co.updatedAt = new Date().toISOString()
  })
}

// ---------- Writes: internal approval ----------

export async function submitChangeOrder(id: Id): Promise<void> {
  await latency()
  write((db) => {
    const co = findCo(db, id)
    const me = requireManager(db, co.projectId)
    requireEditable(co)
    const blockers = submitBlockers(co)
    if (blockers.length) throw new Error(blockers[0])
    const at = new Date().toISOString()
    co.round += 1
    setStatus(db, co, me.id, 'review', at)
    const steps = requiredApprovalSteps(co)
    const t = changeOrderTotals(co)
    notify(db, {
      event: 'changeOrder.submitted',
      recipientIds: steps.flatMap((s) => approversFor(db, co, s)),
      actorId: me.id,
      title: `Approve ${co.number}: ${co.title}`,
      body: `${me.name} submitted ${usd(t.price)} at ${Math.round(t.marginPct * 100)}% margin. Needs ${steps.map((s) => APPROVAL_STEP_LABEL[s].toLowerCase()).join(' and ')}.`,
      link: changeOrderLink(co),
      projectId: co.projectId,
      at,
    })
  })
}

export async function decideChangeOrderStep(id: Id, step: ChangeOrderApprovalStep, decision: 'approved' | 'rejected', note = ''): Promise<void> {
  await latency()
  const text = note.trim()
  if (decision === 'rejected' && !text) throw new Error('Say what needs to change')
  write((db) => {
    const co = findCo(db, id)
    const me = requireInternal(db)
    if (co.status !== 'review') throw new Error('This change order is not waiting on approval')
    if (!requiredApprovalSteps(co).includes(step)) throw new Error('This step is not needed on this change order')
    if (!canApproveStep(db, me, co, step)) throw new Error(`You cannot give ${APPROVAL_STEP_LABEL[step].toLowerCase()} on this change order`)
    if (currentApprovals(co).some((a) => a.step === step && a.decision === 'approved')) throw new Error('Already approved')
    const at = new Date().toISOString()
    co.approvals.push({ step, round: co.round, decision, byId: me.id, at, note: text })
    audit(db, co, me.id, 'updated', 'approval', null, `${decision === 'approved' ? 'Approved' : 'Sent back'} ${APPROVAL_STEP_LABEL[step].toLowerCase()}${text ? `: ${text}` : ''}`, at)
    const project = projectOf(db, co.projectId)
    const owners = [project.pmId, submitterOf(db, co) ?? '']
    if (decision === 'rejected') {
      setStatus(db, co, me.id, 'pricing', at)
      notify(db, {
        event: 'changeOrder.rejected',
        recipientIds: owners,
        actorId: me.id,
        title: `${me.name} sent back ${co.number}`,
        body: `${co.title}. "${text}"`,
        link: changeOrderLink(co),
        projectId: co.projectId,
        at,
      })
      return
    }
    const done = new Set(currentApprovals(co).filter((a) => a.decision === 'approved').map((a) => a.step))
    if (requiredApprovalSteps(co).every((s) => done.has(s))) {
      setStatus(db, co, me.id, 'approved', at)
      notify(db, {
        event: 'changeOrder.approved',
        recipientIds: owners,
        actorId: me.id,
        title: `${co.number} is approved and ready to send`,
        body: `${co.title}. ${usd(changeOrderTotals(co).price)}.`,
        link: changeOrderLink(co),
        projectId: co.projectId,
        at,
      })
    }
  })
}

/** Back to pricing: after internal approval, while in review, or after the client declined. Starts a new round. */
export async function reviseChangeOrder(id: Id): Promise<void> {
  await latency()
  write((db) => {
    const co = findCo(db, id)
    const me = requireManager(db, co.projectId)
    if (!['review', 'approved', 'declined'].includes(co.status)) throw new Error('This change order cannot be reopened')
    setStatus(db, co, me.id, 'pricing')
  })
}

export async function voidChangeOrder(id: Id, reason: string): Promise<void> {
  await latency()
  const text = reason.trim()
  if (!text) throw new Error('Say why the change order is void')
  write((db) => {
    const co = findCo(db, id)
    const me = requireManager(db, co.projectId)
    if (co.status === 'signed') throw new Error('A signed change order needs a deduct CO, not a void')
    if (co.status === 'void') return
    const at = new Date().toISOString()
    setStatus(db, co, me.id, 'void', at)
    audit(db, co, me.id, 'updated', 'voidReason', null, text, at)
    closeOutDocument(db, co)
  })
}

// ---------- Writes: the client ----------

const usd = (n: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n)

/** Add a revision to the CO document, superseding the current one. */
function issueRevision(db: DemoDatabase, co: ChangeOrder, purpose: 'Draft' | 'Signed', actorId: Id, at: string, changeSummary: string) {
  const project = projectOf(db, co.projectId)
  let doc = co.documentId ? db.documents.find((d) => d.id === co.documentId) : undefined
  if (!doc) {
    doc = { id: newId('d'), projectId: co.projectId, type: 'Change Order', number: co.number, title: co.title, sharePointItemId: '', currentRevisionId: null }
    doc.sharePointItemId = `sp-${doc.id}`
    db.documents.push(doc)
    co.documentId = doc.id
  }
  doc.title = co.title
  const revs = db.revisions.filter((r) => r.documentId === doc.id)
  revs.forEach((r) => {
    if (r.status === 'current') r.status = 'superseded'
  })
  const drafts = revs.filter((r) => r.purpose === 'Draft').length
  const rev: DocumentRevision = {
    id: newId('rev'),
    documentId: doc.id,
    label: purpose === 'Signed' ? 'Signed' : drafts ? `Draft ${drafts + 1}` : 'Draft',
    purpose,
    status: 'current',
    issuedById: actorId,
    issuedAt: at,
    changeSummary,
    sharePointVersionId: `${revs.length + 1}.0`,
    value: changeOrderTotals(co).price,
    fileName: `${project.code} ${co.number} ${co.title}${purpose === 'Signed' ? ' signed' : ''}.pdf`,
  }
  db.revisions.push(rev)
  doc.currentRevisionId = rev.id
  db.activity.push({ id: newId('a'), entity: 'document', entityId: doc.id, projectId: co.projectId, actorId, action: 'revised', field: 'revision', oldValue: null, newValue: rev.label, at })
  return rev
}

/** The CO is off the table: void the draft revision and take it out of the financial log. */
function closeOutDocument(db: DemoDatabase, co: ChangeOrder) {
  if (!co.documentId) return
  db.revisions.filter((r) => r.documentId === co.documentId && r.status === 'current' && r.purpose === 'Draft').forEach((r) => (r.status = 'void'))
  db.billingLines = db.billingLines.filter((l) => l.documentId !== co.documentId)
}

function ensureBillingLine(db: DemoDatabase, co: ChangeOrder) {
  if (!co.documentId || db.billingLines.some((l) => l.documentId === co.documentId)) return
  const coLines = db.billingLines.filter((l) => l.projectId === co.projectId && l.kind === 'changeOrder')
  db.billingLines.push({
    id: newId('bl'),
    projectId: co.projectId,
    kind: 'changeOrder',
    label: co.number,
    percentOfContract: null,
    documentId: co.documentId,
    contractStatus: 'Pending',
    invoiced: 0,
    paid: 0,
    sortOrder: 10 + coLines.length,
  })
}

/** Issue the CO document to the client and ask for a signature in the portal. */
export async function sendChangeOrderToClient(id: Id, note = ''): Promise<void> {
  await latency()
  write((db) => {
    const co = findCo(db, id)
    const me = requireManager(db, co.projectId)
    if (co.status !== 'approved') throw new Error('Finish internal approval before sending')
    const clients = clientMembers(db, co.projectId)
    if (!clients.length) throw new Error('No client contact has portal access on this project yet')
    const at = new Date().toISOString()
    issueRevision(db, co, 'Draft', me.id, at, note.trim() || 'Sent to owner for signature')
    ensureBillingLine(db, co)
    co.sentAt = at
    co.sentById = me.id
    co.declineReason = null
    setStatus(db, co, me.id, 'sent', at)
    notify(db, {
      event: 'changeOrder.sent',
      recipientIds: clients,
      actorId: me.id,
      title: `Please review ${co.number}: ${co.title}`,
      body: `${me.name} sent a change order for ${usd(changeOrderTotals(co).price)}${note.trim() ? `. ${note.trim()}` : ''}`,
      link: portalChangeOrderLink(co),
      projectId: co.projectId,
      at,
    })
  })
}

/** Mock of the D365 contract sync. The real one posts a project contract line and the CO's IR lines. */
export async function syncChangeOrderToD365(id: Id): Promise<string> {
  await latency()
  return write((db) => {
    const co = findCo(db, id)
    const me = requireManager(db, co.projectId)
    if (co.status !== 'signed') throw new Error('Only signed change orders go to D365')
    if (co.d365) return co.d365.number
    const project = projectOf(db, co.projectId)
    const at = new Date().toISOString()
    co.d365 = { number: `${project.number}-${co.number}`, syncedAt: at, syncedById: me.id }
    audit(db, co, me.id, 'updated', 'd365', null, co.d365.number, at)
    const added = pushChangeOrderToIr(db, co, me.name)
    if (added.length) audit(db, co, me.id, 'updated', 'irLines', null, `${added.length} added to Items Required`, at)
    co.updatedAt = at
    return co.d365.number
  })
}

// ---------- D365 Items Required ----------

/** The IR task and quote section tag for a CO: CO-001 is CO-01 on the IR, the way Div's D365 records it. */
export function irTagFor(coNumber: string): string {
  const n = Number(coNumber.replace(/\D/g, '')) || 0
  return `CO-${String(n).padStart(2, '0')}`
}

const partKey = (p: string | null | undefined) => (p ?? '').trim().toUpperCase()

/**
 * Put a signed CO's equipment on the project's D365 Items Required list. An
 * equipment line already on the IR under this CO (same tag and part number) is
 * linked; the rest are added as new IR lines under one WBS task. Labor and other
 * lines stay off the IR. Returns the lines it added. Call inside write().
 */
export function pushChangeOrderToIr(db: DemoDatabase, co: ChangeOrder, modifiedBy = 'D365 sync') {
  const tag = irTagFor(co.number)
  const ir = db.itemRequirements.filter((l) => l.projectId === co.projectId)
  const coLines = ir.filter((l) => l.crmSystem === tag)
  const pending: ChangeOrderLine[] = []
  for (const line of co.lines) {
    if (line.kind !== 'equipment') continue
    if (line.irLineId && ir.some((l) => l.id === line.irLineId)) continue
    const match = coLines.find((l) => partKey(l.partNumber) === partKey(line.partNumber) && !co.lines.some((x) => x.irLineId === l.id))
    if (match) line.irLineId = match.id
    else pending.push(line)
  }
  if (!pending.length) return []
  const wbsId = coLines[0]?.wbsId ?? String(ir.reduce((m, l) => Math.max(m, Number(l.wbsId) || 0), 0) + 1)
  const added = appendIrLines(
    db,
    co.projectId,
    pending.map((l) => ({
      manufacturer: l.manufacturer ?? '',
      partNumber: l.partNumber ?? '',
      description: `${l.description} (${co.number})`,
      qty: l.qty,
      unitCost: l.unitCost,
      unitPrice: l.unitPrice,
      task: coLines[0]?.task ?? `${tag} ${co.title}`,
      wbsId,
      crmSystem: tag,
      wbsNotes: `Added by ${co.number}, signed by owner`,
    })),
    modifiedBy,
  )
  pending.forEach((l, i) => (l.irLineId = added[i].id))
  return added
}

/** IR line numbers for a CO's linked lines, keyed by CO line id. */
export function irLineNumbers(db: DemoDatabase, co: ChangeOrder): Record<Id, number> {
  const out: Record<Id, number> = {}
  for (const l of co.lines) {
    const ir = l.irLineId ? db.itemRequirements.find((x) => x.id === l.irLineId) : undefined
    if (ir) out[l.id] = ir.lineNumber
  }
  return out
}

// ---------- Client portal ----------

/** What the client sees: sell prices only. No cost, margin, labor rates by role or internal approvals. */
export interface PortalChangeOrder {
  id: Id
  projectId: Id
  number: string
  title: string
  scope: string
  reason: ChangeOrderReason
  status: Extract<ChangeOrderStatus, 'sent' | 'signed' | 'declined'>
  scheduleDays: number
  lines: { id: Id; description: string; qty: number; unit: string; unitPrice: number; extPrice: number }[]
  total: number
  sentAt: string
  sentByName: string
  decidedAt: string | null
  signatureName: string | null
  declineReason: string | null
}

const CLIENT_STATUSES = ['sent', 'signed', 'declined']

function portalView(db: DemoDatabase, co: ChangeOrder): PortalChangeOrder {
  return {
    id: co.id,
    projectId: co.projectId,
    number: co.number,
    title: co.title,
    scope: co.scope,
    reason: co.reason,
    status: co.status as PortalChangeOrder['status'],
    scheduleDays: co.scheduleDays,
    lines: co.lines.map((l) => ({
      id: l.id,
      description: l.kind === 'labor' ? `${l.laborRole ?? 'Labor'}: ${l.description}` : l.description,
      qty: l.qty,
      unit: l.unit,
      unitPrice: l.unitPrice,
      extPrice: cents(l.qty * l.unitPrice),
    })),
    total: changeOrderTotals(co).price,
    sentAt: co.sentAt ?? co.updatedAt,
    sentByName: db.users.find((u) => u.id === co.sentById)?.name ?? '',
    decidedAt: co.clientDecidedAt,
    signatureName: co.signatureName,
    declineReason: co.declineReason,
  }
}

function requireClientCo(db: DemoDatabase, id: Id) {
  const me = requireCurrentUser()
  if (!isClientUser(me, db)) throw new Error('The portal is for client accounts')
  const co = db.changeOrders.find((c) => c.id === id)
  // Unknown and not shared look the same
  if (!co || !CLIENT_STATUSES.includes(co.status) || !clientProjectIds(db, me).has(co.projectId)) throw new Error('Change order not found')
  return { me, co }
}

export async function listPortalChangeOrders(projectId: Id): Promise<PortalChangeOrder[]> {
  await latency()
  const db = read()
  const me = requireCurrentUser()
  if (!isClientUser(me, db)) throw new Error('The portal is for client accounts')
  if (!clientProjectIds(db, me).has(projectId)) throw new Error('Project not found')
  const rank = { sent: 0, signed: 1, declined: 2 }
  return db.changeOrders
    .filter((c) => c.projectId === projectId && CLIENT_STATUSES.includes(c.status))
    .map((c) => portalView(db, c))
    .sort((a, b) => rank[a.status] - rank[b.status] || a.number.localeCompare(b.number))
}

export async function getPortalChangeOrder(id: Id): Promise<PortalChangeOrder> {
  await latency()
  const db = read()
  return portalView(db, requireClientCo(db, id).co)
}

export type PortalChangeOrderDecision = { decision: 'approved'; signatureName: string } | { decision: 'declined'; reason: string }

/** The client approves and signs with a typed name, or declines with a reason. */
export async function decidePortalChangeOrder(id: Id, input: PortalChangeOrderDecision): Promise<void> {
  await latency()
  write((db) => {
    const { me, co } = requireClientCo(db, id)
    if (co.status !== 'sent') throw new Error('This change order is not waiting on you')
    const at = new Date().toISOString()
    const project = projectOf(db, co.projectId)
    const team = [project.pmId, co.sentById ?? '', ...currentApprovals(co).map((a) => a.byId)]
    co.clientDecidedAt = at
    co.clientDecidedById = me.id
    if (input.decision === 'approved') {
      const sig = input.signatureName.trim()
      if (sig.length < 3) throw new Error('Type your full name to sign')
      co.signatureName = sig
      setStatus(db, co, me.id, 'signed', at)
      issueRevision(db, co, 'Signed', me.id, at, `Signed by ${sig} in the client portal`)
      notify(db, {
        event: 'changeOrder.signed',
        recipientIds: team,
        actorId: me.id,
        title: `${me.name} signed ${co.number}`,
        body: `${co.title}. ${usd(changeOrderTotals(co).price)}. Sync it to D365 to add it to the contract.`,
        link: changeOrderLink(co),
        projectId: co.projectId,
        at,
      })
    } else {
      const reason = input.reason.trim()
      if (!reason) throw new Error('Tell the team why, so they can revise it')
      co.declineReason = reason
      setStatus(db, co, me.id, 'declined', at)
      closeOutDocument(db, co)
      notify(db, {
        event: 'changeOrder.declined',
        recipientIds: team,
        actorId: me.id,
        title: `${me.name} declined ${co.number}`,
        body: `${co.title}. "${reason}"`,
        link: changeOrderLink(co),
        projectId: co.projectId,
        at,
      })
    }
  })
}

/** Change orders started from an issue, for the issue page */
export async function listChangeOrdersForIssue(issueId: Id): Promise<ChangeOrderRow[]> {
  await latency()
  const db = read()
  requireInternal(db)
  return db.changeOrders.filter((c) => c.source.issueId === issueId).map((c) => rowOf(db, c))
}

export async function listChangeOrdersForRfi(rfiId: Id): Promise<ChangeOrderRow[]> {
  await latency()
  const db = read()
  requireInternal(db)
  return db.changeOrders.filter((c) => c.source.rfiId === rfiId).map((c) => rowOf(db, c))
}
