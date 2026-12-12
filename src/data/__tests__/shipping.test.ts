import {
  carrierTrackingUrl,
  fetchCarrierTracking,
  ignoreInboundEmail,
  lateLabel,
  listEmailReviewQueue,
  listInboundEmails,
  listPurchaseOrders,
  listRoomReceipts,
  listShipments,
  matchInboundEmail,
  shipmentLateness,
  signInAs,
  suggestPurchaseOrders,
} from '../api'
import { read, resetDemo } from '../store'

const TODAY = '2026-12-12'

describe('shipment late detection', () => {
  it('is on time when the ETA lands on or before needed by', () => {
    expect(shipmentLateness({ status: 'In Transit', eta: '2026-12-20' }, '2026-12-20', TODAY)).toEqual({ late: false, reason: null, daysLate: 0 })
  })

  it('flags an ETA after the needed by date with the gap in days', () => {
    const l = shipmentLateness({ status: 'In Transit', eta: '2026-12-24' }, '2026-12-20', TODAY)
    expect(l).toEqual({ late: true, reason: 'eta after needed by', daysLate: 4 })
    expect(lateLabel(l)).toBe('ETA 4d after needed by')
  })

  it('always flags Delayed, even when the ETA still looks fine', () => {
    expect(shipmentLateness({ status: 'Delayed', eta: '2026-12-15' }, '2026-12-20', TODAY)).toMatchObject({ late: true, reason: 'delayed', daysLate: 0 })
    expect(shipmentLateness({ status: 'Delayed', eta: '2026-12-25' }, '2026-12-20', TODAY)).toMatchObject({ late: true, daysLate: 5 })
  })

  it('flags gear with no ETA once the needed by date has passed', () => {
    expect(shipmentLateness({ status: 'Ordered', eta: null }, '2026-12-10', TODAY)).toEqual({ late: true, reason: 'not shipped', daysLate: 2 })
    expect(shipmentLateness({ status: 'Shipped', eta: null }, '2026-12-10', TODAY)).toMatchObject({ late: true, reason: 'no eta' })
    expect(shipmentLateness({ status: 'Ordered', eta: null }, '2026-12-14', TODAY).late).toBe(false)
  })

  it('never flags gear that is already on site', () => {
    expect(shipmentLateness({ status: 'Delivered', eta: '2027-01-30' }, '2026-12-01', TODAY).late).toBe(false)
    expect(shipmentLateness({ status: 'Received', eta: null }, '2026-12-01', TODAY).late).toBe(false)
  })
})

describe('shipping api', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs('u-wes-harlan')
  })

  it('lists POs with lines and shipments, late ones first', async () => {
    const pos = await listPurchaseOrders('p-p-1042')
    expect(pos.length).toBeGreaterThan(0)
    expect(pos.every((p) => p.projectId === 'p-p-1042' && p.lines.length > 0 && p.shipments.length > 0)).toBe(true)
    const firstOnTime = pos.findIndex((p) => !p.lateness.late)
    expect(pos.slice(firstOnTime === -1 ? pos.length : firstOnTime).every((p) => !p.lateness.late)).toBe(true)
    expect(pos[0].orderedQty).toBe(pos[0].lines.reduce((n, l) => n + l.qty, 0))
  })

  it('splits open and arrived shipments', async () => {
    const open = await listShipments({ open: true })
    const arrived = await listShipments({ open: false })
    expect(open.every((s) => s.status !== 'Delivered' && s.status !== 'Received')).toBe(true)
    expect(arrived.every((s) => s.status === 'Delivered' || s.status === 'Received')).toBe(true)
    expect(open.length + arrived.length).toBe(read().shipments.length)
  })

  it('groups PO lines by room with received counts', async () => {
    const rooms = await listRoomReceipts('p-p-1042')
    const lines = read().poLines.filter((l) => read().purchaseOrders.some((p) => p.id === l.poId && p.projectId === 'p-p-1042'))
    expect(rooms.reduce((n, r) => n + r.lines.length, 0)).toBe(lines.length)
    rooms.forEach((r) => expect(r.receivedQty).toBe(r.lines.reduce((n, l) => n + l.receivedQty, 0)))
  })

  it('builds carrier tracking links and a mock scan history', async () => {
    expect(carrierTrackingUrl('UPS', '1Z999')).toBe('https://www.ups.com/track?tracknum=1Z999')
    expect(carrierTrackingUrl('FedEx', '123')).toContain('fedex.com')
    const shipped = read().shipments.find((s) => s.shipDate)!
    const events = await fetchCarrierTracking(shipped.id)
    expect(events[0]).toMatchObject({ label: 'Picked up', date: shipped.shipDate, done: true })
  })

  it('suggests the PO that has not shipped yet for a new tracking number', async () => {
    const db = read()
    const pickup = db.inboundEmails.find((e) => e.id === 'em-90')!
    const [best] = suggestPurchaseOrders(db, pickup)
    expect(db.purchaseOrders.find((p) => p.id === best.poId)!.projectId).toBe('p-p-1042')
    expect(db.shipments.some((s) => s.poId === best.poId && s.status === 'Ordered')).toBe(true)
  })

  it('matching an email links its shipment to the PO and removes it from the queue', async () => {
    const before = await listEmailReviewQueue()
    expect(before.map((e) => e.id)).toContain('em-90')
    const poId = before.find((e) => e.id === 'em-90')!.suggestions[0].poId

    const shipment = await matchInboundEmail('em-90', poId)
    expect(shipment).toMatchObject({ poId, carrier: 'Estes Freight', trackingNumber: '0412235567', sourceEmailId: 'em-90', status: 'Shipped' })

    const after = await listEmailReviewQueue()
    expect(after.map((e) => e.id)).not.toContain('em-90')
    const email = read().inboundEmails.find((e) => e.id === 'em-90')!
    expect(email).toMatchObject({ reviewStatus: 'matched', matchedPoId: poId })
    const po = (await listPurchaseOrders()).find((p) => p.id === poId)!
    expect(po.shipments.some((s) => s.trackingNumber === '0412235567')).toBe(true)
    expect(read().activity.some((a) => a.entity === 'shipment' && a.entityId === shipment!.id && a.field === 'trackingNumber' && a.newValue === '0412235567')).toBe(true)
  })

  it('adds a new shipment when the PO has none open for the tracking number', async () => {
    const db = read()
    const po = db.purchaseOrders.find((p) => db.shipments.filter((s) => s.poId === p.id).every((s) => s.status === 'Received'))!
    const count = db.shipments.filter((s) => s.poId === po.id).length
    const s = await matchInboundEmail('em-90', po.id)
    expect(read().shipments.filter((x) => x.poId === po.id)).toHaveLength(count + 1)
    expect(s?.trackingNumber).toBe('0412235567')
  })

  it('marks the shipment delayed on a backorder notice and tells the PM', async () => {
    const db = read()
    const po = db.purchaseOrders.find((p) => p.projectId === 'p-p-1063' && db.shipments.some((s) => s.poId === p.id && s.status === 'In Transit'))!
    const wesBefore = db.notifications.filter((n) => n.userId === 'u-wes-harlan' && n.event === 'shipment.late').length
    const s = await matchInboundEmail('em-91', po.id)
    expect(s?.status).toBe('Delayed')
    const pm = db.projects.find((p) => p.id === po.projectId)!.pmId
    expect(read().notifications.some((n) => n.userId === pm && n.event === 'shipment.late')).toBe(true)
    expect(read().notifications.filter((n) => n.userId === 'u-wes-harlan' && n.event === 'shipment.late')).toHaveLength(wesBefore)
  })

  it('ignoring an email takes it out of the queue without touching shipments', async () => {
    const shipments = JSON.stringify(read().shipments)
    await ignoreInboundEmail('em-91')
    expect((await listInboundEmails({ reviewStatus: 'needs review' })).map((e) => e.id)).not.toContain('em-91')
    expect((await listInboundEmails({ reviewStatus: 'ignored' })).map((e) => e.id)).toContain('em-91')
    expect(JSON.stringify(read().shipments)).toBe(shipments)
  })
})
