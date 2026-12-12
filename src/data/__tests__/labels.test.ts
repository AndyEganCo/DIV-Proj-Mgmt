import { buildScanView, gearStatus, labelTargets } from '../api'
import { read, resetDemo } from '../store'

describe('QR labels', () => {
  beforeEach(() => resetDemo())

  it('lists every room with its racks under it', () => {
    const db = read()
    const targets = labelTargets(db, 'p-p-1042')
    const rooms = db.locations.filter((l) => l.projectId === 'p-p-1042')
    expect(targets.filter((t) => t.kind === 'room')).toHaveLength(rooms.length)
    expect(targets.filter((t) => t.kind === 'rack').length).toBeGreaterThan(0)
    expect(targets[0].path).toBe(`/scan/room/${rooms[0].id}`)
    expect(targets[1]).toMatchObject({ kind: 'rack', name: 'AR-1' })
  })

  it('a room scan shows its open issues, checklists and gear', () => {
    const db = read()
    const withIssue = db.issues.find((i) => i.projectId === 'p-p-1042' && i.locationId && i.status === 'In Progress')!
    const view = buildScanView(db, 'room', withIssue.locationId!)!
    expect(view.project.code).toBe('HOWATLAN-0021142')
    expect(view.openIssues.map((i) => i.id)).toContain(withIssue.id)
    expect(view.openIssues.every((i) => i.status !== 'Complete' && i.status !== 'Cancelled')).toBe(true)
    const room = db.locations.find((l) => l.id === withIssue.locationId)!.room
    expect(view.gear.every((g) => g.room === room)).toBe(true)
  })

  it('a rack scan narrows gear to the rack and returns null for unknown ids', () => {
    const db = read()
    const rack = db.racks.find((r) => r.projectId === 'p-p-1042' && r.parts.length)!
    const view = buildScanView(db, 'rack', rack.id)!
    expect(view.rack?.name).toBe(rack.name)
    expect(view.gear.every((g) => rack.parts.includes(g.partNumber))).toBe(true)
    expect(buildScanView(db, 'rack', 'nope')).toBeNull()
  })

  it('gear status follows the best shipment for the part', () => {
    const db = read()
    const line = { partNumber: 'NOT-A-PART', manufacturer: 'X', description: 'Y', qty: 1, room: 'Z' }
    expect(gearStatus(db, 'p-p-1042', line)).toEqual({ status: 'Not ordered', poNumber: null })
    const pl = db.poLines.find((l) => db.purchaseOrders.find((p) => p.id === l.poId)?.projectId === 'p-p-1042')!
    const got = gearStatus(db, 'p-p-1042', { ...line, partNumber: pl.partNumber, room: pl.room })
    expect(got.poNumber).toMatch(/^PO-/)
  })
})
