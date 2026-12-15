import { latency, newId, read, write } from '../store'
import type { DemoDatabase, Id, InboundEmail, PoLine, Project, PurchaseOrder, Shipment, ShipmentStatus } from '../types'
import { daysPast, shiftISO, todayISO } from '@/lib/dates'
import { notify } from './notify'
import { requireCurrentUser } from './session'
import { projectRefOf } from '@/lib/projectRef'

// ---------- Late detection ----------

/** Statuses where the gear is on site, so it can no longer be late. */
export const ARRIVED_STATUSES: ShipmentStatus[] = ['Delivered', 'Received']
export const isArrived = (s: ShipmentStatus) => ARRIVED_STATUSES.includes(s)

export type LateReason = 'delayed' | 'eta after needed by' | 'not shipped' | 'no eta' | null

export interface Lateness {
  late: boolean
  reason: LateReason
  /** Days the gear lands after the needed by date. 0 when unknown or on time. */
  daysLate: number
}

/**
 * Is this shipment going to miss the PO's needed by date?
 * Late when the carrier or vendor reports Delayed, when the ETA lands after
 * the needed by date, or when the needed by date has passed with no ETA.
 */
export function shipmentLateness(
  shipment: Pick<Shipment, 'status' | 'eta'>,
  neededBy: string,
  today: string = todayISO(),
): Lateness {
  if (isArrived(shipment.status)) return { late: false, reason: null, daysLate: 0 }
  const etaGap = shipment.eta ? Math.max(0, daysPast(neededBy, shipment.eta)) : 0
  if (shipment.status === 'Delayed') return { late: true, reason: 'delayed', daysLate: etaGap }
  if (shipment.eta && etaGap > 0) return { late: true, reason: 'eta after needed by', daysLate: etaGap }
  if (!shipment.eta && daysPast(neededBy, today) > 0)
    return { late: true, reason: shipment.status === 'Ordered' ? 'not shipped' : 'no eta', daysLate: daysPast(neededBy, today) }
  return { late: false, reason: null, daysLate: 0 }
}

export function lateLabel(l: Lateness): string {
  if (!l.late) return ''
  if (l.reason === 'delayed') return l.daysLate > 0 ? `Lands ${l.daysLate}d after needed by` : 'Vendor reports a delay'
  if (l.reason === 'eta after needed by') return `ETA ${l.daysLate}d after needed by`
  if (l.reason === 'no eta') return `No ETA, needed ${l.daysLate}d ago`
  return `Not shipped, needed ${l.daysLate}d ago`
}

// ---------- Mock carrier tracking ----------

/** Public tracking page for a carrier. The demo tracking numbers are fictional. */
export function carrierTrackingUrl(carrier: string, trackingNumber: string): string {
  const t = encodeURIComponent(trackingNumber)
  switch (carrier) {
    case 'UPS':
      return `https://www.ups.com/track?tracknum=${t}`
    case 'FedEx':
      return `https://www.fedex.com/fedextrack/?trknbr=${t}`
    case 'USPS':
      return `https://tools.usps.com/go/TrackConfirmAction?tLabels=${t}`
    case 'DHL':
      return `https://www.dhl.com/us-en/home/tracking/tracking-express.html?submit=1&tracking-id=${t}`
    case 'Estes Freight':
      return `https://www.estes-express.com/myestes/shipment-tracking/?type=PRO&query=${t}`
    case 'R+L Carriers':
      return `https://www.rlcarriers.com/freight/shipping/shipment-tracing?pro=${t}`
    case 'Old Dominion':
      return `https://www.odfl.com/us/en/tools/trace-track-ltl-freight/trace.html?proNumbers=${t}`
    default:
      return `https://www.google.com/search?q=${encodeURIComponent(`${carrier} tracking ${trackingNumber}`)}`
  }
}

export interface TrackingEvent {
  date: string
  label: string
  location: string
  done: boolean
}

const HUBS: Record<string, string[]> = {
  UPS: ['Louisville, KY', 'Hodgkins, IL'],
  FedEx: ['Memphis, TN', 'Indianapolis, IN'],
  'R+L Carriers': ['Wilmington, OH', 'Atlanta, GA'],
  'Estes Freight': ['Richmond, VA', 'Charlotte, NC'],
  'Old Dominion': ['Thomasville, NC', 'Nashville, TN'],
}

/**
 * Mock of the carrier tracking API. Builds a believable scan history from the
 * shipment's dates. Replaced by real carrier lookups later with the same shape.
 */
export async function fetchCarrierTracking(shipmentId: Id): Promise<TrackingEvent[]> {
  await latency()
  const db = read()
  const s = db.shipments.find((x) => x.id === shipmentId)
  if (!s || !s.shipDate) return []
  const project = s.poId ? projectForPo(db, s.poId) : db.projects.find((p) => p.id === s.projectId)
  const city = project?.siteAddress.split(',').slice(-2).join(',').trim() || 'Job site'
  const [hubA, hubB] = HUBS[s.carrier] ?? ['Origin hub', 'Regional hub']
  const today = todayISO()
  const end = s.deliveredDate ?? s.eta ?? shiftISO(s.shipDate, 5)
  const mid = (a: string, b: string, f: number) => shiftISO(a, Math.round(Math.max(0, daysPast(a, b)) * f))
  const steps: TrackingEvent[] = [
    { date: s.shipDate, label: 'Picked up', location: hubA, done: true },
    { date: mid(s.shipDate, end, 0.4), label: 'Departed facility', location: hubA, done: false },
    { date: mid(s.shipDate, end, 0.75), label: 'Arrived at regional hub', location: hubB, done: false },
  ]
  if (s.status === 'Delayed') steps.push({ date: mid(s.shipDate, today, 1), label: 'Exception: shipment delayed', location: hubB, done: true })
  steps.forEach((e) => (e.done = e.done || e.date <= today))
  steps.push({ date: end, label: s.deliveredDate ? 'Delivered to job site' : 'Estimated delivery', location: city, done: !!s.deliveredDate })
  return steps
}

// ---------- Views ----------

export interface ShipmentView extends Shipment {
  lateness: Lateness
  trackingUrl: string | null
}

export interface PurchaseOrderLineView extends PoLine {
  /** Line number on the D365 Items Required, null when the line is not on the IR */
  irLineNumber: number | null
}

export interface PurchaseOrderView extends PurchaseOrder {
  projectCode: string
  projectName: string
  lines: PurchaseOrderLineView[]
  shipments: ShipmentView[]
  orderedQty: number
  receivedQty: number
  /** Worst lateness across the PO's shipments */
  lateness: Lateness
}

function projectForPo(db: DemoDatabase, poId: Id): Project | undefined {
  const po = db.purchaseOrders.find((p) => p.id === poId)
  return po ? db.projects.find((p) => p.id === po.projectId) : undefined
}

function viewShipment(s: Shipment, po: PurchaseOrder, today: string): ShipmentView {
  return {
    ...s,
    lateness: shipmentLateness(s, po.neededBy, today),
    trackingUrl: s.trackingNumber ? carrierTrackingUrl(s.carrier, s.trackingNumber) : null,
  }
}

function worst(ls: Lateness[]): Lateness {
  return ls.filter((l) => l.late).sort((a, b) => b.daysLate - a.daysLate)[0] ?? { late: false, reason: null, daysLate: 0 }
}

function viewPo(db: DemoDatabase, po: PurchaseOrder, today: string): PurchaseOrderView {
  const project = db.projects.find((p) => p.id === po.projectId)
  const lines = db.poLines
    .filter((l) => l.poId === po.id)
    .map((l) => ({ ...l, irLineNumber: (l.irLineId && db.itemRequirements.find((x) => x.id === l.irLineId)?.lineNumber) || null }))
  const shipments = db.shipments.filter((s) => s.poId === po.id).map((s) => viewShipment(s, po, today))
  return {
    ...po,
    projectCode: project?.code ?? '',
    projectName: project?.name ?? '',
    lines,
    shipments,
    orderedQty: lines.reduce((n, l) => n + l.qty, 0),
    receivedQty: lines.reduce((n, l) => n + l.receivedQty, 0),
    lateness: worst(shipments.map((s) => s.lateness)),
  }
}

/** POs with their lines and shipments. Late POs first, then by needed by date. */
export async function listPurchaseOrders(projectId?: Id): Promise<PurchaseOrderView[]> {
  await latency()
  const db = read()
  const today = todayISO()
  return db.purchaseOrders
    .filter((p) => !projectId || p.projectId === projectId)
    .map((p) => viewPo(db, p, today))
    .sort((a, b) => Number(b.lateness.late) - Number(a.lateness.late) || a.neededBy.localeCompare(b.neededBy))
}

/** Tracking added to a project with no PO (beta), newest first. */
export async function listProjectShipmentsWithoutPo(projectId: Id): Promise<ShipmentView[]> {
  await latency()
  const db = read()
  const today = todayISO()
  return db.shipments
    .filter((s) => !s.poId && s.projectId === projectId)
    .map((s) => ({
      ...s,
      // No PO means no needed by date: only a Delayed status makes it late
      lateness: shipmentLateness(s, s.eta ?? today, today),
      trackingUrl: s.trackingNumber ? carrierTrackingUrl(s.carrier, s.trackingNumber) : null,
    }))
    .sort((a, b) => (b.shipDate ?? '').localeCompare(a.shipDate ?? ''))
}

export interface ShipmentListItem extends ShipmentView {
  po: PurchaseOrder
  projectCode: string
  projectName: string
  lines: PoLine[]
}

export interface ShipmentFilter {
  projectId?: Id
  /** true: not yet on site. false: delivered or received. */
  open?: boolean
}

export async function listShipments(filter: ShipmentFilter = {}): Promise<ShipmentListItem[]> {
  await latency()
  const db = read()
  const today = todayISO()
  return db.shipments
    .filter((s) => s.poId)
    .map((s) => {
      const po = db.purchaseOrders.find((p) => p.id === s.poId)!
      const project = db.projects.find((p) => p.id === po.projectId)
      return {
        ...viewShipment(s, po, today),
        po,
        projectCode: project?.code ?? '',
        projectName: project?.name ?? '',
        lines: db.poLines.filter((l) => s.lineIds.includes(l.id)),
      }
    })
    .filter((s) => !filter.projectId || s.po.projectId === filter.projectId)
    .filter((s) => filter.open === undefined || isArrived(s.status) !== filter.open)
    .sort((a, b) => (a.eta ?? '9999').localeCompare(b.eta ?? '9999'))
}

// ---------- Rack and room view ----------

export interface RoomLine extends PoLine {
  poNumber: string
  vendor: string
  status: ShipmentStatus | null
  eta: string | null
  late: boolean
}

export interface RoomReceipt {
  room: string
  lines: RoomLine[]
  orderedQty: number
  receivedQty: number
  lateLines: number
}

/** What has arrived for each room, from PO lines and their shipments. */
export async function listRoomReceipts(projectId: Id): Promise<RoomReceipt[]> {
  await latency()
  const db = read()
  const today = todayISO()
  const rooms = new Map<string, RoomReceipt>()
  db.purchaseOrders
    .filter((p) => p.projectId === projectId)
    .forEach((po) => {
      db.poLines
        .filter((l) => l.poId === po.id)
        .forEach((line) => {
          const s = db.shipments.find((x) => x.poId === po.id && x.lineIds.includes(line.id))
          const late = s ? shipmentLateness(s, po.neededBy, today).late : false
          const room = rooms.get(line.room) ?? { room: line.room, lines: [], orderedQty: 0, receivedQty: 0, lateLines: 0 }
          room.lines.push({ ...line, poNumber: po.number, vendor: po.vendor, status: s?.status ?? null, eta: s?.eta ?? null, late })
          room.orderedQty += line.qty
          room.receivedQty += line.receivedQty
          if (late) room.lateLines += 1
          rooms.set(line.room, room)
        })
    })
  return [...rooms.values()].sort((a, b) => b.lateLines - a.lateLines || a.room.localeCompare(b.room))
}

// ---------- Inbound email queue ----------

export async function listInboundEmails(filter: { reviewStatus?: InboundEmail['reviewStatus'] } = {}): Promise<InboundEmail[]> {
  await latency()
  return read()
    .inboundEmails.filter((e) => !filter.reviewStatus || e.reviewStatus === filter.reviewStatus)
    .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
}

export interface PoSuggestion {
  poId: Id
  score: number
  why: string
}

/**
 * Rank POs that an inbound email probably belongs to: PO number first, then a
 * part number on the PO, the vendor, or the project name in the text.
 */
export function suggestPurchaseOrders(db: DemoDatabase, email: InboundEmail): PoSuggestion[] {
  const text = `${email.subject} ${email.body}`.toLowerCase()
  const out: PoSuggestion[] = []
  for (const po of db.purchaseOrders) {
    const reasons: string[] = []
    let score = 0
    if (email.extracted.poNumber === po.number || text.includes(po.number.toLowerCase())) {
      score += 100
      reasons.push('PO number')
    }
    const parts = db.poLines.filter((l) => l.poId === po.id && l.receivedQty < l.qty && text.includes(l.partNumber.toLowerCase()))
    if (parts.length) {
      score += 40
      reasons.push(`part ${parts[0].partNumber}`)
    }
    if (email.extracted.vendor && email.extracted.vendor === po.vendor) {
      score += 30
      reasons.push('vendor')
    }
    const project = db.projects.find((p) => p.id === po.projectId)
    const projectWords = project?.name.split(' ').slice(0, 2).join(' ').toLowerCase()
    if (projectWords && text.includes(projectWords)) {
      score += 20
      reasons.push('project name')
    }
    const shipments = db.shipments.filter((s) => s.poId === po.id)
    if (score > 0 && shipments.some((s) => !isArrived(s.status))) score += 5
    // A new tracking number most likely belongs to a PO that has not shipped yet
    if (score > 0 && email.extracted.trackingNumber && shipments.some((s) => s.status === 'Ordered')) score += 10
    if (score > 0) out.push({ poId: po.id, score, why: `Matches ${reasons.length > 1 ? `${reasons.slice(0, -1).join(', ')} and ${reasons.at(-1)}` : reasons[0]}` })
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 5)
}

export interface InboundEmailView extends InboundEmail {
  suggestions: PoSuggestion[]
}

/** Emails waiting for a person to match or ignore, with suggested POs. */
export async function listEmailReviewQueue(): Promise<InboundEmailView[]> {
  await latency()
  const db = read()
  return db.inboundEmails
    .filter((e) => e.reviewStatus === 'needs review')
    .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
    .map((e) => ({ ...e, suggestions: suggestPurchaseOrders(db, e) }))
}

const BACKORDER = /back ?order|delayed|new ship date/i
const SHIPMENT_FIELDS: (keyof Shipment)[] = ['status', 'carrier', 'trackingNumber', 'shipDate', 'eta']

/**
 * Match an inbound email to a PO. Updates the PO's shipment from the email's
 * extracted fields (or adds one when the email carries a new tracking number),
 * links the email as its source and takes it out of the review queue.
 */
export async function matchInboundEmail(emailId: Id, poId: Id): Promise<Shipment | null> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const email = db.inboundEmails.find((e) => e.id === emailId)
    if (!email) throw new Error('Email not found')
    const po = db.purchaseOrders.find((p) => p.id === poId)
    if (!po) throw new Error('PO not found')
    return applyEmailToPo(db, me.id, email, po)
  })
}

/** Shared by matching from the queue and auto matching a forwarded email. Call inside write(). */
export function applyEmailToPo(db: DemoDatabase, actorId: Id, email: InboundEmail, po: PurchaseOrder): Shipment | null {
  const nowIso = new Date().toISOString()
  const today = todayISO()
  const x = email.extracted
  const onPo = db.shipments.filter((s) => s.poId === po.id)

  let shipment =
    (x.trackingNumber && onPo.find((s) => s.trackingNumber === x.trackingNumber)) ||
    (x.trackingNumber ? onPo.find((s) => s.status === 'Ordered') : onPo.find((s) => !isArrived(s.status))) ||
    null
  let created = false
  if (!shipment && x.trackingNumber) {
    const openLines = db.poLines.filter((l) => l.poId === po.id && l.receivedQty < l.qty).map((l) => l.id)
    shipment = {
      id: newId('sh'),
      poId: po.id,
      carrier: x.carrier ?? '',
      trackingNumber: '',
      shipDate: null,
      eta: null,
      deliveredDate: null,
      status: 'Ordered',
      lineIds: openLines,
      receivedById: null,
      sourceEmailId: null,
    }
    db.shipments.push(shipment)
    created = true
  }

  email.matchedPoId = po.id
  email.reviewStatus = 'matched'
  if (!shipment) return null

  const before = { ...shipment }
  const wasLate = shipmentLateness(before, po.neededBy, today).late
  if (x.trackingNumber) {
    shipment.carrier = x.carrier ?? shipment.carrier
    shipment.trackingNumber = x.trackingNumber
    shipment.shipDate = x.shipDate ?? shipment.shipDate ?? email.receivedAt.slice(0, 10)
    shipment.eta = x.eta ?? shipment.eta
    if (!isArrived(shipment.status) && shipment.status !== 'Delayed') shipment.status = shipment.eta ? 'In Transit' : 'Shipped'
  } else if (x.eta) {
    shipment.eta = x.eta
  }
  if (BACKORDER.test(`${email.subject} ${email.body}`) && !isArrived(shipment.status)) shipment.status = 'Delayed'
  shipment.sourceEmailId = email.id

  const s = shipment
  if (created) logShipment(db, s, po, actorId, 'created', nowIso)
  logShipment(db, s, po, actorId, `matched email ${email.subject}`, nowIso)
  if (!created) logShipmentChanges(db, before, s, po, actorId, nowIso)
  notifyIfNewlyLate(db, s, po, actorId, wasLate)
  return s
}

export function logShipment(db: DemoDatabase, s: Shipment, po: Pick<PurchaseOrder, 'projectId'>, actorId: Id, action: string, at = new Date().toISOString()) {
  db.activity.push({ id: newId('a'), entity: 'shipment', entityId: s.id, projectId: po.projectId, actorId, action, at })
}

/** Audit rows for each tracked shipment field that changed. */
export function logShipmentChanges(db: DemoDatabase, before: Shipment, after: Shipment, po: Pick<PurchaseOrder, 'projectId'>, actorId: Id, at = new Date().toISOString()) {
  SHIPMENT_FIELDS.filter((f) => before[f] !== after[f]).forEach((field) =>
    db.activity.push({
      id: newId('a'),
      entity: 'shipment',
      entityId: after.id,
      projectId: po.projectId,
      actorId,
      action: 'updated',
      field,
      oldValue: before[field] == null ? null : String(before[field]),
      newValue: after[field] == null ? null : String(after[field]),
      at,
    }),
  )
}

/** Send shipment.late to the PM and install leads when a shipment has just become late. */
export function notifyIfNewlyLate(db: DemoDatabase, s: Shipment, po: PurchaseOrder, actorId: Id, wasLate: boolean) {
  const now = shipmentLateness(s, po.neededBy, todayISO())
  if (!now.late || wasLate) return false
  const project = db.projects.find((p) => p.id === po.projectId)!
  notify(db, {
    event: 'shipment.late',
    recipientIds: [project.pmId, ...projectLeads(db, po.projectId)],
    actorId,
    title: `${po.number} from ${po.vendor} is late`,
    body: `${lateLabel(now)}. Needed by ${po.neededBy} for ${project.name}.`,
    link: `/projects/${projectRefOf(po.projectId)}/shipping`,
    projectId: po.projectId,
  })
  return true
}

export const projectLeads = (db: DemoDatabase, projectId: Id) =>
  db.projectMembers.filter((m) => m.projectId === projectId && m.role === 'lead').map((m) => m.userId)

export async function ignoreInboundEmail(emailId: Id): Promise<void> {
  await latency()
  write((db) => {
    const email = db.inboundEmails.find((e) => e.id === emailId)
    if (!email) throw new Error('Email not found')
    email.reviewStatus = 'ignored'
    email.matchedPoId = null
  })
}
