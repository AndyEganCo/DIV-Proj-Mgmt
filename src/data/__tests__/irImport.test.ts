import { addTracking, applyIrImport, canEditProjectIn, listPurchaseOrders, parseIrTrackingText, planIrImport, readIrExport, signInAs } from '../api'
import { read, resetDemo } from '../store'
import { readXlsx } from '@/lib/xlsx'
import { makeXlsx } from '@/test/makeXlsx'

const PROJECT = 'p-p-1042'
const HEAD = ['Project ID', 'Line number', 'Task', 'Item number', 'OFE', 'Manufacturer name', 'Manufacturer part number', 'Item description', 'Quantity', 'Unit price', 'Purchase order', 'ETA', 'PO confirmed delivery date', 'PO Tracking number', 'PO Product Receipt Date', 'Received qty', 'Purchase order line status', 'PO vendor name']
type Cell = string | number | null
const line = (n: number, po: string, opts: Partial<Record<'part' | 'qty' | 'received' | 'tracking' | 'status' | 'project' | 'ofe' | 'item' | 'eta', Cell>> = {}): Cell[] => [
  opts.project ?? 'HOWATLAN-0021142',
  n,
  'Room 101',
  opts.item ?? `DIV-A${n}`,
  opts.ofe ?? 'No',
  'Northwind',
  opts.part ?? `NW-${n}`,
  `Item ${n}`,
  opts.qty ?? 2,
  999.99,
  po,
  opts.eta ?? '2099-12-31',
  null,
  opts.tracking ?? '',
  null,
  opts.received ?? 0,
  opts.status ?? 'Open order',
  'NORTHWIND AUDIO INC',
]
const rowsOf = (lines: Cell[][]) => {
  const b = readXlsx(makeXlsx([HEAD, ...lines]))
  return readIrExport(b.sheets, b.date1904)
}

describe('IR upload', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs('u-marcus-bell')
  })

  it('reads tracking text the way D365 users write it', () => {
    expect(parseIrTrackingText('UPS#1Z8Y452A0349975997')).toEqual([{ carrier: 'UPS', trackingNumber: '1Z8Y452A0349975997' }])
    expect(parseIrTrackingText('FE 879007174726,879007174737').map((t) => t.trackingNumber)).toEqual(['879007174726', '879007174737'])
    expect(parseIrTrackingText('ODFL 18617815560')[0].carrier).toBe('Old Dominion')
    expect(parseIrTrackingText('Mainfreight# SZNYC5528531')[0]).toEqual({ carrier: 'Mainfreight', trackingNumber: 'SZNYC5528531' })
    expect(parseIrTrackingText('1Z4078E70706060336')[0].carrier).toBe('UPS')
    expect(parseIrTrackingText('See the paper icon for tracking details')).toEqual([])
  })

  it('reads no prices and treats 2099 dates as no date', () => {
    const [r] = rowsOf([line(1, 'PO-0001')])
    expect(r.eta).toBeNull()
    expect(JSON.stringify(r)).not.toContain('999.99')
  })

  it('plans new POs, skips lines with no PO, OFE and TBD, and other projects', () => {
    const plan = planIrImport(read(), PROJECT, rowsOf([
      line(1, 'PO-0001', { tracking: 'UPS 1Z999AA10123456784' }),
      line(2, 'PO-0001'),
      line(3, ''),
      line(4, 'PO-0002', { ofe: 'Yes' }),
      line(5, 'PO-0003', { item: 'DIV-A50000001' }),
      line(6, 'PO-0004', { project: 'P-9999' }),
    ]))
    expect(plan.pos.map((p) => [p.number, p.lines.length, p.existingId, p.vendor])).toEqual([['PO-0001', 2, null, 'Northwind Audio']])
    expect(plan.skipped).toEqual({ otherProject: 1, ofe: 1, tbd: 1, noPo: 1 })
    expect(plan.tracking).toMatchObject([{ carrier: 'UPS', trackingNumber: '1Z999AA10123456784', po: 'PO-0001', status: 'Shipped' }])
  })

  it('refuses an export from another project', () => {
    expect(() => planIrImport(read(), PROJECT, rowsOf([line(1, 'PO-1', { project: 'P-9999' })]))).toThrow(/None of these lines are for HOWATLAN-0021142/)
  })

  it('saves once, then a second upload updates instead of adding copies', async () => {
    const first = rowsOf([line(1, 'PO-0001', { tracking: 'UPS 1Z999AA10123456784' }), line(2, 'PO-0001')])
    expect(await applyIrImport(PROJECT, first)).toMatchObject({ posAdded: 1, linesAdded: 2, trackingAdded: 1 })
    const again = rowsOf([line(1, 'PO-0001', { tracking: 'UPS 1Z999AA10123456784', received: 2, status: 'Received' }), line(2, 'PO-0001', { received: 2, status: 'Received' })])
    expect(await applyIrImport(PROJECT, again)).toMatchObject({ posAdded: 0, posUpdated: 1, linesAdded: 0, linesUpdated: 2, trackingAdded: 0 })
    const po = (await listPurchaseOrders(PROJECT)).filter((p) => p.number === 'PO-0001')
    expect(po).toHaveLength(1)
    expect(po[0].lines.map((l) => l.receivedQty)).toEqual([2, 2])
    expect(po[0].status).toBe('Received')
    expect(po[0].shipments).toHaveLength(1)
  })

  it('links tracking already on the project with no PO', async () => {
    await addTracking(null, { carrier: 'UPS', trackingNumber: '1Z999AA10123456784', status: 'Shipped', shipDate: '', eta: '', deliveredDate: '', lineIds: [], note: '' }, PROJECT)
    const r = await applyIrImport(PROJECT, rowsOf([line(1, 'PO-0001', { tracking: 'UPS#1Z999AA10123456784' })]))
    expect(r).toMatchObject({ trackingAdded: 0, trackingLinked: 1 })
    const [po] = (await listPurchaseOrders(PROJECT)).filter((p) => p.number === 'PO-0001')
    expect(po.shipments.map((s) => s.trackingNumber)).toEqual(['1Z999AA10123456784'])
  })

  it('only lets people who can edit the project upload', async () => {
    const viewer = read().users.find((u) => !canEditProjectIn(read(), u, PROJECT))!
    await signInAs(viewer.id)
    await expect(applyIrImport(PROJECT, rowsOf([line(1, 'PO-0001')]))).rejects.toThrow(/Only the project team/)
  })
})
