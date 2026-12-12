import { now, todayISO } from '@/lib/dates'
import { latency, read, write } from '../store'
import type {
  BomLine,
  D365ProjectHeader,
  DemoDatabase,
  Id,
  ISODate,
  ItemRequirement,
  PurchaseOrder,
  Region,
  ShipmentStatus,
} from '../types'
import { syncPurchaseOrdersFromIr } from './irPurchasing'
import { getCurrentUserId } from './session'
import { carrierTrackingUrl, shipmentLateness } from './shipping'

// ---------- Project ID: team prefix + 7 digit number ----------

/**
 * D365 Project IDs are `<prefix>-<7 digit number>`, e.g. HOWATLAN-0021142.
 * The prefix is a business unit code followed by a 5 letter office code
 * (HOW + ATLAN, AV3 + ATLAN, SLE + CHICA). The number is one company wide
 * sequence, so it is unique across prefixes. Internal jobs use P-, service SV-.
 *
 * Catalogue of the prefixes seen in the D365 Projects list. New teams add a row;
 * nothing else in the hub keys on the prefix.
 */
export interface ProjectIdPrefix {
  prefix: string
  /** Business unit part of the prefix */
  unit: string
  unitName: string
  /** Office part of the prefix */
  office: string
  officeName: string
  /** Hub region the team rolls up to */
  region: Region
}

const unitNames: Record<string, [string, Region]> = {
  HOW: ['House of Worship', 'Faith & Performance'],
  MaE: ['Media and Entertainment', 'Media & Entertainment'],
  SLE: ['Sports and Live Entertainment', 'Media & Entertainment'],
  ESS: ['Enterprise Solutions', 'Corporate'],
  FSG: ['Federal Solutions', 'Corporate'],
  AV1: ['AV Integration, Region 1', 'Corporate'],
  AV2: ['AV Integration, Region 2', 'Corporate'],
  AV3: ['AV Integration, Region 3', 'Corporate'],
  AV4: ['AV Integration, Region 4', 'Corporate'],
  AV5: ['AV Integration, Region 5', 'Corporate'],
}

const officeNames: Record<string, string> = {
  ATLAN: 'Atlanta',
  NASHV: 'Nashville',
  SANCL: 'San Clemente',
  KENIL: 'Kenilworth',
  NHVEN: 'New Haven',
  STERL: 'Sterling',
  CHICA: 'Chicago',
  BRBNK: 'Burbank',
  PHILA: 'Philadelphia',
  SEATT: 'Seattle',
  RALEI: 'Raleigh',
  HOUST: 'Houston',
  ORLAN: 'Orlando',
  MEMPH: 'Memphis',
  RCHTR: 'Rochester',
  CNCRD: 'Concord',
  DALLA: 'Dallas',
  INPLS: 'Indianapolis',
  SNDGO: 'San Diego',
  BRHAM: 'Birmingham',
  BOSTO: 'Boston',
  PORTL: 'Portland',
  CHART: 'Charlotte',
  ARKAN: 'Arkansas',
}

/** Unit + office pairs from the D365 Projects list export. */
const SEEN_PREFIXES = [
  'HOWATLAN',
  'AV1SANCL', 'AV1BRBNK', 'AV1SEATT', 'AV1SNDGO', 'AV1PORTL', 'AV1ARKAN',
  'AV2NASHV', 'AV2HOUST', 'AV2MEMPH', 'AV2DALLA', 'AV2BRHAM',
  'AV3ATLAN', 'AV3RALEI', 'AV3ORLAN', 'AV3CHART',
  'AV4KENIL', 'AV4NHVEN', 'AV4CHICA', 'AV4STERL', 'AV4PHILA', 'AV4CNCRD', 'AV4BOSTO',
  'AV5RCHTR', 'AV5INPLS',
  'ESSSTERL', 'SLECHICA', 'FSGATLAN',
  'MaEKENIL', 'MaESANCL', 'MaEATLAN', 'MaEBRBNK', 'MaESTERL', 'MaESEATT',
]

function prefixInfo(prefix: string): ProjectIdPrefix | null {
  const unit = prefix.slice(0, 3)
  const office = prefix.slice(3)
  const u = unitNames[unit]
  if (!u || office.length !== 5) return null
  return { prefix, unit, unitName: u[0], office, officeName: officeNames[office] ?? office, region: u[1] }
}

export const PROJECT_ID_PREFIXES: ProjectIdPrefix[] = SEEN_PREFIXES.map((p) => prefixInfo(p)!).filter(Boolean)

/** The demo team's prefix. Andy's team runs almost every job under it. */
export const DEFAULT_PROJECT_PREFIX = 'HOWATLAN'

export interface ParsedProjectId {
  prefix: string
  /** The company wide sequence number */
  sequence: number
  /** Known team and office, or null for internal (P-), service (SV-) or unknown prefixes */
  team: ProjectIdPrefix | null
}

/** Splits a D365 Project ID into prefix and number. Returns null when it does not look like one. */
export function parseProjectId(id: string): ParsedProjectId | null {
  const m = /^([A-Za-z0-9]+)-(\d+)$/.exec(id.trim())
  if (!m) return null
  return { prefix: m[1], sequence: Number(m[2]), team: PROJECT_ID_PREFIXES.find((p) => p.prefix === m[1]) ?? prefixInfo(m[1]) }
}

/** Builds a D365 Project ID: prefix, a dash, then the number padded to 7 digits. */
export function formatProjectId(prefix: string, sequence: number): string {
  return `${prefix}-${String(sequence).padStart(7, '0')}`
}

/** "House of Worship, Atlanta" for HOWATLAN-0021142. */
export function describeProjectId(id: string): string | null {
  const p = parseProjectId(id)
  if (!p?.team) return null
  return `${p.team.unitName}, ${p.team.officeName}`
}

// ---------- Header ----------

export interface D365HeaderView extends D365ProjectHeader {
  team: string | null
}

/** The D365 project header for one project, or null when the project has no D365 record yet. */
export async function getD365Header(projectId: Id): Promise<D365HeaderView | null> {
  await latency()
  const h = read().d365Projects.find((x) => x.projectId === projectId)
  return h ? { ...h, team: describeProjectId(h.d365ProjectId) } : null
}

/**
 * Mock of the D365 sync for one project: header and Items Required. The real
 * version reads the Project and Project item requirement entities through the
 * Dataverse API and overwrites these rows. Today it re-stamps the sync time and
 * rebuilds Shipping's POs from the IR.
 */
export async function syncProjectFromD365(projectId: Id): Promise<string> {
  await latency()
  return write((db) => {
    const at = now().toISOString()
    const h = db.d365Projects.find((x) => x.projectId === projectId)
    if (h) h.lastSyncedAt = at
    syncPurchaseOrdersFromIr(db, projectId, { actorId: getCurrentUserId(), at })
    return at
  })
}

const normPart = (p: string) => p.trim().toUpperCase()

// ---------- Items Required: the project's equipment ----------

/**
 * Where an IR line is, from not ready to received. The IR is the source of
 * truth for equipment: larger Div teams keep it current in D365, and the hub
 * reads it and joins the PO's shipment for tracking and late flags.
 */
export const EQUIPMENT_STATES = ['Not ready', 'Ready to order', 'Ordered', 'Shipped', 'Received'] as const
export type EquipmentState = (typeof EQUIPMENT_STATES)[number]
/** TBD allowance buckets and owner furnished gear sit outside the buying flow. */
export type ItemFulfilment = EquipmentState | 'TBD' | 'OFE'

/** DIV-A50000001 and DIV-A50000002 are the TBD equipment and TBD material buckets. */
export const isTbdLine = (l: Pick<ItemRequirement, 'itemNumber' | 'partNumber'>) =>
  /^DIV-A5000000[12]$/.test(l.itemNumber) || /^TBD /i.test(l.partNumber)

const SHIPPED: ShipmentStatus[] = ['Shipped', 'In Transit', 'Delayed', 'Delivered']

/** Fulfilment state of one IR line, given the status of its PO's shipment (if any). */
export function itemFulfilment(
  l: Pick<ItemRequirement, 'itemNumber' | 'partNumber' | 'ofe' | 'qty' | 'receivedQty' | 'poNumber' | 'releasedToOrder' | 'poTrackingNumber'>,
  shipmentStatus: ShipmentStatus | null = null,
): ItemFulfilment {
  if (isTbdLine(l)) return 'TBD'
  if (l.ofe) return 'OFE'
  if (l.qty > 0 && l.receivedQty >= l.qty) return 'Received'
  if (l.poNumber) return (shipmentStatus && SHIPPED.includes(shipmentStatus)) || l.receivedQty > 0 || (!shipmentStatus && l.poTrackingNumber) ? 'Shipped' : 'Ordered'
  return l.releasedToOrder ? 'Ready to order' : 'Not ready'
}

export interface ItemRequirementRow extends ItemRequirement {
  fulfilment: ItemFulfilment
  /** The hub PO this line is bought on, when the PO has synced */
  poId: Id | null
  shipmentId: Id | null
  shipmentStatus: ShipmentStatus | null
  carrier: string | null
  trackingNumber: string | null
  /** Carrier tracking page, when there is a tracking number */
  trackingUrl: string | null
  /** The PO's needed by date */
  neededBy: ISODate | null
  late: boolean
  daysLate: number
}

export interface ItemsRequiredView {
  projectId: Id
  lines: ItemRequirementRow[]
  counts: Record<ItemFulfilment, number>
  /** Lines that will miss the PO's needed by date */
  late: number
  totals: { cost: number; price: number; margin: number; tbdPrice: number }
  lastSyncedAt: string | null
}

/**
 * Joins each IR line with its PO and shipment. Tracking, ETA and received
 * quantities come from whichever is further along: the IR as D365 has it,
 * or what the hub saw since (forwarded carrier emails, receiving on site).
 */
export function buildItemsRequired(db: DemoDatabase, projectId: Id, today = todayISO()): ItemsRequiredView {
  const pos = db.purchaseOrders.filter((p) => p.projectId === projectId)
  const poByNumber = new Map<string, PurchaseOrder>(pos.map((p) => [p.number, p]))
  const lines = db.itemRequirements
    .filter((l) => l.projectId === projectId)
    .sort((a, b) => a.lineNumber - b.lineNumber)
    .map((l): ItemRequirementRow => {
      const po = l.poNumber ? poByNumber.get(l.poNumber) : undefined
      const shipment = po ? db.shipments.find((s) => s.poId === po.id) : undefined
      const poLines = po ? db.poLines.filter((x) => x.poId === po.id) : []
      const linked = poLines.filter((x) => x.irLineId === l.id)
      const hubReceived = (linked.length ? linked : poLines.filter((x) => !x.irLineId && normPart(x.partNumber) === normPart(l.partNumber))).reduce(
        (s, x) => s + x.receivedQty,
        0,
      )
      const receivedQty = Math.min(l.qty, Math.max(l.receivedQty, hubReceived))
      const carrier = shipment?.carrier || null
      const trackingNumber = shipment?.trackingNumber || null
      const eta = shipment?.eta ?? l.eta
      const live = { ...l, receivedQty, eta, deliverRemainder: Math.max(0, l.qty - receivedQty) }
      const fulfilment = itemFulfilment(live, shipment?.status ?? null)
      const lateness =
        shipment && po && fulfilment !== 'Received' ? shipmentLateness(shipment, po.neededBy, today) : { late: false, daysLate: 0 }
      return {
        ...live,
        fulfilment,
        poId: po?.id ?? null,
        shipmentId: shipment?.id ?? null,
        shipmentStatus: shipment?.status ?? null,
        carrier,
        trackingNumber,
        trackingUrl: carrier && trackingNumber ? carrierTrackingUrl(carrier, trackingNumber) : null,
        neededBy: po?.neededBy ?? null,
        late: lateness.late,
        daysLate: lateness.daysLate,
      }
    })
  const counts = Object.fromEntries([...EQUIPMENT_STATES, 'TBD', 'OFE'].map((k) => [k, 0])) as Record<ItemFulfilment, number>
  lines.forEach((l) => counts[l.fulfilment]++)
  const sum = (f: (l: ItemRequirementRow) => number, ls = lines) => Math.round(ls.reduce((s, l) => s + f(l), 0) * 100) / 100
  const cost = sum((l) => l.extCost)
  const price = sum((l) => l.extPrice)
  return {
    projectId,
    lines,
    counts,
    late: lines.filter((l) => l.late).length,
    totals: {
      cost,
      price,
      margin: price ? Math.round(((price - cost) / price) * 1000) / 10 : 0,
      tbdPrice: sum((l) => l.extPrice, lines.filter((l) => l.fulfilment === 'TBD')),
    },
    lastSyncedAt: db.d365Projects.find((h) => h.projectId === projectId)?.lastSyncedAt ?? null,
  }
}

export async function getItemsRequired(projectId: Id): Promise<ItemsRequiredView> {
  await latency()
  return buildItemsRequired(read(), projectId)
}

// ---------- Told vs sold ----------

/**
 * Told vs sold compares what engineering's current BOM says to build (told)
 * with what D365 holds on the Items Required (sold, plus signed change orders).
 * A part short on the IR is gear nobody sold: a change order or a design fix.
 * A part only on the IR is sold gear the design dropped: confirm before it is bought.
 */
export type ToldVsSoldState = 'Match' | 'More on BOM' | 'More on IR' | 'BOM only' | 'IR only'

export interface ToldVsSoldRow {
  partNumber: string
  manufacturer: string
  description: string
  bomQty: number
  irQty: number
  /** BOM minus IR */
  diff: number
  state: ToldVsSoldState
  /** Unit sell price from the IR, used to size a change order */
  unitPrice: number | null
}

export interface ToldVsSold {
  rows: ToldVsSoldRow[]
  /** Rows that need a decision */
  differences: ToldVsSoldRow[]
  matches: number
  tbdLines: number
  tbdPrice: number
  ofeLines: number
  /** Sell value of gear on the BOM that the IR does not cover */
  unsoldValue: number
}

/** Pure comparison, by part number. TBD buckets and OFE lines are counted but not compared. */
export function compareToldVsSold(bom: BomLine[], ir: ItemRequirement[]): ToldVsSold {
  const map = new Map<string, ToldVsSoldRow>()
  const row = (part: string, mfr: string, desc: string) => {
    const k = normPart(part)
    let r = map.get(k)
    if (!r) map.set(k, (r = { partNumber: part, manufacturer: mfr, description: desc, bomQty: 0, irQty: 0, diff: 0, state: 'Match', unitPrice: null }))
    return r
  }
  bom.forEach((l) => (row(l.partNumber, l.manufacturer, l.description).bomQty += l.qty))
  const compared = ir.filter((l) => !isTbdLine(l) && !l.ofe && l.lineStatus !== 'Canceled')
  compared.forEach((l) => {
    const r = row(l.partNumber, l.manufacturer, l.description)
    r.irQty += l.qty
    r.unitPrice ??= l.unitPrice
  })
  const rows = [...map.values()].map((r) => {
    const diff = r.bomQty - r.irQty
    const state: ToldVsSoldState =
      r.irQty === 0 ? 'BOM only' : r.bomQty === 0 ? 'IR only' : diff > 0 ? 'More on BOM' : diff < 0 ? 'More on IR' : 'Match'
    return { ...r, diff, state }
  })
  const order: ToldVsSoldState[] = ['BOM only', 'More on BOM', 'IR only', 'More on IR', 'Match']
  rows.sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || a.partNumber.localeCompare(b.partNumber))
  const differences = rows.filter((r) => r.state !== 'Match')
  const tbd = ir.filter(isTbdLine)
  return {
    rows,
    differences,
    matches: rows.length - differences.length,
    tbdLines: tbd.length,
    tbdPrice: Math.round(tbd.reduce((s, l) => s + l.extPrice, 0) * 100) / 100,
    ofeLines: ir.filter((l) => l.ofe).length,
    unsoldValue: Math.round(differences.filter((r) => r.diff > 0).reduce((s, r) => s + r.diff * (r.unitPrice ?? 0), 0) * 100) / 100,
  }
}

export interface ToldVsSoldView extends ToldVsSold {
  bom: { documentId: Id; revisionId: Id; label: string } | null
  contractValue: number | null
  signedChangeOrders: number
}

export async function getToldVsSold(projectId: Id): Promise<ToldVsSoldView> {
  await latency()
  const db = read()
  const bomDoc = db.documents.find((d) => d.projectId === projectId && d.type === 'BOM')
  const rev = db.revisions.find((r) => r.id === bomDoc?.currentRevisionId)
  const ir = db.itemRequirements.filter((l) => l.projectId === projectId)
  const signedCos = db.documents
    .filter((d) => d.projectId === projectId && d.type === 'Change Order')
    .map((d) => db.revisions.find((r) => r.id === d.currentRevisionId))
    .filter((r) => r?.purpose === 'Signed')
  return {
    ...compareToldVsSold(rev?.bomLines ?? [], ir),
    bom: bomDoc && rev ? { documentId: bomDoc.id, revisionId: rev.id, label: rev.label } : null,
    contractValue: db.d365Projects.find((h) => h.projectId === projectId)?.contractValue ?? null,
    signedChangeOrders: signedCos.reduce((s, r) => s + (r?.value ?? 0), 0),
  }
}

// ---------- Adding lines (change orders) ----------

export interface NewIrLine {
  manufacturer: string
  partNumber: string
  description: string
  qty: number
  unitCost: number
  unitPrice: number
  /** WBS task, e.g. 'CO-01 Confidence monitor' */
  task: string
  wbsId: string
  /** Quote section, or CO-01 for change order lines */
  crmSystem: string | null
  wbsNotes?: string | null
  ofe?: boolean
}

/** A stable D365 style item number for a part the IR has not seen. The real sync gets it from the item master. */
export function itemNumberFor(partNumber: string): string {
  let h = 0
  for (const c of normPart(partNumber)) h = (h * 31 + c.charCodeAt(0)) % 900000
  return `DIV-A5${String(100000 + h).padStart(7, '0')}`
}

/**
 * Mock of adding lines to the D365 Items Required list, the way a signed change
 * order does. Line numbers continue from the project's highest; the activity
 * number and author copy the project's existing lines. Call inside write().
 */
export function appendIrLines(db: DemoDatabase, projectId: Id, lines: NewIrLine[], modifiedBy = 'D365 sync'): ItemRequirement[] {
  const existing = db.itemRequirements.filter((l) => l.projectId === projectId)
  const code = db.projects.find((p) => p.id === projectId)?.code.toLowerCase() ?? projectId
  const activityNumber = existing[0]?.activityNumber ?? ''
  let lineNumber = existing.reduce((m, l) => Math.max(m, l.lineNumber), 0)
  const at = now().toISOString()
  const created = lines.map((l): ItemRequirement => {
    lineNumber++
    const r2 = (n: number) => Math.round(n * 100) / 100
    return {
      id: `ir-${code}-${lineNumber}`,
      projectId,
      lineNumber,
      wbsId: l.wbsId,
      task: l.task,
      itemNumber: itemNumberFor(l.partNumber),
      ofe: !!l.ofe,
      releasedToOrder: false,
      notes: null,
      engineeringNotes: null,
      manufacturer: l.manufacturer,
      partNumber: l.partNumber,
      description: l.description,
      qty: l.qty,
      unitCost: l.unitCost,
      extCost: r2(l.unitCost * l.qty),
      unitPrice: l.unitPrice,
      extPrice: r2(l.unitPrice * l.qty),
      requestedShipDate: null,
      vendorQuote: null,
      poNumber: null,
      eta: null,
      poConfirmedDeliveryDate: null,
      poTrackingNumber: null,
      poReceiptDate: null,
      receivedQty: 0,
      reservationQty: 0,
      deliverRemainder: l.ofe ? 0 : l.qty,
      wbsNotes: l.wbsNotes ?? null,
      lineStatus: 'Open order',
      poLineStatus: null,
      poVendorName: null,
      poVendorAccount: null,
      vspVendorAccount: null,
      rma: { open: false, consumed: false, returnedQty: 0, replacement: false, qtyConsumed: 0, nonConsumed: false, qtyNonConsumed: 0 },
      originalQty: l.qty,
      netQty: l.qty,
      crmSystem: l.crmSystem,
      lineProperty: 'BILL',
      category: 'Equipment',
      activityNumber,
      freeform: null,
      modifiedBy,
      modifiedAt: at,
    }
  })
  db.itemRequirements.push(...created)
  return created
}
