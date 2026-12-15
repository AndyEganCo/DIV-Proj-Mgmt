import { latency, newId, read, write } from '../store'
import type { Id, Issue, PoLine, ReceivingProblemKind, Shipment, ShipmentReceipt } from '../types'
import { shiftISO, todayISO } from '@/lib/dates'
import { addAttachment, type NewAttachment } from './attachments'
import { createIssue, issueNumber } from './issues'
import { notify } from './notify'
import { requireCurrentUser } from './session'
import { logShipment, logShipmentChanges, projectLeads } from './shipping'
import { projectRefOf } from '@/lib/projectRef'

/**
 * Receiving in the field. The install lead checks a delivery against the
 * packing slip, records what arrived and what was damaged, and logs a shortage
 * or damage issue in one tap.
 */

export interface ReceiveLineInput {
  lineId: Id
  /** Good units checked in now */
  qty: number
  /** Units that arrived damaged. They do not count as received. */
  damaged?: number
}

export interface ReceiveInput {
  lines: ReceiveLineInput[]
  packingSlip?: NewAttachment | null
}

export interface ReceivingProblem {
  lineId: Id
  kind: ReceivingProblemKind
  qty: number
  partNumber: string
  description: string
  room: string
}

export interface ReceiveResult {
  shipment: Shipment
  receipt: ShipmentReceipt
  received: number
  problems: ReceivingProblem[]
}

/** Lines on a shipment with what is still to come. */
export interface ReceivingLine extends PoLine {
  remaining: number
}

export interface ReceivingSheet {
  shipment: Shipment
  poNumber: string
  vendor: string
  projectId: Id
  projectCode: string
  projectName: string
  lines: ReceivingLine[]
  receipts: (ShipmentReceipt & { receivedByName: string; problems: ReceivingProblem[] })[]
}

const clampInt = (n: number | undefined, max: number) => Math.max(0, Math.min(max, Math.floor(Number(n) || 0)))

/** Shortages and damage on one receipt, from the line quantities after it was saved. */
export function receiptProblems(receipt: ShipmentReceipt, lines: PoLine[]): ReceivingProblem[] {
  const out: ReceivingProblem[] = []
  receipt.lines.forEach((r) => {
    const line = lines.find((l) => l.id === r.lineId)
    if (!line) return
    const base = { lineId: line.id, partNumber: line.partNumber, description: line.description, room: line.room }
    if (r.damaged > 0) out.push({ ...base, kind: 'damage', qty: r.damaged })
    const short = line.qty - line.receivedQty - r.damaged
    if (short > 0) out.push({ ...base, kind: 'shortage', qty: short })
  })
  return out
}

export async function getReceivingSheet(shipmentId: Id): Promise<ReceivingSheet | null> {
  await latency()
  const db = read()
  const shipment = db.shipments.find((s) => s.id === shipmentId)
  if (!shipment) return null
  const po = db.purchaseOrders.find((p) => p.id === shipment.poId)!
  const project = db.projects.find((p) => p.id === po.projectId)
  const lines = db.poLines.filter((l) => shipment.lineIds.includes(l.id))
  return {
    shipment,
    poNumber: po.number,
    vendor: po.vendor,
    projectId: po.projectId,
    projectCode: project?.code ?? '',
    projectName: project?.name ?? '',
    lines: lines.map((l) => ({ ...l, remaining: l.qty - l.receivedQty })),
    receipts: (shipment.receipts ?? []).map((r) => ({
      ...r,
      receivedByName: db.users.find((u) => u.id === r.receivedById)?.name ?? 'Someone',
      problems: receiptProblems(r, lines),
    })),
  }
}

/**
 * Check in a delivery. Adds the good units to each line's received quantity,
 * keeps the packing slip photo, and moves the shipment to Received once every
 * line is complete (Delivered while anything is short or damaged).
 */
export async function receiveShipment(shipmentId: Id, input: ReceiveInput): Promise<ReceiveResult> {
  await latency()
  const me = requireCurrentUser()
  if (input.packingSlip && !input.packingSlip.url.startsWith('data:image/')) throw new Error('The packing slip must be a photo')
  return write((db) => {
    const s = db.shipments.find((x) => x.id === shipmentId)
    if (!s) throw new Error('Shipment not found')
    if (s.status === 'Ordered') throw new Error('This shipment has not left the vendor yet')
    const po = db.purchaseOrders.find((p) => p.id === s.poId)!
    const project = db.projects.find((p) => p.id === po.projectId)!
    const nowIso = new Date().toISOString()
    const before = { ...s }

    const receipt: ShipmentReceipt = {
      id: newId('rc'),
      receivedById: me.id,
      receivedAt: nowIso,
      packingSlip: input.packingSlip ? { name: input.packingSlip.name || 'Packing slip', url: input.packingSlip.url } : null,
      lines: [],
      issues: [],
    }
    let received = 0
    input.lines.forEach((inp) => {
      const line = db.poLines.find((l) => l.id === inp.lineId && s.lineIds.includes(l.id))
      if (!line) throw new Error('That line is not on this shipment')
      const remaining = line.qty - line.receivedQty
      const qty = clampInt(inp.qty, remaining)
      const damaged = clampInt(inp.damaged, remaining - qty)
      if (qty === 0 && damaged === 0 && remaining === 0) return
      receipt.lines.push({ lineId: line.id, qty, damaged })
      if (qty > 0) {
        db.activity.push({
          id: newId('a'),
          entity: 'shipment',
          entityId: s.id,
          projectId: po.projectId,
          actorId: me.id,
          action: 'received',
          field: `${line.partNumber} received`,
          oldValue: String(line.receivedQty),
          newValue: String(line.receivedQty + qty),
          at: nowIso,
        })
      }
      line.receivedQty += qty
      received += qty
    })
    if (!receipt.lines.length) throw new Error('Nothing left to receive on this shipment')

    const lines = db.poLines.filter((l) => s.lineIds.includes(l.id))
    const complete = lines.every((l) => l.receivedQty >= l.qty)
    s.status = complete ? 'Received' : 'Delivered'
    s.deliveredDate ??= todayISO()
    s.receivedById = me.id
    s.receipts = [...(s.receipts ?? []), receipt]
    logShipment(db, s, po, me.id, receipt.packingSlip ? 'checked in with packing slip' : 'checked in', nowIso)
    logShipmentChanges(db, before, s, po, me.id, nowIso)

    const problems = receiptProblems(receipt, lines)
    notify(db, {
      event: 'shipment.delivered',
      recipientIds: [project.pmId, ...projectLeads(db, po.projectId)],
      actorId: me.id,
      title: problems.length ? `${po.number} checked in with ${problems.length === 1 ? 'a problem' : `${problems.length} problems`}` : `${po.number} checked in complete`,
      body: `${me.name} received ${received} ${received === 1 ? 'item' : 'items'} from ${po.vendor} on ${project.name}.`,
      link: `/projects/${projectRefOf(po.projectId)}/shipping`,
      projectId: po.projectId,
    })
    return { shipment: { ...s }, receipt, received, problems }
  })
}

/**
 * One tap from a receipt to an issue: titled, prioritized and assigned to the
 * PM, with the packing slip photo attached. Logged once per line and kind.
 */
export async function logReceivingIssue(shipmentId: Id, receiptId: Id, problem: Pick<ReceivingProblem, 'lineId' | 'kind'>): Promise<Issue> {
  await latency()
  const db = read()
  const s = db.shipments.find((x) => x.id === shipmentId)
  const receipt = s?.receipts?.find((r) => r.id === receiptId)
  if (!s || !receipt) throw new Error('Receipt not found')
  const existing = receipt.issues.find((i) => i.lineId === problem.lineId && i.kind === problem.kind)
  if (existing) {
    const issue = db.issues.find((i) => i.id === existing.issueId)
    if (issue) return issue
  }
  const po = db.purchaseOrders.find((p) => p.id === s.poId)!
  const lines = db.poLines.filter((l) => s.lineIds.includes(l.id))
  const p = receiptProblems(receipt, lines).find((x) => x.lineId === problem.lineId && x.kind === problem.kind)
  if (!p) throw new Error('That problem is no longer open')
  const project = db.projects.find((x) => x.id === po.projectId)!
  const line = lines.find((l) => l.id === p.lineId)!
  const location = db.locations.find((l) => l.projectId === po.projectId && l.room === p.room)
  const shortage = p.kind === 'shortage'

  const issue = await createIssue({
    projectId: po.projectId,
    title: shortage ? `Short ${p.qty} of ${line.qty} ${p.partNumber} on ${po.number}` : `${p.qty} ${p.partNumber} damaged on arrival, ${po.number}`,
    description: [
      `${shortage ? 'Shortage' : 'Damage'} found while checking in ${po.number} from ${po.vendor}.`,
      `${p.partNumber}, ${p.description}. Ordered ${line.qty}, received ${line.receivedQty}${shortage ? '' : `, ${p.qty} damaged`}.`,
      s.trackingNumber ? `${s.carrier} ${s.trackingNumber}.` : '',
      receipt.packingSlip ? 'Packing slip photo attached.' : '',
    ]
      .filter(Boolean)
      .join(' '),
    activityArea: 'Client / Owner Coordination',
    reason: 'Schedule',
    priority: 'High',
    status: 'Not Started',
    dueDate: shiftISO(todayISO(), 2),
    nextStep: shortage ? `Call ${po.vendor} to ship the missing ${p.qty}` : `Open an RMA with ${po.vendor} and order replacements`,
    assigneeId: project.pmId,
    locationId: location?.id ?? null,
    tags: ['shipping', shortage ? 'shortage' : 'damage'],
  })
  if (receipt.packingSlip) await addAttachment(issue.id, { name: receipt.packingSlip.name, url: receipt.packingSlip.url, kind: 'photo' })
  const me = requireCurrentUser()
  write((d) => {
    const r = d.shipments.find((x) => x.id === shipmentId)?.receipts?.find((x) => x.id === receiptId)
    r?.issues.push({ lineId: p.lineId, kind: p.kind, issueId: issue.id })
    const shipment = d.shipments.find((x) => x.id === shipmentId)!
    logShipment(d, shipment, po, me.id, `logged ${issueNumber(issue.seq)} for ${p.kind}`)
  })
  return issue
}
