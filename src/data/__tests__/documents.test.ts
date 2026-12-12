import { compareBom, diffBomLines, getDocument, getRevisionRef, listDocuments, signInAs } from '../api'
import { read, resetDemo } from '../store'
import type { BomLine } from '../types'

const line = (partNumber: string, qty: number, room = 'Sanctuary'): BomLine => ({ partNumber, manufacturer: 'QSC', description: partNumber, qty, room })

describe('diffBomLines', () => {
  it('finds added lines', () => {
    const d = diffBomLines([line('A', 1)], [line('A', 1), line('B', 4)])
    expect(d.rows.find((r) => r.partNumber === 'B')).toMatchObject({ change: 'added', qtyFrom: 0, qtyTo: 4, delta: 4 })
    expect(d.totals).toMatchObject({ added: 1, removed: 0, changed: 0, unchanged: 1, qtyFrom: 1, qtyTo: 5, qtyDelta: 4 })
  })

  it('finds removed lines', () => {
    const d = diffBomLines([line('A', 2), line('B', 3)], [line('A', 2)])
    expect(d.rows.find((r) => r.partNumber === 'B')).toMatchObject({ change: 'removed', qtyFrom: 3, qtyTo: 0, delta: -3 })
    expect(d.totals.removed).toBe(1)
    expect(d.totals.qtyDelta).toBe(-3)
  })

  it('finds quantity changes and treats the same part in another room as its own line', () => {
    const d = diffBomLines([line('A', 2), line('A', 1, 'Lobby')], [line('A', 5), line('A', 1, 'Lobby')])
    expect(d.rows.find((r) => r.room === 'Sanctuary')).toMatchObject({ change: 'qty', delta: 3 })
    expect(d.rows.find((r) => r.room === 'Lobby')).toMatchObject({ change: 'same', delta: 0 })
    expect(d.totals).toMatchObject({ changed: 1, unchanged: 1 })
  })

  it('sums duplicate lines and lists changes before unchanged lines', () => {
    const d = diffBomLines([line('Z', 1), line('A', 1), line('A', 1)], [line('Z', 1), line('A', 3)])
    expect(d.rows[0]).toMatchObject({ partNumber: 'A', change: 'qty', qtyFrom: 2, qtyTo: 3 })
    expect(d.rows[1].change).toBe('same')
  })
})

describe('documents api', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs('u-marcus-bell')
  })

  it('lists every document type for a project, drawings first', async () => {
    const docs = await listDocuments('p-p-1042')
    expect(new Set(docs.map((d) => d.type))).toEqual(new Set(['Drawing Set', 'BOM', 'Change Order', 'Submittal']))
    expect(docs[0].type).toBe('Drawing Set')
    docs.forEach((d) => expect(d.current?.id).toBe(d.currentRevisionId))
    expect(docs.find((d) => d.type === 'Drawing Set')!.current!.label).toBe('IFC Rev 2')
  })

  it('links change orders to a mock D365 record', async () => {
    const cos = (await listDocuments('p-p-1042')).filter((d) => d.type === 'Change Order')
    // CO-001 and CO-002 signed, CO-003 with the client, CO-008 declined
    expect(cos).toHaveLength(4)
    // CO-002 is signed but not synced yet, and a declined CO never reaches D365
    expect(cos.filter((c) => c.d365?.status === 'Approved').map((c) => c.number)).toEqual(['CO-001'])
    expect(cos.filter((c) => c.d365).map((c) => c.number)).toEqual(['CO-001', 'CO-003'])
    expect(cos.filter((c) => c.d365).every((c) => c.d365!.d365Number.endsWith(c.number))).toBe(true)
  })

  it('returns revisions newest first with transmittals and linked issues', async () => {
    const doc = (await listDocuments('p-p-1042')).find((d) => d.type === 'Drawing Set')!
    const detail = (await getDocument(doc.id))!
    expect(detail.revisions.map((r) => r.label)).toEqual(['IFC Rev 2', 'IFC Rev 1', 'DI'])
    expect(detail.transmittals.length).toBeGreaterThan(0)
    const linked = read().issues.filter((i) => i.documentRevisionId?.startsWith(doc.id))
    expect(detail.issues.map((l) => l.issue.id).sort()).toEqual(linked.map((i) => i.id).sort())
    // The demo story leaves one open issue on the superseded IFC Rev 1
    expect(detail.issues.map((l) => l.revisionLabel).sort()).toEqual([...detail.issues.map(() => 'IFC Rev 2').slice(1), 'IFC Rev 1'].sort())
  })

  it('compares two BOM revisions from the seed', async () => {
    const bom = (await listDocuments('p-p-1042')).find((d) => d.type === 'BOM')!
    const ab = await compareBom(`${bom.id}-a`, `${bom.id}-b`)
    expect(ab.totals).toMatchObject({ added: 1, removed: 1, changed: 1 })
    const bc = await compareBom(`${bom.id}-b`, `${bom.id}-c`)
    expect(bc.totals.added + bc.totals.removed).toBe(0)
  })

  it('refuses to compare revisions of different documents', async () => {
    await expect(compareBom('d-p-1042-bom-a', 'd-p-1042-dwg-2')).rejects.toThrow()
  })

  it('resolves a revision reference for issue links', async () => {
    const ref = (await getRevisionRef('d-p-1042-dwg-1'))!
    expect(ref).toMatchObject({ revisionLabel: 'IFC Rev 1', revisionStatus: 'superseded', documentId: 'd-p-1042-dwg' })
    expect(ref.link).toBe('/projects/p-p-1042/documents/d-p-1042-dwg?rev=d-p-1042-dwg-1')
  })
})
