import { now, shiftISO, todayISO } from '@/lib/dates'
import { formatProjectId, parseProjectId } from '../api/d365'
import { syncPurchaseOrdersFromIr } from '../api/irPurchasing'
import type {
  D365ProjectHeader,
  D365ProjectStatus,
  D365Worker,
  DemoDatabase,
  Id,
  ItemCategory,
  ItemRequirement,
  PoLine,
  Project,
  ProjectStage,
} from '../types'
import { GEAR } from './fixtures'

/**
 * The D365 side of each demo project: the project header (Projects > General)
 * and the Items Required (IR) order lines, shaped like the real D365 exports.
 * Every person, customer and email is fictional. Fixed values only, so nothing
 * here shifts the random stream. Runs after POs, documents and status reports.
 */

interface HeaderFixture {
  customerAccount: string
  contractId: string
  customerPo: string
  customerEmail: string | null
  controller: string
  salesEngineer: string
  programManager: string | null
  buyer: string | null
  riskTier: 1 | 2 | 3 | 4
  quotation: string
  opportunity: string
  versionId: number
  contractVehicle: string | null
  certifiedPayroll: boolean
}

/** Keyed by project code. Names of controllers, sales engineers and buyers are fictional D365 workers with no hub login. */
const HEADERS: Record<string, HeaderFixture> = {
  'P-1042': {
    customerAccount: 'C009742',
    contractId: 'CNTR-000061588',
    customerPo: 'Signed Contract, J. Holloway',
    customerEmail: 'jholloway@gracefellowship.example',
    controller: 'Lorena Whitcomb',
    salesEngineer: 'Curtis Vail',
    programManager: 'Harold Pemberton',
    buyer: 'Janelle Ortiz',
    riskTier: 3,
    quotation: 'QUO-113642-K7R2W9',
    opportunity: '3c1f0a52-7d4e-4b19-a8c3-5e2d9f61b0a7',
    versionId: 38,
    contractVehicle: null,
    certifiedPayroll: false,
  },
  'P-1057': {
    customerAccount: 'C009768',
    contractId: 'CNTR-000061603',
    customerPo: 'RAC-PO-2026-0418',
    customerEmail: 'spark@riversidearts.example',
    controller: 'Lorena Whitcomb',
    salesEngineer: 'Curtis Vail',
    programManager: 'Harold Pemberton',
    buyer: 'Janelle Ortiz',
    riskTier: 3,
    quotation: 'QUO-113701-M2D8Q4',
    opportunity: '8a7e3d10-2b6c-4f85-9e14-0c3b7a2d5f96',
    versionId: 52,
    contractVehicle: 'RAC-2025-AV-07',
    certifiedPayroll: true,
  },
  'P-1063': {
    customerAccount: 'C009781',
    contractId: 'CNTR-000061647',
    customerPo: 'NSE-44812',
    customerEmail: 'aromero@northgate.example',
    controller: 'Felix Andrade',
    salesEngineer: 'Imani Rhodes',
    programManager: 'Harold Pemberton',
    buyer: null,
    riskTier: 4,
    quotation: 'QUO-113755-T9H3B6',
    opportunity: 'f04b6c2e-91d7-4a3b-b5e8-7d1c2a9e6043',
    versionId: 12,
    contractVehicle: null,
    certifiedPayroll: false,
  },
  'P-1071': {
    customerAccount: 'C009795',
    contractId: 'CNTR-000061662',
    customerPo: 'Signed Contract, B. Sullivan',
    customerEmail: 'bsullivan@harborpoint.example',
    controller: 'Lorena Whitcomb',
    salesEngineer: 'Curtis Vail',
    programManager: null,
    buyer: 'Janelle Ortiz',
    riskTier: 2,
    quotation: 'QUO-113790-P5L1X8',
    opportunity: '5d92e1a7-3c48-4e06-8f2b-a1b7c6d3e985',
    versionId: 21,
    contractVehicle: null,
    certifiedPayroll: false,
  },
  'P-1078': {
    customerAccount: 'C009803',
    contractId: 'CNTR-000061694',
    customerPo: 'LU-4500183372',
    customerEmail: 'kwatanabe@lakeside.example',
    controller: 'Felix Andrade',
    salesEngineer: 'Imani Rhodes',
    programManager: null,
    buyer: null,
    riskTier: 3,
    quotation: 'QUO-113826-C4N7V2',
    opportunity: 'a6c3f8b1-0e2d-47a9-9b5c-3f8e1d7a2c40',
    versionId: 33,
    contractVehicle: 'E&I Cooperative EI00341',
    certifiedPayroll: false,
  },
  'P-1085': {
    customerAccount: 'C009817',
    contractId: 'CNTR-000061721',
    customerPo: 'MBG-PO-77104',
    customerEmail: 'mbianchi@metrobroadcast.example',
    controller: 'Felix Andrade',
    salesEngineer: 'Imani Rhodes',
    programManager: null,
    buyer: null,
    riskTier: 3,
    quotation: 'QUO-113864-R8F2K5',
    opportunity: 'c2e9a4d7-6b1f-4c83-a0d5-9e7b3f2a1c68',
    versionId: 2,
    contractVehicle: null,
    certifiedPayroll: false,
  },
}

/** Header values for projects added by other seed modules, derived from the project code so they stay fixed. */
function defaultHeader(project: Project): HeaderFixture {
  const n = Number(project.code.replace(/\D/g, '')) || 1000
  const hex = (k: number) => ((n * 2654435761 + k * 40503) >>> 0).toString(16).padStart(8, '0')
  const me = project.region === 'Media & Entertainment'
  return {
    customerAccount: `C00${9700 + (n % 300)}`,
    contractId: `CNTR-0000${61500 + n}`,
    customerPo: 'Signed Contract',
    customerEmail: null,
    controller: me ? 'Felix Andrade' : 'Lorena Whitcomb',
    salesEngineer: me ? 'Imani Rhodes' : 'Curtis Vail',
    programManager: null,
    buyer: null,
    riskTier: 2,
    quotation: `QUO-11${3000 + n}-${hex(1).slice(0, 6).toUpperCase()}`,
    opportunity: `${hex(2)}-${hex(3).slice(0, 4)}-4${hex(4).slice(0, 3)}-a${hex(5).slice(0, 3)}-${hex(6)}${hex(7).slice(0, 4)}`,
    versionId: 1 + (n % 40),
    contractVehicle: null,
    certifiedPayroll: false,
  }
}

const RISK_TIER = [
  '',
  '1 - Small projects with low risk',
  '2 - Medium projects with normal risk',
  '3 - Large projects with normal risk or medium projects with high risk',
  '4 - Large projects with high risk',
]

const STATUS_FOR_STAGE: Record<ProjectStage, D365ProjectStatus> = {
  handoff: 'New',
  engineering: 'Planning',
  procurement: 'Integration',
  install: 'Integration',
  commissioning: 'Integration',
  closeout: 'Close-out',
}

const usd = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Unit cost by part. Sell price is cost plus a fixed markup per part (fictional but realistic). */
const UNIT_COST: Record<string, number> = {
  'CORE-110F': 4820,
  'ULXD4Q-G50': 4315.5,
  'ATEM-CONST-8K': 7895,
  CP4N: 1689,
  'ARCADIA-C': 9420,
  'ION-XE20': 13250,
  'UDX-4K32': 78400,
  'M4250-26G4F': 2140.75,
  'AW-UE160': 9310,
  'K2-LA': 21600,
  LA12X: 11780,
  'DM-NVX-363': 1612.5,
  'ST-1100': 1488,
  'BMC-12G': 412,
  'MX-55': 1135,
}
const MARKUP = [1.24, 1.25, 1.27, 1.22]

/** WBS task for each manufacturer's gear, mirroring how the IR groups lines by system. */
function wbsFor(part: string): { wbsId: string; task: string; crmSystem: string } {
  const g = GEAR.find((x) => x.part === part)
  switch (g?.manufacturer) {
    case 'QSC':
    case 'Shure':
    case 'L-Acoustics':
      return { wbsId: '2', task: 'Audio System', crmSystem: 'Audio System - FOH and Stage' }
    case 'Clear-Com':
      return { wbsId: '2', task: 'Audio System', crmSystem: 'Intercom' }
    case 'ETC':
      return { wbsId: '9', task: 'Stage Lighting', crmSystem: 'Lighting Console' }
    case 'Middle Atlantic':
      return { wbsId: '5', task: 'Racks and Infrastructure', crmSystem: 'Equipment Racks' }
    case 'Netgear':
    case 'Crestron':
      return part === 'DM-NVX-363'
        ? { wbsId: '3', task: 'Video System', crmSystem: 'AV over IP' }
        : { wbsId: '6', task: 'Control and Network', crmSystem: 'Control System' }
    default:
      return { wbsId: '3', task: 'Video System', crmSystem: 'Video Production' }
  }
}

/** Vendor account numbers in D365's V00#### format, one per hub vendor name. */
const vendorAccount = (vendor: string) => `V00${String(1000 + [...vendor].reduce((s, c) => s + c.charCodeAt(0), 0) % 9000).padStart(4, '0')}`

export function seedD365Records(db: DemoDatabase) {
  db.projects.forEach((project) => {
    const f = HEADERS[project.code] ?? defaultHeader(project)
    alignBomWithPurchaseOrders(db, project)
    db.d365Projects.push(buildHeader(db, project, f))
    db.itemRequirements.push(...buildItems(db, project))
  })
  orderedInD365Only(db)
  // Shipping reads its POs from the IR, as it will from the real sync
  db.projects.forEach((p) => syncPurchaseOrdersFromIr(db, p.id, { actorId: null }))
}

/**
 * Two POs procurement placed in D365 that the hub has not seen yet. The IR sync
 * builds them in Shipping: one already on a truck, one waiting on the vendor.
 */
function orderedInD365Only(db: DemoDatabase) {
  const today = todayISO()
  const orders: [string, string, string, string | null, number, number][] = [
    // project, PO, vendor as D365 stores it, tracking, ship requested, eta (days from today)
    ['P-1042', 'PO-4710', 'NORTHLINE AV SUPPLY', 'UPS 1Z8V41E70392214475', -2, 3],
    ['P-1078', 'PO-4711', 'CRESTVIEW DISTRIBUTION', null, 6, 12],
  ]
  orders.forEach(([code, poNumber, vendor, tracking, requested, eta]) => {
    const project = db.projects.find((p) => p.code === code)
    if (!project) return
    const line = db.itemRequirements.find(
      (l) => l.projectId === project.id && !l.poNumber && l.releasedToOrder && !l.ofe && !isTbd(l) && l.category === 'Equipment',
    )
    if (!line) return
    Object.assign(line, {
      poNumber,
      vendorQuote: 'Diversified Pricing Portal',
      requestedShipDate: shiftISO(today, requested),
      eta: shiftISO(today, eta),
      poConfirmedDeliveryDate: shiftISO(today, eta),
      poTrackingNumber: tracking,
      poLineStatus: 'Open order',
      poVendorName: vendor,
      poVendorAccount: vendorAccount(vendor),
      modifiedAt: `${shiftISO(today, -3)}T15:40:00.000Z`,
    } satisfies Partial<ItemRequirement>)
  })
}

/**
 * The demo BOMs and POs are drawn separately, so a PO can buy gear the BOM never
 * listed. Real projects buy from the BOM: add those parts to every revision of
 * the BOM (so revision diffs stay the same), keeping one out so told vs sold
 * shows a part that was sold and bought but dropped from the design.
 */
function alignBomWithPurchaseOrders(db: DemoDatabase, project: Project) {
  const bomDoc = db.documents.find((d) => d.projectId === project.id && d.type === 'BOM')
  if (!bomDoc) return
  const revs = db.revisions.filter((r) => r.documentId === bomDoc.id && r.bomLines)
  const current = revs.find((r) => r.id === bomDoc.currentRevisionId)
  if (!current) return
  const onBom = new Set(current.bomLines!.map((l) => l.partNumber))
  const poIds = db.purchaseOrders.filter((p) => p.projectId === project.id).map((p) => p.id)
  const missing = db.poLines.filter((l) => poIds.includes(l.poId) && !onBom.has(l.partNumber))
  const parts = [...new Set(missing.map((l) => l.partNumber))].slice(1)
  parts.forEach((part) => {
    const lines = missing.filter((l) => l.partNumber === part)
    const g = GEAR.find((x) => x.part === part)
    const add = {
      partNumber: part,
      manufacturer: g?.manufacturer ?? '',
      description: g?.description ?? lines[0].description,
      qty: lines.reduce((n, l) => n + l.qty, 0),
      room: lines[0].room,
    }
    revs.forEach((r) => r.bomLines!.push({ ...add }))
  })
}

function worker(db: DemoDatabase, userId: Id | null | undefined): D365Worker | null {
  const u = userId ? db.users.find((x) => x.id === userId) : undefined
  return u ? { name: u.name, userId: u.id } : null
}
const named = (name: string | null): D365Worker | null => (name ? { name, userId: null } : null)

function buildHeader(db: DemoDatabase, project: Project, f: HeaderFixture): D365ProjectHeader {
  const client = db.organizations.find((o) => o.id === project.clientOrgId)!
  const team = db.projectMembers.filter((m) => m.projectId === project.id)
  const de = team.find((m) => m.role === 'de')?.userId
  const created = shiftISO(project.startDate, -12)
  const value = project.contractValue ?? 0
  const closed = project.stage === 'closeout'
  return {
    projectId: project.id,
    d365ProjectId: project.number,
    idPrefix: parseProjectId(project.number)?.prefix ?? '',
    projectName: project.name,
    projectType: 'Fixed-price',
    projectGroup: 'FPP',
    legalEntity: 'opo2',
    projectStage: 'In process',
    customerAccount: f.customerAccount,
    customerName: client.name,
    contractId: f.contractId,
    defaultInvoiceAccount: null,
    customerEmail: f.customerEmail,
    customerPoNumber: f.customerPo,
    freeFormText: `${RISK_TIER[f.riskTier]}\n******************************\nConverted Contract Value: $${usd(value)}`,
    projectStatus: STATUS_FOR_STAGE[project.stage],
    projectReviewNotes: null,
    accountExecutive: worker(db, project.accountExecId),
    projectManager: worker(db, project.pmId),
    projectController: named(f.controller),
    buyer: named(f.buyer),
    designEngineer: worker(db, de),
    salesEngineer: named(f.salesEngineer),
    projectCoordinator: worker(db, project.coordinatorId),
    programManager: named(f.programManager),
    contractVehicle: f.contractVehicle,
    createdDate: created,
    projectedStartDate: created,
    projectedEndDate: shiftISO(project.substantialCompletion, 30),
    extensionDate: null,
    actualStartDate: project.stage === 'handoff' ? null : project.startDate,
    actualEndDate: closed ? project.substantialCompletion : null,
    finishedDate: null,
    integrationSource: null,
    certifiedPayroll: f.certifiedPayroll,
    crmOpportunityId: f.opportunity,
    crmQuotationId: f.quotation,
    crmParentQuotationId: null,
    boxSale: false,
    overrideWbs: false,
    versionId: f.versionId,
    wbsStatus: project.stage === 'handoff' ? 'Draft' : 'Currently published',
    createdWithProject20: false,
    contractValue: value,
    serviceProjectValue: 0,
    hypercareAmbassador: null,
    originalProjectId: null,
    serviceProjectId: null,
    serviceStartDate: null,
    serviceEndDate: null,
    lastSyncedAt: new Date(now().getTime() - 17 * 60 * 1000).toISOString(),
  }
}

const isTbd = (l: ItemRequirement) => /^DIV-A5000000[12]$/.test(l.itemNumber)

const RMA_NONE: ItemRequirement['rma'] = { open: false, consumed: false, returnedQty: 0, replacement: false, qtyConsumed: 0, nonConsumed: false, qtyNonConsumed: 0 }

/**
 * IR lines for a project, built from its current BOM revision and its POs:
 * - lines 1 and 2 are the TBD equipment and material buckets every IR starts with
 * - one line per BOM part, one short on the IR so told vs sold has something to find
 * - parts bought on a PO but missing from the BOM (sold, not drawn)
 * - a change order line and an owner furnished (OFE) line once COs are signed
 */
function buildItems(db: DemoDatabase, project: Project): ItemRequirement[] {
  const pc = project.code.toLowerCase()
  const stageIdx = ['handoff', 'engineering', 'procurement', 'install', 'commissioning', 'closeout'].indexOf(project.stage)
  const bomDoc = db.documents.find((d) => d.projectId === project.id && d.type === 'BOM')
  const bomLines = db.revisions.find((r) => r.id === bomDoc?.currentRevisionId)?.bomLines ?? []
  const pos = db.purchaseOrders.filter((p) => p.projectId === project.id)
  const poLines = db.poLines.filter((l) => pos.some((p) => p.id === l.poId))
  const actNo = `ACT-3${project.number.slice(-5)}`
  const pmName = db.users.find((u) => u.id === project.pmId)?.name ?? 'Admin'
  const modifiedBy = pmName.split(' ').map((s, i) => (i === 0 ? s[0] : s)).join('').toLowerCase()
  const modifiedAt = `${shiftISO(project.startDate, 20)}T14:12:00.000Z`
  const created = shiftISO(project.startDate, -12)
  const items: ItemRequirement[] = []
  let lineNumber = 0

  const base = (over: Partial<ItemRequirement> & Pick<ItemRequirement, 'itemNumber' | 'manufacturer' | 'partNumber' | 'description' | 'qty'>): ItemRequirement => {
    lineNumber++
    return {
      id: `ir-${pc}-${lineNumber}`,
      projectId: project.id,
      lineNumber,
      wbsId: '1',
      task: 'General',
      ofe: false,
      releasedToOrder: false,
      notes: null,
      engineeringNotes: null,
      unitCost: 0,
      extCost: 0,
      unitPrice: 0,
      extPrice: 0,
      requestedShipDate: null,
      vendorQuote: null,
      poNumber: null,
      eta: null,
      poConfirmedDeliveryDate: null,
      poTrackingNumber: null,
      poReceiptDate: null,
      receivedQty: 0,
      reservationQty: 0,
      deliverRemainder: over.qty,
      wbsNotes: null,
      lineStatus: 'Open order',
      poLineStatus: null,
      poVendorName: null,
      poVendorAccount: null,
      vspVendorAccount: null,
      rma: RMA_NONE,
      originalQty: over.qty,
      netQty: over.qty,
      crmSystem: null,
      lineProperty: 'BILL',
      category: 'Equipment' as ItemCategory,
      activityNumber: actNo,
      freeform: null,
      modifiedBy,
      modifiedAt,
      ...over,
    }
  }
  const priced = (part: string, qty: number, k: number) => {
    const unitCost = UNIT_COST[part] ?? 500
    const unitPrice = Math.round(unitCost * MARKUP[k % MARKUP.length] * 100) / 100
    return { unitCost, extCost: Math.round(unitCost * qty * 100) / 100, unitPrice, extPrice: Math.round(unitPrice * qty * 100) / 100 }
  }

  // TBD buckets: allowance held until engineering names the gear
  const tbdEquip = Math.round((project.contractValue ?? 500000) * 0.012)
  items.push(
    base({
      itemNumber: 'DIV-A50000002',
      manufacturer: 'One Diversified LLC',
      partNumber: 'TBD Material',
      description: 'TBD Material Item',
      qty: 1,
      category: 'Material',
      crmSystem: 'zz.Miscellaneous Materials',
      vspVendorAccount: 'V000788',
      unitCost: Math.round(tbdEquip * 0.4),
      extCost: Math.round(tbdEquip * 0.4),
      unitPrice: Math.round(tbdEquip * 0.5),
      extPrice: Math.round(tbdEquip * 0.5),
      engineeringNotes: 'Cabling & Connectors',
    }),
    base({
      itemNumber: 'DIV-A50000001',
      manufacturer: 'One Diversified LLC',
      partNumber: 'TBD Equipment',
      description: 'TBD Equipment Item',
      qty: 1,
      engineeringNotes: 'Hardware & Parts',
      vendorQuote: 'Hardware & Parts',
      unitCost: Math.round(tbdEquip * 0.8),
      extCost: Math.round(tbdEquip * 0.8),
      unitPrice: tbdEquip,
      extPrice: tbdEquip,
    }),
  )

  // Merge BOM lines by part
  const bomByPart = new Map<string, { part: string; mfr: string; desc: string; qty: number }>()
  bomLines.forEach((l) => {
    const e = bomByPart.get(l.partNumber)
    if (e) e.qty += l.qty
    else bomByPart.set(l.partNumber, { part: l.partNumber, mfr: l.manufacturer, desc: l.description, qty: l.qty })
  })

  const released = stageIdx >= 2

  /** IR fields for a line bought on one PO line. Quantities, tracking and receipt follow the PO. */
  const poFields = (line: PoLine): Partial<ItemRequirement> => {
    const po = pos.find((p) => p.id === line.poId)!
    const shipment = db.shipments.find((s) => s.poId === po.id)
    const received = Math.min(line.qty, line.receivedQty)
    return {
      releasedToOrder: true,
      vendorQuote: 'Diversified Pricing Portal',
      requestedShipDate: shiftISO(po.neededBy, -7),
      poNumber: po.number,
      eta: shipment?.eta ?? null,
      poConfirmedDeliveryDate: shipment?.eta ?? po.neededBy,
      poTrackingNumber: shipment?.trackingNumber ? `${shipment.carrier} ${shipment.trackingNumber}` : null,
      poReceiptDate: received > 0 ? (shipment?.deliveredDate ?? null) : null,
      receivedQty: received,
      deliverRemainder: line.qty - received,
      poLineStatus: received >= line.qty ? 'Received' : 'Open order',
      poVendorName: po.vendor.toUpperCase(),
      poVendorAccount: vendorAccount(po.vendor),
    }
  }

  /**
   * One IR line per PO line, as D365 splits a requirement when it is bought on
   * more than one PO. The PO is bought from the IR, so the last PO line's
   * quantity is set to cover the rest of the IR quantity. Anything not on a PO
   * stays one line with no PO.
   */
  const addPart = (part: string, mfr: string, desc: string, qty: number, k: number) => {
    const lines = poLines.filter((l) => l.partNumber === part)
    const item = { itemNumber: `DIV-A50${String(480000 + (UNIT_COST[part] ?? 500) * 7).slice(0, 6)}`, manufacturer: mfr, partNumber: part, description: desc, ...wbsFor(part) }
    if (!lines.length) {
      items.push(base({ ...item, qty, ...priced(part, qty, k), releasedToOrder: released }))
      return
    }
    const last = lines[lines.length - 1]
    const others = lines.slice(0, -1).reduce((n, l) => n + l.qty, 0)
    const lastQty = Math.max(1, qty - others)
    last.receivedQty = last.receivedQty >= last.qty ? lastQty : Math.min(last.receivedQty, lastQty)
    last.qty = lastQty
    lines.forEach((l) => items.push(base({ ...item, qty: l.qty, ...priced(part, l.qty, k), ...poFields(l) })))
  }

  ;[...bomByPart.values()].forEach((b, k) => {
    // One part is sold one short: the BOM grew after the quote
    addPart(b.part, b.mfr, b.desc, k === 1 && b.qty > 1 ? b.qty - 1 : b.qty, k)
  })

  // Bought on a PO but not on the current BOM
  const extra = [...new Set(poLines.map((l) => l.partNumber))].filter((p) => !bomByPart.has(p))
  extra.forEach((part, k) => {
    const g = GEAR.find((x) => x.part === part)
    const qty = poLines.filter((l) => l.partNumber === part).reduce((n, l) => n + l.qty, 0)
    addPart(part, g?.manufacturer ?? '', g?.description ?? part, qty, k + 1)
  })

  // Signed change orders land on the IR as CO lines
  const signed = db.documents
    .filter((d) => d.projectId === project.id && d.type === 'Change Order')
    .filter((d) => db.revisions.find((r) => r.id === d.currentRevisionId)?.purpose === 'Signed')
  if (signed.some((d) => d.number === 'CO-001')) {
    items.push(
      base({
        itemNumber: 'DIV-A50487945',
        manufacturer: 'Samsung',
        partNumber: 'MX-55',
        description: 'Confidence monitor, 55 inch commercial display (CO-001)',
        qty: 1,
        wbsId: '16',
        task: 'CO-01 Confidence monitor',
        crmSystem: 'CO-01',
        ...priced('MX-55', 1, 2),
        releasedToOrder: released,
        wbsNotes: 'Added by CO-001, signed by owner',
      }),
    )
  }
  if (signed.some((d) => d.number === 'CO-002')) {
    items.push(
      base({
        itemNumber: 'DIV-A50465170',
        manufacturer: 'Panasonic',
        partNumber: 'AW-UE160',
        description: 'Owner furnished 4K PTZ camera, integrate only (CO-002)',
        qty: 2,
        ofe: true,
        wbsId: '17',
        task: 'CO-02 Owner furnished equipment',
        crmSystem: 'CO-02',
        notes: 'Owner furnished. Do not order.',
        deliverRemainder: 0,
      }),
    )
  }

  // A projector RMA on the worship center, the way the IR records it
  if (project.code === 'P-1042') {
    const proj = items.find((l) => l.partNumber === 'UDX-4K32' && l.receivedQty > 0)
    if (proj) proj.rma = { ...RMA_NONE, open: true, returnedQty: 1, replacement: true }
  }

  // Size the gear to the job: equipment sell lands near half the contract, the rest is labor and services
  const priced2 = items.filter((l) => !isTbd(l) && l.extPrice > 0)
  const sell = priced2.reduce((n, l) => n + l.extPrice, 0)
  const target = (project.contractValue ?? 500000) * 0.5
  if (sell > 0) {
    const f = target / sell
    const r2 = (n: number) => Math.round(n * 100) / 100
    priced2.forEach((l) => {
      l.unitCost = r2(l.unitCost * f)
      l.unitPrice = r2(l.unitPrice * f)
      l.extCost = r2(l.unitCost * l.qty)
      l.extPrice = r2(l.unitPrice * l.qty)
    })
  }

  // Lines have no modification earlier than the record itself
  items.forEach((l) => (l.modifiedAt = l.modifiedAt < created ? `${created}T09:00:00.000Z` : l.modifiedAt))
  return items
}

/** Next free D365 number after the demo projects, for screens that preview a new Project ID. */
export function nextDemoProjectId(db: DemoDatabase, prefix = 'HOWATLAN'): string {
  const max = Math.max(0, ...db.projects.map((p) => parseProjectId(p.number)?.sequence ?? 0))
  return formatProjectId(prefix, max + 1)
}
