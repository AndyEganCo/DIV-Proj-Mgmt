import { listPurchaseOrders, parseIrTracking, signInAs, syncPurchaseOrdersFromIr, syncShippingFromIr } from '../api'
import { read, resetDemo, write } from '../store'
import type { ItemRequirement } from '../types'
import { shiftISO, todayISO } from '@/lib/dates'

beforeEach(() => resetDemo())

const P1042 = 'p-p-1042'
const irWithPo = (projectId: string) => read().itemRequirements.filter((l) => l.projectId === projectId && l.poNumber && !l.ofe)

describe('Shipping POs from the IR', () => {
  it('reads carrier and number out of the D365 tracking field', () => {
    expect(parseIrTracking('UPS 1Z8V41E70392214475')).toEqual({ carrier: 'UPS', trackingNumber: '1Z8V41E70392214475' })
    expect(parseIrTracking('R+L Carriers 4471020')).toEqual({ carrier: 'R+L Carriers', trackingNumber: '4471020' })
    expect(parseIrTracking('PRO 88812')).toEqual({ carrier: '', trackingNumber: 'PRO 88812' })
    expect(parseIrTracking(null)).toBeNull()
  })

  it('seeds one PO per IR PO number, with every IR line on it', () => {
    const db = read()
    db.projects.forEach((p) => {
      const numbers = new Set(irWithPo(p.id).map((l) => l.poNumber))
      numbers.forEach((n) => {
        const po = db.purchaseOrders.find((x) => x.projectId === p.id && x.number === n)
        expect(po?.fromIr).toBe(true)
      })
    })
    irWithPo(P1042).forEach((l) => {
      const line = db.poLines.find((x) => x.irLineId === l.id)
      expect(line).toMatchObject({ partNumber: l.partNumber, qty: l.qty })
    })
  })

  it('builds the PO procurement placed in D365 only, already on a truck', async () => {
    const pos = await listPurchaseOrders(P1042)
    const po = pos.find((p) => p.number === 'PO-4710')!
    expect(po).toMatchObject({ vendor: 'Northline AV Supply', fromIr: true, neededBy: shiftISO(todayISO(), 5) })
    expect(po.shipments).toHaveLength(1)
    expect(po.shipments[0]).toMatchObject({ carrier: 'UPS', trackingNumber: '1Z8V41E70392214475', status: 'In Transit', eta: shiftISO(todayISO(), 3) })
    expect(po.shipments[0].trackingUrl).toContain('ups.com')
    expect(po.lines[0].room).not.toBe('')

    const waiting = (await listPurchaseOrders('p-p-1078')).find((p) => p.number === 'PO-4711')!
    expect(waiting.shipments[0].status).toBe('Ordered')
  })

  it('creates a PO when a new IR line gets a PO number, and is safe to run twice', async () => {
    await signInAs('u-marcus-bell')
    const line = read().itemRequirements.find((l) => l.projectId === P1042 && !l.poNumber && l.releasedToOrder && !l.ofe && !/^DIV-A5000000/.test(l.itemNumber))!
    write((db) => {
      const l = db.itemRequirements.find((x) => x.id === line.id)!
      Object.assign(l, { poNumber: 'PO-4799', poVendorName: 'KEYSTONE LIGHTING SUPPLY', requestedShipDate: todayISO() } satisfies Partial<ItemRequirement>)
    })
    const first = await syncShippingFromIr(P1042)
    expect(first.posCreated).toEqual(['PO-4799'])
    expect(first.linesCreated).toBe(1)
    const again = await syncShippingFromIr(P1042)
    expect(again).toEqual({ posCreated: [], linesCreated: 0, linesUpdated: 0, shipmentsCreated: 0, shipmentsUpdated: 0 })
    const po = read().purchaseOrders.find((p) => p.number === 'PO-4799')!
    expect(po.vendor).toBe('Keystone Lighting Supply')
    expect(read().shipments.filter((s) => s.poId === po.id)).toHaveLength(1)
    expect(read().activity.some((a) => a.entity === 'shipment' && a.action === 'created from the D365 Items Required')).toBe(true)
  })

  it('takes quantities from D365 but keeps what the hub received on site', () => {
    const l = { ...irWithPo(P1042)[0] }
    write((db) => {
      const pl = db.poLines.find((x) => x.irLineId === l.id)!
      pl.receivedQty = 1
      db.itemRequirements.find((x) => x.id === l.id)!.qty = l.qty + 2
      db.itemRequirements.find((x) => x.id === l.id)!.receivedQty = 0
    })
    const res = write((db) => syncPurchaseOrdersFromIr(db, P1042, { actorId: 'u-marcus-bell' }))
    expect(res.linesUpdated).toBe(1)
    const pl = read().poLines.find((x) => x.irLineId === l.id)!
    expect(pl.qty).toBe(l.qty + 2)
    expect(pl.receivedQty).toBe(1)
    expect(read().activity.some((a) => a.entity === 'purchaseOrder' && a.newValue === String(l.qty + 2))).toBe(true)
  })

  it('fills tracking in from D365 on a PO the hub has as ordered', () => {
    const db = read()
    const ordered = db.shipments.find((s) => s.status === 'Ordered' && !s.trackingNumber && db.purchaseOrders.find((p) => p.id === s.poId)?.fromIr)!
    const po = db.purchaseOrders.find((p) => p.id === ordered.poId)!
    const l = db.itemRequirements.find((x) => x.projectId === po.projectId && x.poNumber === po.number)!
    write((d) => {
      const x = d.itemRequirements.find((y) => y.id === l.id)!
      x.poTrackingNumber = 'FedEx 771234560001'
      x.eta = shiftISO(todayISO(), 2)
    })
    const res = write((d) => syncPurchaseOrdersFromIr(d, po.projectId, { actorId: 'u-marcus-bell' }))
    expect(res.shipmentsUpdated).toBe(1)
    expect(read().shipments.find((s) => s.id === ordered.id)).toMatchObject({ carrier: 'FedEx', trackingNumber: '771234560001', status: 'In Transit' })
  })

  it('leaves hub tracking alone when D365 has none', () => {
    const before = JSON.stringify(read().shipments)
    write((db) => db.projects.forEach((p) => syncPurchaseOrdersFromIr(db, p.id, { actorId: null })))
    expect(JSON.stringify(read().shipments)).toBe(before)
  })
})
