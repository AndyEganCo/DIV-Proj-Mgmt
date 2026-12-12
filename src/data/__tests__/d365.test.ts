import {
  buildItemsRequired,
  compareToldVsSold,
  describeProjectId,
  formatProjectId,
  getD365Header,
  getItemsRequired,
  getToldVsSold,
  itemFulfilment,
  parseProjectId,
  receiveShipment,
  signInAs,
  syncProjectFromD365,
} from '../api'
import { read, resetDemo } from '../store'
import type { BomLine, ItemRequirement } from '../types'

beforeEach(() => resetDemo())

describe('D365 project IDs', () => {
  it('splits a project ID into team prefix and number', () => {
    expect(parseProjectId('HOWATLAN-0020648')).toMatchObject({ prefix: 'HOWATLAN', sequence: 20648, team: { unit: 'HOW', office: 'ATLAN', region: 'Faith & Performance' } })
    expect(parseProjectId('SLECHICA-0021549')?.team).toMatchObject({ unitName: 'Sports and Live Entertainment', officeName: 'Chicago' })
    expect(parseProjectId('P-1042')).toMatchObject({ prefix: 'P', team: null })
    expect(parseProjectId('not an id')).toBeNull()
  })

  it('pads the number to 7 digits', () => {
    expect(formatProjectId('HOWATLAN', 21142)).toBe('HOWATLAN-0021142')
    expect(formatProjectId('AV3ATLAN', 9)).toBe('AV3ATLAN-0000009')
  })

  it('describes a known team, and accepts a new office code for a known unit', () => {
    expect(describeProjectId('HOWATLAN-0021142')).toBe('House of Worship, Atlanta')
    expect(describeProjectId('MaEDENVR-0021999')).toBe('Media and Entertainment, DENVR')
    expect(describeProjectId('XYZ-1')).toBeNull()
  })

  it('numbers every demo project under HOWATLAN', () => {
    read().projects.forEach((p) => expect(p.number).toMatch(/^HOWATLAN-\d{7}$/))
  })
})

describe('D365 project header', () => {
  it('has a header for each project, tied to hub people where they exist', async () => {
    const h = (await getD365Header('p-p-1042'))!
    expect(h).toMatchObject({ d365ProjectId: 'HOWATLAN-0021142', idPrefix: 'HOWATLAN', projectType: 'Fixed-price', projectGroup: 'FPP', projectStatus: 'Integration', team: 'House of Worship, Atlanta' })
    expect(h.projectManager).toEqual({ name: 'Marcus Bell', userId: 'u-marcus-bell' })
    expect(h.projectController?.userId).toBeNull()
    expect(h.contractValue).toBe(read().projects.find((p) => p.id === 'p-p-1042')!.contractValue)
    expect(read().d365Projects).toHaveLength(read().projects.length)
  })

  it('maps delivery stage to D365 project status', async () => {
    expect((await getD365Header('p-p-1085'))!.projectStatus).toBe('New')
    expect((await getD365Header('p-p-1063'))!.projectStatus).toBe('Planning')
    expect((await getD365Header('p-p-1085'))!.wbsStatus).toBe('Draft')
  })

  it('uses fictional customer emails only', () => {
    read().d365Projects.forEach((h) => h.customerEmail && expect(h.customerEmail).toMatch(/\.example$/))
  })

  it('stamps the sync time on Sync now', async () => {
    const before = (await getD365Header('p-p-1042'))!.lastSyncedAt
    const at = await syncProjectFromD365('p-p-1042')
    expect(at >= before).toBe(true)
    expect((await getD365Header('p-p-1042'))!.lastSyncedAt).toBe(at)
  })
})

const line = (over: Partial<ItemRequirement>): ItemRequirement =>
  ({
    itemNumber: 'DIV-A50000123',
    partNumber: 'CP4N',
    manufacturer: 'Crestron',
    description: '',
    qty: 2,
    receivedQty: 0,
    ofe: false,
    poNumber: null,
    releasedToOrder: false,
    poTrackingNumber: null,
    unitPrice: 100,
    extPrice: 200,
    lineStatus: 'Open order',
    ...over,
  }) as ItemRequirement

describe('equipment status from the IR', () => {
  it('walks not ready to received', () => {
    expect(itemFulfilment(line({}))).toBe('Not ready')
    expect(itemFulfilment(line({ releasedToOrder: true }))).toBe('Ready to order')
    expect(itemFulfilment(line({ releasedToOrder: true, poNumber: 'PO-1' }), 'Ordered')).toBe('Ordered')
    expect(itemFulfilment(line({ releasedToOrder: true, poNumber: 'PO-1' }), 'In Transit')).toBe('Shipped')
    expect(itemFulfilment(line({ releasedToOrder: true, poNumber: 'PO-1', receivedQty: 1 }), 'Delivered')).toBe('Shipped')
    expect(itemFulfilment(line({ releasedToOrder: true, poNumber: 'PO-1', receivedQty: 2 }), 'Received')).toBe('Received')
  })

  it('keeps TBD buckets and owner furnished gear out of the buying flow', () => {
    expect(itemFulfilment(line({ itemNumber: 'DIV-A50000001', partNumber: 'TBD Equipment' }))).toBe('TBD')
    expect(itemFulfilment(line({ ofe: true, releasedToOrder: true }))).toBe('OFE')
  })

  it('rolls up every IR line, with PO, tracking and late flags', async () => {
    const v = await getItemsRequired('p-p-1042')
    expect(v.lines.length).toBeGreaterThan(10)
    expect(Object.values(v.counts).reduce((a, b) => a + b, 0)).toBe(v.lines.length)
    expect(v.counts.TBD).toBe(2)
    const shipped = v.lines.find((l) => l.fulfilment === 'Shipped' && l.trackingNumber)
    expect(shipped?.trackingUrl).toBeTruthy()
    expect(shipped?.poId).toBeTruthy()
    expect(v.late).toBe(v.lines.filter((l) => l.late).length)
    expect(v.totals.price).toBeGreaterThan(v.totals.cost)
  })

  it('shows hub receiving on the IR line before D365 catches up', async () => {
    signInAs('u-marcus-bell')
    const db = read()
    const before = buildItemsRequired(db, 'p-p-1071')
    const target = before.lines.find((l) => l.shipmentId && l.fulfilment !== 'Received' && l.shipmentStatus !== 'Ordered')!
    expect(target).toBeTruthy()
    const shipment = db.shipments.find((s) => s.id === target.shipmentId)!
    const poLines = db.poLines.filter((l) => shipment.lineIds.includes(l.id))
    await receiveShipment(shipment.id, { lines: poLines.map((l) => ({ lineId: l.id, qty: l.qty - l.receivedQty, damaged: 0 })) })
    const after = buildItemsRequired(read(), 'p-p-1071').lines.find((l) => l.id === target.id)!
    expect(after.fulfilment).toBe('Received')
    expect(read().itemRequirements.find((l) => l.id === target.id)!.receivedQty).toBe(target.receivedQty)
  })
})

describe('told vs sold', () => {
  const bom = (part: string, qty: number): BomLine => ({ partNumber: part, manufacturer: 'm', description: 'd', qty, room: 'r' })

  it('finds gear short on the IR, gear only on one side, and matches', () => {
    const t = compareToldVsSold(
      [bom('A', 4), bom('B', 2), bom('C', 1), bom('A', 1)],
      [line({ partNumber: 'A', qty: 4 }), line({ partNumber: 'B', qty: 2 }), line({ partNumber: 'D', qty: 3 }), line({ partNumber: 'TBD Material', itemNumber: 'DIV-A50000002', extPrice: 900 }), line({ partNumber: 'E', ofe: true })],
    )
    const by = Object.fromEntries(t.rows.map((r) => [r.partNumber, r]))
    expect(by.A).toMatchObject({ bomQty: 5, irQty: 4, diff: 1, state: 'More on BOM' })
    expect(by.B.state).toBe('Match')
    expect(by.C.state).toBe('BOM only')
    expect(by.D).toMatchObject({ state: 'IR only', diff: -3 })
    expect(by.E).toBeUndefined()
    expect(t).toMatchObject({ matches: 1, tbdLines: 1, tbdPrice: 900, ofeLines: 1, unsoldValue: 100 })
    expect(t.differences.map((r) => r.state)).toEqual(['BOM only', 'More on BOM', 'IR only'])
  })

  it('runs on the demo project against the current BOM', async () => {
    const t = await getToldVsSold('p-p-1042')
    expect(t.bom?.label).toBe('Rev C')
    expect(t.differences.length).toBeGreaterThan(0)
    expect(t.contractValue).toBeGreaterThan(0)
  })
})
