import { readXlsx, serialToISO, type CellValue, type Sheet } from '@/lib/xlsx'
import { latency, newId, read, write } from '../store'
import type { DemoDatabase, Id, ISODate, ItemPoLineStatus, PoLine, PurchaseOrder, Shipment } from '../types'
import { canEditProjectIn } from './projects'
import { requireCurrentUser } from './session'
import { detectCarrier, normalizeTracking } from './purchasing'
import { logShipment } from './shipping'

/**
 * A PM or PC uploads the project's D365 Items Required export (Project > Items required > Order
 * lines > Export to Excel) and the hub fills in its POs, their items and the tracking numbers
 * D365 has. Nothing is ever deleted and a re-upload only updates:
 *   * POs match on PO number on this project. A new one is added; a known one gets its vendor
 *     (when it was a placeholder) and status from D365.
 *   * items match on the IR line number (PoLine.irLineId). Quantity and description follow
 *     D365; received counts only ever go up.
 *   * tracking numbers are read from D365's free text field ("UPS#1Z...", "FedEx 8751..., 8751...").
 *     A number already on the project is never added twice; one that was added with no PO is
 *     linked to its PO.
 *   * costs and prices are never read. OFE lines, the TBD buckets, lines with no PO and lines
 *     for other projects are skipped.
 * Reading and planning are pure so they can be tested on their own.
 */

export const IR_IMPORT_MAX_BYTES = 10 * 1024 * 1024
export const IR_IMPORT_MAX_ROWS = 5000
const MAX_TEXT = 300

const IR_COLUMNS = {
  project: 'Project ID',
  line: 'Line number',
  task: 'Task',
  itemNumber: 'Item number',
  ofe: 'OFE',
  manufacturer: 'Manufacturer name',
  partNumber: 'Manufacturer part number',
  description: 'Item description',
  qty: 'Quantity',
  po: 'Purchase order',
  eta: 'ETA',
  confirmed: 'PO confirmed delivery date',
  tracking: 'PO Tracking number',
  receipt: 'PO Product Receipt Date',
  received: 'Received qty',
  poLineStatus: 'Purchase order line status',
  vendor: 'PO vendor name',
} as const
type Col = keyof typeof IR_COLUMNS

/** One cleaned line of the export. Costs and prices are not read. */
export interface IrRow {
  row: number
  project: string
  line: number
  task: string
  itemNumber: string
  ofe: boolean
  manufacturer: string
  partNumber: string
  description: string
  qty: number
  po: string
  eta: ISODate | null
  confirmed: ISODate | null
  tracking: string
  receipt: ISODate | null
  received: number
  poLineStatus: string
  vendor: string
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
const HEADERS = new Map(Object.entries(IR_COLUMNS).map(([k, h]) => [norm(h), k as Col]))

function text(v: CellValue | undefined): string {
  if (v == null || typeof v === 'boolean') return ''
  // eslint-disable-next-line no-control-regex
  return String(v).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT)
}

function num(v: CellValue | undefined): number {
  const n = typeof v === 'number' ? v : Number(text(v).replace(/,/g, ''))
  return Number.isFinite(n) ? n : 0
}

function date(v: CellValue | undefined, date1904: boolean): ISODate | null {
  let d: string | null = null
  if (typeof v === 'number' && v > 0 && v < 100_000) d = serialToISO(v, date1904)
  else {
    const s = text(v)
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) d = s.slice(0, 10)
    const us = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/)
    if (us) d = `${us[3]}-${us[1].padStart(2, '0')}-${us[2].padStart(2, '0')}`
  }
  // D365 writes 12/31/2099 for "no date"
  return d && d < '2099-01-01' ? d : null
}

/** Reads the export. Throws a plain message when the file is not an Items Required export. */
export function readIrExport(sheets: Sheet[], date1904 = false): IrRow[] {
  for (const sheet of sheets) {
    for (let h = 0; h < Math.min(sheet.rows.length, 10); h++) {
      const cols: Partial<Record<Col, number>> = {}
      ;(sheet.rows[h] ?? []).forEach((cell, c) => {
        const key = typeof cell === 'string' ? HEADERS.get(norm(cell)) : undefined
        if (key && cols[key] === undefined) cols[key] = c
      })
      if (cols.project === undefined || cols.line === undefined || cols.po === undefined) continue
      const body = sheet.rows.slice(h + 1)
      if (body.length > IR_IMPORT_MAX_ROWS) throw new Error(`This file has more than ${IR_IMPORT_MAX_ROWS} lines. Export one project at a time.`)
      const at = (cells: CellValue[], k: Col) => (cols[k] === undefined ? undefined : cells[cols[k]!])
      const rows: IrRow[] = []
      body.forEach((cells, i) => {
        if (!cells.some((c) => c != null && c !== '')) return
        const t = (k: Col) => text(at(cells, k))
        rows.push({
          row: h + i + 2,
          project: t('project').toUpperCase(),
          line: num(at(cells, 'line')),
          task: t('task'),
          itemNumber: t('itemNumber'),
          ofe: /^yes$/i.test(t('ofe')),
          manufacturer: t('manufacturer'),
          partNumber: t('partNumber'),
          description: t('description'),
          qty: Math.min(100_000, Math.max(0, Math.round(num(at(cells, 'qty'))))),
          po: t('po').toUpperCase(),
          eta: date(at(cells, 'eta'), date1904),
          confirmed: date(at(cells, 'confirmed'), date1904),
          tracking: t('tracking'),
          receipt: date(at(cells, 'receipt'), date1904),
          received: Math.max(0, Math.round(num(at(cells, 'received')))),
          poLineStatus: t('poLineStatus'),
          vendor: t('vendor'),
        })
      })
      return rows
    }
  }
  throw new Error('This does not look like a D365 Items Required export. It needs Project ID, Line number and Purchase order columns.')
}

// ---------------------------------------------------------------- tracking text

/** How carriers are written in D365's tracking field, to the name the hub uses. */
const CARRIER_NAMES: [RegExp, string][] = [
  [/^(fed\s*ex|fe|fdx)$/i, 'FedEx'],
  [/^ups$/i, 'UPS'],
  [/^usps$/i, 'USPS'],
  [/^dhl$/i, 'DHL'],
  [/^(old\s*dominion|odfl|od)$/i, 'Old Dominion'],
  [/^estes(\s*freight)?$/i, 'Estes Freight'],
  [/^(r\s*\+\s*l|r&l|rl)(\s*carriers)?$/i, 'R+L Carriers'],
  [/^saia$/i, 'Saia'],
  [/^xpo$/i, 'XPO'],
]

export interface IrTracking {
  carrier: string
  trackingNumber: string
}

/**
 * Tracking numbers in D365's free text field: "UPS#1Z8Y452A0349975997", "FedEx#875157814033,
 * 875157814364", "Old dominion#4332524588", "1Z4078E70706060336". Notes like "See the paper
 * icon for tracking details" give nothing.
 */
export function parseIrTrackingText(raw: string): IrTracking[] {
  const t = raw.trim()
  if (!t || /paper|icon|clip|see |n\/a|^tbd$/i.test(t)) return []
  const m = t.match(/^([A-Za-z][A-Za-z .+&]*?)\s*(?:#|:|\s)\s*([A-Za-z]*\d[\s\S]*)$/)
  let label = m ? m[1].trim() : ''
  let rest = m ? m[2] : t
  // A bare number: the whole field is the number
  if (label && /^1Z$/i.test(label)) {
    label = ''
    rest = t
  }
  const named = label ? (CARRIER_NAMES.find(([re]) => re.test(label))?.[1] ?? titleWord(label)) : ''
  const out: IrTracking[] = []
  for (const token of rest.split(/[,;/]|\s{1,}(?=[A-Za-z0-9]{8,})/)) {
    const n = normalizeTracking(token)
    if (n.length < 8 || n.length > 40 || !/\d/.test(n) || !/^[A-Z0-9]+$/.test(n)) continue
    const carrier = named || detectCarrier(n)?.carrier || ''
    if (!carrier) continue
    if (!out.some((x) => x.trackingNumber === n)) out.push({ carrier, trackingNumber: n })
  }
  return out.slice(0, 10)
}

function titleWord(s: string): string {
  return s.length <= 4 ? s.toUpperCase() : s[0].toUpperCase() + s.slice(1).toLowerCase()
}

function vendorName(s: string): string {
  // D365 keeps vendor names in capitals. Drop Inc or LLC at the end, leave short words like AV alone.
  return s
    .replace(/[,.]?\s+(inc|llc|l\.l\.c|corp|corporation|co|ltd|company)\.?$/i, '')
    .split(' ')
    .map((w) => (w.length <= 3 ? w : w[0] + w.slice(1).toLowerCase()))
    .join(' ')
    .slice(0, 200)
}

// ---------------------------------------------------------------- plan

const isTbd = (r: IrRow) => /^DIV-A5000000[12]$/i.test(r.itemNumber)
const VENDOR_PLACEHOLDER = 'Vendor to confirm'

export interface IrPoPlan {
  number: string
  vendor: string
  /** The PO already on the project, or null when it is new */
  existingId: Id | null
  status: ItemPoLineStatus
  /** What changes on a known PO, in words */
  changes: string[]
  newLines: number
  updatedLines: number
  lines: IrRow[]
}

export interface IrTrackingPlan extends IrTracking {
  po: string
  status: Shipment['status']
  eta: ISODate | null
  deliveredDate: ISODate | null
  /** A shipment with this number on the project with no PO, to link to the PO */
  linkShipmentId: Id | null
}

export interface IrImportPlan {
  projectNumber: string
  pos: IrPoPlan[]
  tracking: IrTrackingPlan[]
  skipped: { otherProject: number; ofe: number; tbd: number; noPo: number }
}

/** The PO's status from its lines: Received or Invoiced only when every line is. */
function poStatus(lines: IrRow[]): ItemPoLineStatus {
  const s = lines.map((l) => l.poLineStatus.toLowerCase())
  if (s.length && s.every((x) => x === 'invoiced')) return 'Invoiced'
  if (s.length && s.every((x) => x === 'invoiced' || x === 'received')) return 'Received'
  if (s.length && s.every((x) => x === 'canceled' || x === 'cancelled')) return 'Canceled'
  return 'Open order'
}

export function irLineId(projectNumber: string, line: number) {
  return `ir:${projectNumber}:${line}`
}

/** What an upload will add and change on one project. Pure. */
export function planIrImport(db: Pick<DemoDatabase, 'projects' | 'purchaseOrders' | 'poLines' | 'shipments'>, projectId: Id, rows: IrRow[]): IrImportPlan {
  const project = db.projects.find((p) => p.id === projectId)
  if (!project) throw new Error('Project not found')
  const projectNumber = project.code.toUpperCase()
  const skipped = { otherProject: 0, ofe: 0, tbd: 0, noPo: 0 }
  const groups = new Map<string, IrRow[]>()
  for (const r of rows) {
    if (r.project !== projectNumber) skipped.otherProject++
    else if (r.ofe) skipped.ofe++
    else if (isTbd(r)) skipped.tbd++
    else if (!/^[A-Z0-9-]{3,40}$/.test(r.po)) skipped.noPo++
    else groups.set(r.po, [...(groups.get(r.po) ?? []), r])
  }
  if (!groups.size && skipped.otherProject && !skipped.ofe && !skipped.tbd && !skipped.noPo)
    throw new Error(`None of these lines are for ${projectNumber}. Export the Items Required from this project in D365.`)

  const onProject = db.shipments.filter((s) => (s.poId ? db.purchaseOrders.some((p) => p.id === s.poId && p.projectId === projectId) : s.projectId === projectId))
  const pos: IrPoPlan[] = []
  const tracking: IrTrackingPlan[] = []
  for (const [number, lines] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
    const existing = db.purchaseOrders.find((p) => p.projectId === projectId && p.number.toUpperCase() === number) ?? null
    const vendor = vendorName(lines.find((l) => l.vendor)?.vendor ?? '') || lines[0].manufacturer || VENDOR_PLACEHOLDER
    const status = poStatus(lines)
    const changes: string[] = []
    let newLines = 0
    let updatedLines = 0
    if (existing) {
      if ((existing.vendor === VENDOR_PLACEHOLDER || !existing.vendor) && vendor !== VENDOR_PLACEHOLDER) changes.push(`vendor ${vendor}`)
      if ((existing.status ?? 'Open order') !== status) changes.push(`status ${status}`)
    }
    for (const l of lines) {
      const line = existing ? db.poLines.find((x) => x.poId === existing.id && x.irLineId === irLineId(projectNumber, l.line)) : undefined
      if (!line) newLines++
      else if (line.qty !== l.qty || line.receivedQty < Math.min(l.qty, l.received) || line.description !== l.description) updatedLines++
    }
    if (newLines) changes.push(`${newLines} new item${newLines === 1 ? '' : 's'}`)
    if (updatedLines) changes.push(`${updatedLines} item${updatedLines === 1 ? '' : 's'} updated`)
    pos.push({ number, vendor, existingId: existing?.id ?? null, status, changes, newLines, updatedLines, lines })

    const allIn = lines.every((l) => l.qty > 0 && l.received >= l.qty)
    const receipt = lines.map((l) => l.receipt).filter(Boolean).sort().at(-1) ?? null
    const eta = lines.map((l) => l.confirmed ?? l.eta).filter(Boolean).sort()[0] ?? null
    for (const t of lines.flatMap((l) => parseIrTrackingText(l.tracking))) {
      if (tracking.some((x) => x.trackingNumber === t.trackingNumber)) continue
      const there = onProject.find((s) => normalizeTracking(s.trackingNumber) === t.trackingNumber)
      if (there && there.poId) continue
      tracking.push({
        ...t,
        po: number,
        status: allIn ? 'Received' : receipt ? 'Delivered' : eta ? 'In Transit' : 'Shipped',
        eta: allIn || receipt ? null : eta,
        deliveredDate: allIn || receipt ? receipt : null,
        linkShipmentId: there?.id ?? null,
      })
    }
  }
  return { projectNumber, pos, tracking, skipped }
}

// ---------------------------------------------------------------- read and apply

export interface IrImportPreview extends IrImportPlan {
  fileName: string
  rows: IrRow[]
}

/** Reads an uploaded export and plans it for the project. Changes nothing. */
export async function previewIrImport(projectId: Id, file: File): Promise<IrImportPreview> {
  await latency()
  if (file.size > IR_IMPORT_MAX_BYTES) throw new Error('This file is too big for an Items Required export.')
  const book = readXlsx(new Uint8Array(await file.arrayBuffer()))
  const rows = readIrExport(book.sheets, book.date1904)
  return { ...planIrImport(read(), projectId, rows), fileName: file.name, rows }
}

export interface IrImportResult {
  posAdded: number
  posUpdated: number
  linesAdded: number
  linesUpdated: number
  trackingAdded: number
  trackingLinked: number
}

/** Saves an upload. Plans again on the current data, so a second click adds nothing twice. */
export async function applyIrImport(projectId: Id, rows: IrRow[]): Promise<IrImportResult> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    if (!canEditProjectIn(db, me, projectId)) throw new Error('Only the project team, admins and leads can upload the IR.')
    const plan = planIrImport(db, projectId, rows)
    const result: IrImportResult = { posAdded: 0, posUpdated: 0, linesAdded: 0, linesUpdated: 0, trackingAdded: 0, trackingLinked: 0 }
    const at = new Date().toISOString()
    const log = (entity: 'purchaseOrder' | 'shipment', entityId: Id, action: string) =>
      db.activity.push({ id: newId('a'), entity, entityId, projectId, actorId: me.id, action, at })
    const poIds = new Map<string, Id>()

    for (const p of plan.pos) {
      let po: PurchaseOrder | undefined = p.existingId ? db.purchaseOrders.find((x) => x.id === p.existingId) : undefined
      if (!po) {
        po = { id: newId('po'), projectId, number: p.number, vendor: p.vendor, orderedAt: '', neededBy: '', status: p.status, notes: 'Added from the D365 Items Required upload', createdById: me.id, fromIr: true }
        db.purchaseOrders.push(po)
        log('purchaseOrder', po.id, `added ${p.number} from the D365 Items Required`)
        result.posAdded++
      } else if (p.changes.length) {
        if ((po.vendor === VENDOR_PLACEHOLDER || !po.vendor) && p.vendor !== VENDOR_PLACEHOLDER) po.vendor = p.vendor
        po.status = p.status
        po.fromIr = true
        log('purchaseOrder', po.id, `updated from the D365 Items Required: ${p.changes.join(', ')}`)
        result.posUpdated++
      }
      poIds.set(p.number, po.id)
      for (const l of p.lines) {
        const id = irLineId(plan.projectNumber, l.line)
        const line = db.poLines.find((x) => x.poId === po.id && x.irLineId === id)
        const received = Math.min(l.qty, l.received)
        if (!line) {
          const created: PoLine = {
            id: newId('pl'),
            poId: po.id,
            partNumber: l.partNumber.slice(0, 100),
            description: (l.description || l.manufacturer).slice(0, 500),
            qty: l.qty,
            receivedQty: received,
            room: l.task.slice(0, 100),
            irLineId: id,
          }
          if (!created.partNumber && !created.description) created.description = 'Item'
          db.poLines.push(created)
          result.linesAdded++
        } else if (line.qty !== l.qty || line.receivedQty < received || line.description !== l.description) {
          line.qty = l.qty
          line.receivedQty = Math.min(line.qty, Math.max(line.receivedQty, received))
          if (l.description) line.description = l.description.slice(0, 500)
          result.linesUpdated++
        }
      }
    }

    for (const t of plan.tracking) {
      const poId = poIds.get(t.po)!
      if (t.linkShipmentId) {
        const s = db.shipments.find((x) => x.id === t.linkShipmentId)
        if (s && !s.poId) {
          s.poId = poId
          log('shipment', s.id, `linked tracking ${s.carrier} ${s.trackingNumber} to ${t.po} from the D365 Items Required`)
          result.trackingLinked++
        }
        continue
      }
      const s: Shipment = {
        id: newId('sh'),
        poId,
        projectId,
        carrier: t.carrier.slice(0, 60),
        trackingNumber: t.trackingNumber,
        shipDate: null,
        eta: t.eta,
        deliveredDate: t.deliveredDate,
        status: t.status,
        lineIds: [],
        receivedById: null,
        sourceEmailId: null,
        note: 'From the D365 Items Required',
        createdById: me.id,
      }
      db.shipments.push(s)
      logShipment(db, s, { projectId }, me.id, `added tracking ${s.carrier} ${s.trackingNumber} from the D365 Items Required`, at)
      result.trackingAdded++
    }
    return result
  })
}
