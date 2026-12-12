import { latency, newId, write } from '../store'
import type { DemoDatabase, Id, ItemRequirement, PoLine, Shipment } from '../types'
import { shiftISO, todayISO } from '@/lib/dates'
import { requireCurrentUser } from './session'
import { isArrived, logShipment, logShipmentChanges, notifyIfNewlyLate, shipmentLateness } from './shipping'

/**
 * Shipping's purchase orders come from the D365 Items Required (IR). Every IR
 * line with a PO number is bought on that PO, so the hub builds one PO per PO
 * number and one PO line per IR line. D365 is the source of truth for what is
 * on a PO and how many. The hub keeps what it learned since the last sync:
 * tracking from forwarded carrier emails, quantities received on site and the
 * room each line goes to. Sync only fills those in when the hub has nothing.
 */

/** Carriers we can split off the front of D365's free text tracking field, longest first. */
const CARRIERS = ['Old Dominion', 'Estes Freight', 'R+L Carriers', 'FedEx', 'UPS']

/** D365 keeps carrier and number in one field, for example "UPS 1Z4X..." */
export function parseIrTracking(text: string | null): { carrier: string; trackingNumber: string } | null {
  const t = text?.trim()
  if (!t) return null
  const carrier = CARRIERS.find((c) => t.toLowerCase().startsWith(`${c.toLowerCase()} `))
  return carrier ? { carrier, trackingNumber: t.slice(carrier.length).trim() } : { carrier: '', trackingNumber: t }
}

const norm = (p: string) => p.trim().toUpperCase()
const isTbd = (l: ItemRequirement) => /^DIV-A5000000[12]$/.test(l.itemNumber)

export interface IrPoSyncResult {
  posCreated: string[]
  linesCreated: number
  linesUpdated: number
  shipmentsCreated: number
  shipmentsUpdated: number
}

export interface IrPoSyncOptions {
  /** Who ran the sync. null in the seed: no audit rows, no notices. */
  actorId: Id | null
  today?: string
  at?: string
}

/** When the PO's gear is needed: the earliest requested ship date plus a week in transit. */
function neededByFor(lines: ItemRequirement[], today: string): string {
  const dates = lines.map((l) => (l.requestedShipDate ? shiftISO(l.requestedShipDate, 7) : l.poConfirmedDeliveryDate)).filter((d): d is string => !!d && d < '2099')
  return dates.sort()[0] ?? shiftISO(today, 14)
}

/** Build and update the project's POs from its IR. Call inside write(). */
export function syncPurchaseOrdersFromIr(db: DemoDatabase, projectId: Id, opts: IrPoSyncOptions): IrPoSyncResult {
  const today = opts.today ?? todayISO()
  const at = opts.at ?? new Date().toISOString()
  const result: IrPoSyncResult = { posCreated: [], linesCreated: 0, linesUpdated: 0, shipmentsCreated: 0, shipmentsUpdated: 0 }
  const audit = (entityId: Id, action: string, extra: { field?: string; oldValue?: string | null; newValue?: string | null } = {}) => {
    if (opts.actorId) db.activity.push({ id: newId('a'), entity: 'purchaseOrder', entityId, projectId, actorId: opts.actorId, action, at, ...extra })
  }

  const bomDoc = db.documents.find((d) => d.projectId === projectId && d.type === 'BOM')
  const bom = db.revisions.find((r) => r.id === bomDoc?.currentRevisionId)?.bomLines ?? []
  const roomFor = (part: string) => bom.find((b) => norm(b.partNumber) === norm(part))?.room ?? 'Not assigned'

  const groups = new Map<string, ItemRequirement[]>()
  db.itemRequirements
    .filter((l) => l.projectId === projectId && l.poNumber && !l.ofe && !isTbd(l))
    .sort((a, b) => a.lineNumber - b.lineNumber)
    .forEach((l) => groups.set(l.poNumber!, [...(groups.get(l.poNumber!) ?? []), l]))

  for (const [number, irLines] of groups) {
    let po = db.purchaseOrders.find((p) => p.projectId === projectId && p.number === number)
    if (!po) {
      const first = irLines[0]
      po = {
        // Ids come from D365 keys so the seed stays deterministic and a rerun finds its own rows
        id: `po-${projectId}-${number.toLowerCase()}`,
        projectId,
        number,
        vendor: titleCase(first.poVendorName) || first.manufacturer || 'Vendor',
        orderedAt: irLines.map((l) => l.modifiedAt.slice(0, 10)).sort()[0] ?? today,
        neededBy: neededByFor(irLines, today),
      }
      db.purchaseOrders.push(po)
      result.posCreated.push(number)
    }
    po.fromIr = true

    // PO lines: one per IR line, matched by IR line, then by part
    const onPo = () => db.poLines.filter((x) => x.poId === po.id)
    const touched: PoLine[] = []
    for (const l of irLines) {
      const line =
        onPo().find((x) => x.irLineId === l.id) ?? onPo().find((x) => !x.irLineId && !touched.includes(x) && norm(x.partNumber) === norm(l.partNumber))
      if (!line) {
        const created: PoLine = {
          id: `${po.id}-ir${l.lineNumber}`,
          poId: po.id,
          partNumber: l.partNumber,
          description: l.description,
          qty: l.qty,
          receivedQty: Math.min(l.qty, l.receivedQty),
          room: roomFor(l.partNumber),
          irLineId: l.id,
        }
        db.poLines.push(created)
        touched.push(created)
        result.linesCreated++
        continue
      }
      touched.push(line)
      const changed = line.irLineId !== l.id || line.qty !== l.qty || line.receivedQty < Math.min(l.qty, l.receivedQty)
      if (line.qty !== l.qty) audit(po.id, 'updated', { field: `qty ${line.partNumber}`, oldValue: String(line.qty), newValue: String(l.qty) })
      line.irLineId = l.id
      line.qty = l.qty
      line.receivedQty = Math.min(line.qty, Math.max(line.receivedQty, l.receivedQty))
      if (changed) result.linesUpdated++
    }

    // Shipments: fill in what D365 knows when the hub has nothing yet
    const lines = onPo()
    const allIn = lines.length > 0 && lines.every((x) => x.receivedQty >= x.qty)
    const tracking = irLines.map((l) => parseIrTracking(l.poTrackingNumber)).find(Boolean) ?? null
    const eta = irLines.map((l) => l.eta).find((d) => d && d < '2099') ?? null
    const receipt = irLines.map((l) => l.poReceiptDate).find(Boolean) ?? null
    const shipments = db.shipments.filter((s) => s.poId === po.id)

    if (!shipments.length) {
      const s: Shipment = {
        id: `sh-${po.id}`,
        poId: po.id,
        carrier: tracking?.carrier ?? '',
        trackingNumber: tracking?.trackingNumber ?? '',
        shipDate: tracking ? shiftISO(eta ?? today, -4) : null,
        eta: allIn ? null : eta,
        deliveredDate: allIn ? (receipt ?? today) : null,
        status: allIn ? 'Received' : tracking ? (eta ? 'In Transit' : 'Shipped') : 'Ordered',
        lineIds: lines.map((x) => x.id),
        receivedById: null,
        sourceEmailId: null,
      }
      db.shipments.push(s)
      result.shipmentsCreated++
      if (opts.actorId) {
        logShipment(db, s, po, opts.actorId, 'created from the D365 Items Required', at)
        notifyIfNewlyLate(db, s, po, opts.actorId, false)
      }
      continue
    }

    // New lines ride on the open shipment, or the first one
    const host = shipments.find((s) => !isArrived(s.status)) ?? shipments[0]
    const missing = lines.filter((x) => !shipments.some((s) => s.lineIds.includes(x.id))).map((x) => x.id)
    if (missing.length) host.lineIds.push(...missing)

    if (tracking && !shipments.some((s) => s.trackingNumber === tracking.trackingNumber)) {
      const waiting = shipments.find((s) => s.status === 'Ordered' && !s.trackingNumber)
      if (waiting) {
        const before = { ...waiting }
        const wasLate = shipmentLateness(before, po.neededBy, today).late
        waiting.carrier = tracking.carrier || waiting.carrier
        waiting.trackingNumber = tracking.trackingNumber
        waiting.shipDate = waiting.shipDate ?? today
        waiting.eta = waiting.eta ?? eta
        waiting.status = waiting.eta ? 'In Transit' : 'Shipped'
        result.shipmentsUpdated++
        if (opts.actorId) {
          logShipmentChanges(db, before, waiting, po, opts.actorId, at)
          notifyIfNewlyLate(db, waiting, po, opts.actorId, wasLate)
        }
      }
    } else if (eta) {
      const open = shipments.find((s) => !isArrived(s.status) && !s.eta && s.status !== 'Ordered')
      if (open) {
        const before = { ...open }
        open.eta = eta
        result.shipmentsUpdated++
        if (opts.actorId) logShipmentChanges(db, before, open, po, opts.actorId, at)
      }
    }
  }
  return result
}

function titleCase(s: string | null): string {
  if (!s) return ''
  // D365 stores vendor names in capitals. Leave short words like AV and LLC alone.
  return s
    .split(' ')
    .map((w) => (w.length <= 3 ? w : w[0] + w.slice(1).toLowerCase()))
    .join(' ')
}

/** Rebuild one project's POs from its IR. Shipping's "Sync from D365" button. */
export async function syncShippingFromIr(projectId: Id): Promise<IrPoSyncResult> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const result = syncPurchaseOrdersFromIr(db, projectId, { actorId: me.id })
    const h = db.d365Projects.find((x) => x.projectId === projectId)
    if (h) h.lastSyncedAt = new Date().toISOString()
    return result
  })
}

