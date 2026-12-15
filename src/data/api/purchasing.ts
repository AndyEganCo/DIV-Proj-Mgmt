import { latency, newId, read, write } from '../store'
import type { DemoDatabase, Id, ItemPoLineStatus, PoLine, PurchaseOrder, Shipment, ShipmentStatus } from '../types'
import { todayISO } from '@/lib/dates'
import { canEditProjectIn } from './projects'
import { getCurrentUser, requireCurrentUser } from './session'
import { isArrived, logShipment, logShipmentChanges } from './shipping'

/**
 * Purchase orders entered by hand and tracking numbers added by the team.
 * D365 Items Required is the source of truth for POs once it is connected; until then the
 * project team keeps them here. Reads use listPurchaseOrders and listShipments in ./shipping.
 */

// ---------- Carriers ----------

/** Carriers people pick from. The first five link straight to the carrier's tracking page. */
export const CARRIERS = ['UPS', 'FedEx', 'USPS', 'DHL', 'Estes Freight', 'R+L Carriers', 'Old Dominion', 'Saia', 'XPO', 'Other'] as const

export const PO_STATUSES: ItemPoLineStatus[] = ['Open order', 'Received', 'Invoiced', 'Canceled']
export const SHIPMENT_STATUSES: ShipmentStatus[] = ['Ordered', 'Shipped', 'In Transit', 'Delayed', 'Delivered', 'Received']

/** Tracking number as carriers print it, without spaces or dashes, upper case. */
export const normalizeTracking = (n: string) => n.replace(/[\s-]/g, '').toUpperCase()

export interface CarrierGuess {
  carrier: string
  /** false when the format fits more than one carrier: ask the person to check it */
  sure: boolean
}

/**
 * Work out the carrier from a tracking number's format. Freight PRO numbers have no fixed
 * format, so they come back null and the person picks the carrier.
 */
export function detectCarrier(raw: string): CarrierGuess | null {
  const n = normalizeTracking(raw)
  if (!n) return null
  if (/^1Z[0-9A-Z]{16}$/.test(n)) return { carrier: 'UPS', sure: true }
  if (/^[A-Z]{2}\d{9}US$/.test(n)) return { carrier: 'USPS', sure: true }
  if (/^(420\d{5,9})?(94|93|92|95|82)\d{18,20}$/.test(n)) return { carrier: 'USPS', sure: true }
  if (/^96\d{20}$/.test(n) || /^\d{34}$/.test(n)) return { carrier: 'FedEx', sure: true }
  if (/^\d{12}$/.test(n) || /^\d{15}$/.test(n)) return { carrier: 'FedEx', sure: true }
  if (/^\d{20}$/.test(n)) return { carrier: 'FedEx', sure: false }
  if (/^(JJD|JVGL)\d{8,20}$/.test(n)) return { carrier: 'DHL', sure: true }
  if (/^\d{10}$/.test(n)) return { carrier: 'DHL', sure: false }
  return null
}

// ---------- Rights ----------

function requireEditor(db: DemoDatabase, projectId: Id) {
  const me = requireCurrentUser()
  if (!canEditProjectIn(db, getCurrentUser(), projectId)) throw new Error('Only the project team and leads change POs and shipments.')
  return me
}

const activity = (db: DemoDatabase, entity: 'purchaseOrder' | 'shipment', entityId: Id, projectId: Id, actorId: Id, action: string, extra: { field?: string; oldValue?: string | null; newValue?: string | null } = {}) =>
  db.activity.push({ id: newId('a'), entity, entityId, projectId, actorId, action, at: new Date().toISOString(), ...extra })

// ---------- Purchase orders ----------

export interface PoLineInput {
  /** Set for an item already on the PO */
  id?: Id
  partNumber: string
  description: string
  qty: number
  room: string
}

export interface PurchaseOrderInput {
  number: string
  vendor: string
  status: ItemPoLineStatus
  orderedAt: string
  neededBy: string
  notes: string
  lines: PoLineInput[]
}

const DATE = /^\d{4}-\d{2}-\d{2}$/
const PO_FIELDS = ['number', 'vendor', 'status', 'orderedAt', 'neededBy', 'notes'] as const

/** Problems with a PO form, empty when it can be saved. */
export function validatePurchaseOrder(db: Pick<DemoDatabase, 'purchaseOrders'>, projectId: Id, input: PurchaseOrderInput, id?: Id): string[] {
  const errors: string[] = []
  const number = input.number.trim()
  if (!number) errors.push('Enter the PO number.')
  else if (number.length > 40) errors.push('The PO number is too long.')
  else if (db.purchaseOrders.some((p) => p.projectId === projectId && p.id !== id && p.number.trim().toUpperCase() === number.toUpperCase()))
    errors.push(`${number} is already on this project.`)
  if (!input.vendor.trim()) errors.push('Enter the vendor.')
  if ((input.orderedAt && !DATE.test(input.orderedAt)) || (input.neededBy && !DATE.test(input.neededBy))) errors.push('Dates must be full dates.')
  input.lines.forEach((l, i) => {
    if (!l.partNumber.trim() && !l.description.trim()) errors.push(`Item ${i + 1} needs a part number or a description.`)
    if (!Number.isInteger(l.qty) || l.qty < 0 || l.qty > 100000) errors.push(`Item ${i + 1} needs a whole number quantity.`)
  })
  return errors
}

/** Add a PO, or change one, with its items. Items left out of `lines` are removed. */
export async function savePurchaseOrder(projectId: Id, input: PurchaseOrderInput, id?: Id): Promise<PurchaseOrder> {
  await latency()
  return write((db) => {
    const me = requireEditor(db, projectId)
    const errors = validatePurchaseOrder(db, projectId, input, id)
    if (errors.length) throw new Error(errors[0])
    const fields = {
      number: input.number.trim(),
      vendor: input.vendor.trim(),
      status: input.status,
      orderedAt: input.orderedAt,
      neededBy: input.neededBy,
      notes: input.notes.trim(),
    }
    let po = id ? db.purchaseOrders.find((p) => p.id === id && p.projectId === projectId) : undefined
    if (id && !po) throw new Error('PO not found')
    if (!po) {
      po = { id: newId('po'), projectId, ...fields, createdById: me.id }
      db.purchaseOrders.push(po)
      activity(db, 'purchaseOrder', po.id, projectId, me.id, 'created')
    } else {
      const before = { ...po }
      Object.assign(po, fields)
      for (const f of PO_FIELDS) {
        const was = String(before[f] ?? '')
        const now = String(po[f] ?? '')
        if (was !== now) activity(db, 'purchaseOrder', po.id, projectId, me.id, 'updated', { field: f, oldValue: was || null, newValue: now || null })
      }
    }
    const poId = po.id
    // Items: update the ones kept, add new ones, remove the rest (and take them off shipments)
    const keep = new Set(input.lines.filter((l) => l.id).map((l) => l.id!))
    const removed = db.poLines.filter((l) => l.poId === poId && !keep.has(l.id)).map((l) => l.id)
    db.poLines = db.poLines.filter((l) => !removed.includes(l.id))
    if (removed.length) db.shipments.filter((s) => s.poId === poId).forEach((s) => (s.lineIds = s.lineIds.filter((x) => !removed.includes(x))))
    for (const l of input.lines) {
      const existing = l.id ? db.poLines.find((x) => x.id === l.id && x.poId === poId) : undefined
      const data = { partNumber: l.partNumber.trim(), description: l.description.trim(), qty: l.qty, room: l.room.trim() }
      if (existing) Object.assign(existing, data, { receivedQty: Math.min(existing.receivedQty, l.qty) })
      else db.poLines.push({ id: newId('pl'), poId, ...data, receivedQty: 0 })
    }
    return po
  })
}

/** Delete a PO with its items and tracking. */
export async function deletePurchaseOrder(id: Id): Promise<void> {
  await latency()
  write((db) => {
    const po = db.purchaseOrders.find((p) => p.id === id)
    if (!po) throw new Error('PO not found')
    const me = requireEditor(db, po.projectId)
    db.shipments = db.shipments.filter((s) => s.poId !== id)
    db.poLines = db.poLines.filter((l) => l.poId !== id)
    db.purchaseOrders = db.purchaseOrders.filter((p) => p.id !== id)
    // The PO row is gone, so the history row keeps the number in its text
    activity(db, 'purchaseOrder', po.id, po.projectId, me.id, `deleted ${po.number} from ${po.vendor}`)
  })
}

// ---------- Tracking ----------

export interface TrackingInput {
  trackingNumber: string
  carrier: string
  status: ShipmentStatus
  shipDate: string
  eta: string
  deliveredDate: string
  /** PO items in this box. Empty means the whole PO. */
  lineIds: Id[]
  note: string
}

const TRACKING = /^[A-Za-z0-9 -]{1,60}$/

export function validateTracking(input: TrackingInput): string[] {
  const errors: string[] = []
  if (!input.trackingNumber.trim()) errors.push('Enter the tracking number.')
  else if (!TRACKING.test(input.trackingNumber.trim())) errors.push('Tracking numbers use letters, numbers, spaces and dashes only.')
  if (!input.carrier.trim()) errors.push('Pick the carrier.')
  for (const d of [input.shipDate, input.eta, input.deliveredDate]) if (d && !DATE.test(d)) errors.push('Dates must be full dates.')
  return errors
}

function shipmentFields(input: TrackingInput) {
  return {
    trackingNumber: input.trackingNumber.trim(),
    carrier: input.carrier.trim(),
    status: input.status,
    shipDate: input.shipDate || null,
    eta: input.eta || null,
    deliveredDate: input.deliveredDate || (isArrived(input.status) ? todayISO() : null),
    lineIds: input.lineIds,
    note: input.note.trim(),
  }
}

/** The project a shipment belongs to: its PO's, or its own when it has no PO. */
function shipmentHome(db: DemoDatabase, s: Shipment): { projectId: Id; po: PurchaseOrder | null } {
  const po = s.poId ? (db.purchaseOrders.find((p) => p.id === s.poId) ?? null) : null
  const projectId = po?.projectId ?? s.projectId
  if (!projectId) throw new Error('Shipment not found')
  return { projectId, po }
}

const onWhat = (po: PurchaseOrder | null) => po?.number ?? 'this project'

/** The same tracking number twice on one PO, or twice on a project with no PO, is refused. */
function checkDuplicate(db: DemoDatabase, n: string, poId: Id | null, projectId: Id, exceptId?: Id) {
  const dup = db.shipments.find(
    (s) => s.id !== exceptId && normalizeTracking(s.trackingNumber) === n && (poId ? s.poId === poId : !s.poId && s.projectId === projectId),
  )
  if (dup) throw new Error(`${dup.trackingNumber} is already on ${poId ? (db.purchaseOrders.find((p) => p.id === poId)?.number ?? 'that PO') : 'this project'}.`)
}

/**
 * Add a tracking number to a PO, or to the project with no PO (poId null, projectId set) once
 * the person has said they want it without one.
 */
export async function addTracking(poId: Id | null, input: TrackingInput, projectId?: Id): Promise<Shipment> {
  await latency()
  return write((db) => {
    const po = poId ? db.purchaseOrders.find((p) => p.id === poId) : null
    if (poId && !po) throw new Error('PO not found')
    const home = po?.projectId ?? projectId
    if (!home || !db.projects.some((p) => p.id === home)) throw new Error('Project not found')
    const me = requireEditor(db, home)
    const errors = validateTracking(input)
    if (errors.length) throw new Error(errors[0])
    checkDuplicate(db, normalizeTracking(input.trackingNumber), poId, home)
    const lineIds = po ? input.lineIds.filter((id) => db.poLines.some((l) => l.id === id && l.poId === po.id)) : []
    const s: Shipment = {
      id: newId('sh'),
      poId: po?.id ?? null,
      projectId: home,
      ...shipmentFields({ ...input, lineIds }),
      receivedById: null,
      sourceEmailId: null,
      createdById: me.id,
    }
    db.shipments.push(s)
    logShipment(db, s, { projectId: home }, me.id, `added tracking ${s.carrier} ${s.trackingNumber}${po ? '' : ' with no PO'}`)
    return s
  })
}

/**
 * Change a shipment's tracking, status or dates. `linkPoId` puts tracking that has no PO on a
 * PO of the same project. A shipment never leaves its PO.
 */
export async function updateShipment(id: Id, input: TrackingInput, linkPoId?: Id | null): Promise<Shipment> {
  await latency()
  return write((db) => {
    const s = db.shipments.find((x) => x.id === id)
    if (!s) throw new Error('Shipment not found')
    const home = shipmentHome(db, s)
    const me = requireEditor(db, home.projectId)
    let po = home.po
    if (linkPoId && !s.poId) {
      const target = db.purchaseOrders.find((p) => p.id === linkPoId && p.projectId === home.projectId)
      if (!target) throw new Error('PO not found on this project')
      po = target
    }
    const errors = validateTracking(input)
    if (errors.length) throw new Error(errors[0])
    checkDuplicate(db, normalizeTracking(input.trackingNumber), po?.id ?? null, home.projectId, id)
    const before = { ...s }
    const fields = shipmentFields({ ...input, lineIds: po ? input.lineIds.filter((x) => db.poLines.some((l) => l.id === x && l.poId === po.id)) : [] })
    // Keep a delivered date someone already set when the status stays arrived
    if (!input.deliveredDate && isArrived(input.status) && before.deliveredDate) fields.deliveredDate = before.deliveredDate
    Object.assign(s, fields)
    s.projectId = home.projectId
    if (po && !before.poId) {
      s.poId = po.id
      activity(db, 'shipment', s.id, home.projectId, me.id, `linked tracking ${s.carrier} ${s.trackingNumber} to ${po.number}`)
    }
    if (s.status === 'Received' && before.status !== 'Received') {
      s.receivedById = me.id
      // Everything in the box is here: fill the received counts on its items
      if (po) {
        const ids = s.lineIds.length ? s.lineIds : db.poLines.filter((l) => l.poId === po.id).map((l) => l.id)
        db.poLines.filter((l) => ids.includes(l.id)).forEach((l) => (l.receivedQty = l.qty))
      }
    }
    logShipmentChanges(db, before, s, { projectId: home.projectId }, me.id)
    if (before.deliveredDate !== s.deliveredDate)
      activity(db, 'shipment', s.id, home.projectId, me.id, 'updated', { field: 'deliveredDate', oldValue: before.deliveredDate, newValue: s.deliveredDate })
    return s
  })
}

/** Take a tracking number off its PO or project. */
export async function deleteShipment(id: Id): Promise<void> {
  await latency()
  write((db) => {
    const s = db.shipments.find((x) => x.id === id)
    if (!s) throw new Error('Shipment not found')
    const home = shipmentHome(db, s)
    const me = requireEditor(db, home.projectId)
    db.shipments = db.shipments.filter((x) => x.id !== id)
    activity(db, 'shipment', s.id, home.projectId, me.id, `removed tracking ${s.carrier} ${s.trackingNumber} from ${onWhat(home.po)}`)
  })
}

/** Received counts on one PO's items, typed in on site. */
export async function setReceivedQty(lineId: Id, receivedQty: number): Promise<PoLine> {
  await latency()
  return write((db) => {
    const line = db.poLines.find((l) => l.id === lineId)
    if (!line) throw new Error('Item not found')
    const po = db.purchaseOrders.find((p) => p.id === line.poId)!
    requireEditor(db, po.projectId)
    if (!Number.isInteger(receivedQty) || receivedQty < 0 || receivedQty > line.qty) throw new Error(`Received must be 0 to ${line.qty}.`)
    line.receivedQty = receivedQty
    return line
  })
}

/** The PO's shipping state in a word, for lists. */
export function poShippingState(po: { status?: ItemPoLineStatus; orderedQty: number; receivedQty: number; shipments: { status: ShipmentStatus }[] }): string {
  if (po.status === 'Canceled') return 'Canceled'
  if (po.orderedQty > 0 && po.receivedQty >= po.orderedQty) return 'All received'
  if (po.status === 'Received') return 'All received'
  const s = po.shipments
  if (!s.length) return 'No tracking yet'
  if (s.some((x) => x.status === 'Delayed')) return 'Delayed'
  if (s.every((x) => x.status === 'Received')) return 'Received'
  if (s.every((x) => isArrived(x.status))) return 'Delivered'
  if (s.some((x) => isArrived(x.status))) return 'Partly delivered'
  return 'In transit'
}

/** Read helper for tests and the shipping tab: POs on a project, plain records. */
export async function listProjectPoNumbers(projectId: Id): Promise<{ id: Id; number: string; vendor: string }[]> {
  await latency()
  return read()
    .purchaseOrders.filter((p) => p.projectId === projectId)
    .map((p) => ({ id: p.id, number: p.number, vendor: p.vendor }))
    .sort((a, b) => a.number.localeCompare(b.number))
}
