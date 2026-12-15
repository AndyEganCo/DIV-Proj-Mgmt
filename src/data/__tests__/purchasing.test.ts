import { pinToday } from '@/lib/dates'
import {
  addTracking,
  canEditProjectIn,
  carrierTrackingUrl,
  deletePurchaseOrder,
  deleteShipment,
  detectCarrier,
  listPurchaseOrders,
  poShippingState,
  savePurchaseOrder,
  setReceivedQty,
  signInAs,
  updateShipment,
  validatePurchaseOrder,
  type PurchaseOrderInput,
  type TrackingInput,
} from '../api'
import { read, resetDemo } from '../store'

const TODAY = '2026-12-15'
const PROJECT = 'p-p-1042'

const po = (over: Partial<PurchaseOrderInput> = {}): PurchaseOrderInput => ({
  number: 'PO-77001',
  vendor: 'Shure',
  status: 'Open order',
  orderedAt: '2026-12-01',
  neededBy: '2027-01-10',
  notes: '',
  lines: [
    { partNumber: 'ULXD4Q', description: 'Quad receiver', qty: 2, room: 'FOH' },
    { partNumber: 'UA874', description: 'Antenna', qty: 4, room: 'Stage' },
  ],
  ...over,
})

const tracking = (over: Partial<TrackingInput> = {}): TrackingInput => ({
  trackingNumber: '1Z999AA10123456784',
  carrier: 'UPS',
  status: 'In Transit',
  shipDate: '2026-12-12',
  eta: '2026-12-18',
  deliveredDate: '',
  lineIds: [],
  note: '',
  ...over,
})

describe('carrier detection', () => {
  it('reads the common parcel formats', () => {
    expect(detectCarrier('1z 999 aa1 01 2345 6784')).toEqual({ carrier: 'UPS', sure: true })
    expect(detectCarrier('9400 1000 0000 0000 0000 00')).toEqual({ carrier: 'USPS', sure: true })
    expect(detectCarrier('EC123456789US')).toEqual({ carrier: 'USPS', sure: true })
    expect(detectCarrier('774930218846')).toEqual({ carrier: 'FedEx', sure: true })
    expect(detectCarrier('9612345678901234567890')?.carrier).toBe('FedEx')
    expect(detectCarrier('1234567890')).toEqual({ carrier: 'DHL', sure: false })
  })

  it('leaves freight PRO numbers to the person', () => {
    expect(detectCarrier('0123-45678')).toBeNull()
    expect(detectCarrier('')).toBeNull()
  })

  it('links to the carrier tracking page', () => {
    expect(carrierTrackingUrl('USPS', '9400100000000000000000')).toContain('tools.usps.com')
    expect(carrierTrackingUrl('DHL', '1234567890')).toContain('dhl.com')
    expect(carrierTrackingUrl('Saia', '123')).toContain('google.com/search')
  })
})

describe('purchase orders by hand', () => {
  beforeEach(async () => {
    pinToday(new Date(`${TODAY}T12:00:00`))
    resetDemo()
    await signInAs('u-marcus-bell')
  })
  afterEach(() => pinToday(null))

  it('adds a PO with items and logs it', async () => {
    const saved = await savePurchaseOrder(PROJECT, po())
    const view = (await listPurchaseOrders(PROJECT)).find((p) => p.id === saved.id)!
    expect(view.number).toBe('PO-77001')
    expect(view.status).toBe('Open order')
    expect(view.lines.map((l) => [l.partNumber, l.qty, l.receivedQty])).toEqual([
      ['ULXD4Q', 2, 0],
      ['UA874', 4, 0],
    ])
    expect(read().activity.some((a) => a.entity === 'purchaseOrder' && a.entityId === saved.id && a.action === 'created')).toBe(true)
  })

  it('refuses a duplicate number on the project, a blank vendor and a bad quantity', async () => {
    await savePurchaseOrder(PROJECT, po())
    await expect(savePurchaseOrder(PROJECT, po({ number: ' po-77001 ' }))).rejects.toThrow('already on this project')
    expect(validatePurchaseOrder(read(), PROJECT, po({ vendor: ' ' }))).toContain('Enter the vendor.')
    expect(validatePurchaseOrder(read(), PROJECT, po({ number: 'PO-3', lines: [{ partNumber: 'X', description: '', qty: 1.5, room: '' }] }))).toEqual(['Item 1 needs a whole number quantity.'])
  })

  it('edits items: keeps received counts, removes dropped items from shipments, audits changes', async () => {
    const saved = await savePurchaseOrder(PROJECT, po())
    const [a, b] = read().poLines.filter((l) => l.poId === saved.id)
    await setReceivedQty(a.id, 2)
    await addTracking(saved.id, tracking({ lineIds: [a.id, b.id] }))
    await savePurchaseOrder(PROJECT, po({ vendor: 'Shure Inc', lines: [{ id: a.id, partNumber: 'ULXD4Q', description: 'Quad receiver', qty: 1, room: 'FOH' }] }), saved.id)
    const lines = read().poLines.filter((l) => l.poId === saved.id)
    expect(lines).toHaveLength(1)
    expect(lines[0].receivedQty).toBe(1)
    expect(read().shipments.find((s) => s.poId === saved.id)!.lineIds).toEqual([a.id])
    expect(read().activity.some((x) => x.entityId === saved.id && x.field === 'vendor' && x.oldValue === 'Shure' && x.newValue === 'Shure Inc')).toBe(true)
  })

  it('adds tracking, refuses the same number twice, and marks items received with the box', async () => {
    const saved = await savePurchaseOrder(PROJECT, po())
    const s = await addTracking(saved.id, tracking())
    await expect(addTracking(saved.id, tracking({ trackingNumber: '1z999aa1 0123456784' }))).rejects.toThrow('already on PO-77001')
    let view = (await listPurchaseOrders(PROJECT)).find((p) => p.id === saved.id)!
    expect(view.shipments[0].trackingUrl).toContain('ups.com')
    expect(poShippingState(view)).toBe('In transit')

    await updateShipment(s.id, tracking({ status: 'Received' }))
    view = (await listPurchaseOrders(PROJECT)).find((p) => p.id === saved.id)!
    expect(view.shipments[0].deliveredDate).toBe(TODAY)
    expect(view.receivedQty).toBe(view.orderedQty)
    expect(poShippingState(view)).toBe('All received')
    expect(read().activity.some((x) => x.entityId === s.id && x.field === 'status' && x.newValue === 'Received')).toBe(true)

    await deleteShipment(s.id)
    expect(read().shipments.some((x) => x.id === s.id)).toBe(false)
  })

  it('flags a shipment whose ETA lands after needed by', async () => {
    const saved = await savePurchaseOrder(PROJECT, po({ neededBy: '2026-12-16' }))
    await addTracking(saved.id, tracking({ eta: '2026-12-20' }))
    const view = (await listPurchaseOrders(PROJECT)).find((p) => p.id === saved.id)!
    expect(view.lateness.late).toBe(true)
    expect(view.lateness.daysLate).toBe(4)
  })

  it('deletes a PO with its items and tracking', async () => {
    const saved = await savePurchaseOrder(PROJECT, po())
    await addTracking(saved.id, tracking())
    await deletePurchaseOrder(saved.id)
    const db = read()
    expect(db.purchaseOrders.some((p) => p.id === saved.id)).toBe(false)
    expect(db.poLines.some((l) => l.poId === saved.id)).toBe(false)
    expect(db.shipments.some((s) => s.poId === saved.id)).toBe(false)
    expect(db.activity.some((a) => a.entityId === saved.id && a.action.startsWith('deleted PO-77001'))).toBe(true)
  })

  it('lets only the project team and leads change POs', async () => {
    const saved = await savePurchaseOrder(PROJECT, po())
    const outsider = read().users.find((u) => !canEditProjectIn(read(), u, PROJECT))!
    await signInAs(outsider.id)
    await expect(savePurchaseOrder(PROJECT, po({ number: 'PO-2' }))).rejects.toThrow('project team')
    await expect(addTracking(saved.id, tracking())).rejects.toThrow('project team')
    await expect(deletePurchaseOrder(saved.id)).rejects.toThrow('project team')
  })
})
