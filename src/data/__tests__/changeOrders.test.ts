import {
  buildStatusSnapshot,
  changeOrderTotals,
  createChangeOrder,
  decideChangeOrderStep,
  decidePortalChangeOrder,
  getChangeOrder,
  getPortalChangeOrder,
  irTagFor,
  listChangeOrdersForRfi,
  listChangeOrders,
  listPortalChangeOrders,
  normalizeLine,
  removeChangeOrderLine,
  requiredApprovalSteps,
  reviseChangeOrder,
  saveChangeOrderLine,
  sendChangeOrderToClient,
  signInAs,
  submitChangeOrder,
  syncChangeOrderToD365,
  voidChangeOrder,
} from '../api'
import { read, resetDemo } from '../store'
import type { ChangeOrder } from '../types'

const P = 'p-p-1042'
const MARCUS = 'u-marcus-bell'
const DANA = 'u-dana-whitfield'
const CLIENT = 'u-renee-ellison'
const co = (n: number) => read().changeOrders.find((c) => c.id === `co-p-1042-${n}`)!
const deOf = () => read().projectMembers.find((m) => m.projectId === P && m.role === 'de')!.userId

describe('change order math', () => {
  it('totals labor hours, cost, sell and margin', () => {
    const t = changeOrderTotals({
      lines: [
        { id: 'a', kind: 'labor', laborRole: 'Install tech', description: 'x', qty: 10, unit: 'hr', unitCost: 58, unitPrice: 115 },
        { id: 'b', kind: 'equipment', description: 'y', qty: 2, unit: 'ea', unitCost: 100, unitPrice: 150 },
      ],
    })
    expect(t).toMatchObject({ laborHours: 10, laborCost: 580, laborPrice: 1150, equipmentCost: 200, equipmentPrice: 300, cost: 780, price: 1450, margin: 670 })
    expect(t.marginPct).toBeCloseTo(670 / 1450)
  })

  it('needs the director over $25,000 or under 20% margin, like the Div CO form', () => {
    const line = (unitCost: number, unitPrice: number) => ({ id: 'x', kind: 'other' as const, description: 'x', qty: 1, unit: 'lot' as const, unitCost, unitPrice })
    expect(requiredApprovalSteps({ lines: [line(1000, 2000)] })).toEqual(['engineering'])
    expect(requiredApprovalSteps({ lines: [line(15000, 25000)] })).toEqual(['engineering'])
    expect(requiredApprovalSteps({ lines: [line(15000, 26000)] })).toEqual(['engineering', 'director'])
    expect(requiredApprovalSteps({ lines: [line(850, 1000)] })).toEqual(['engineering', 'director'])
  })

  it('fills labor rates and marks up equipment', () => {
    expect(normalizeLine({ kind: 'labor', laborRole: 'Programmer', description: 'Code', qty: 2, unitCost: 0, unitPrice: 0 })).toMatchObject({ unit: 'hr', unitCost: 78, unitPrice: 165 })
    expect(normalizeLine({ kind: 'equipment', description: 'Display', qty: 1, unitCost: 1000, unitPrice: 0 })).toMatchObject({ unit: 'ea', unitPrice: 1333.33 })
    expect(() => normalizeLine({ kind: 'other', description: 'x', qty: 0, unitCost: 1, unitPrice: 1 })).toThrow('Quantity')
  })
})

describe('change order seed', () => {
  beforeEach(() => resetDemo())

  it('puts Grace Fellowship COs in every state and keeps documents in step', () => {
    const statuses = read().changeOrders.filter((c) => c.projectId === P).map((c) => c.status)
    expect(new Set(statuses)).toEqual(new Set(['signed', 'sent', 'review', 'pricing', 'requested', 'approved', 'declined']))
    for (const c of read().changeOrders.filter((x) => x.documentId)) {
      const doc = read().documents.find((d) => d.id === c.documentId)!
      const rev = read().revisions.find((r) => r.id === doc.currentRevisionId)!
      expect(rev.value, c.number).toBe(changeOrderTotals(c).price)
      expect(rev.purpose).toBe(c.status === 'signed' ? 'Signed' : 'Draft')
    }
  })
})

describe('change order workflow', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs(MARCUS)
  })

  it('runs request to D365: price, approve, send, client signs, sync', async () => {
    const created = await createChangeOrder({ projectId: P, title: 'Add lectern mic', reason: 'Owner request', source: { kind: 'field', ref: 'Walk' } })
    expect(created.number).toBe('CO-009')
    await expect(submitChangeOrder(created.id)).rejects.toThrow('Add at least one priced line')

    await saveChangeOrderLine(created.id, { kind: 'equipment', manufacturer: 'Shure', partNumber: 'MX418', description: 'Gooseneck mic', qty: 1, unitCost: 300, unitPrice: 0 })
    await saveChangeOrderLine(created.id, { kind: 'labor', laborRole: 'Install tech', description: 'Install', qty: 4, unitCost: 0, unitPrice: 0 })
    const { updateChangeOrder } = await import('../api')
    await updateChangeOrder(created.id, { scope: 'Add a gooseneck mic at the lectern.' })
    const find = () => read().changeOrders.find((c) => c.id === created.id)!
    expect(find().status).toBe('pricing')
    await submitChangeOrder(created.id)
    expect(find().status).toBe('review')

    // The submitter cannot approve their own CO, the DE can
    await expect(decideChangeOrderStep(created.id, 'engineering', 'approved')).rejects.toThrow('You cannot give')
    await signInAs(deOf())
    await decideChangeOrderStep(created.id, 'engineering', 'approved')
    expect(find().status).toBe('approved')
    expect(read().notifications.some((n) => n.userId === MARCUS && n.event === 'changeOrder.approved')).toBe(true)

    await signInAs(MARCUS)
    await sendChangeOrderToClient(created.id, 'Pricing good for 30 days')
    const sent = find()
    expect(sent.status).toBe('sent')
    expect(read().billingLines.some((l) => l.documentId === sent.documentId)).toBe(true)
    expect(read().notifications.some((n) => n.userId === CLIENT && n.event === 'changeOrder.sent' && n.link.startsWith('/portal/'))).toBe(true)

    await signInAs(CLIENT)
    const portal = await getPortalChangeOrder(created.id)
    expect(portal.total).toBe(changeOrderTotals(sent).price)
    expect(JSON.stringify(portal)).not.toMatch(/unitCost|margin|approvals/)
    await expect(decidePortalChangeOrder(created.id, { decision: 'approved', signatureName: ' ' })).rejects.toThrow('Type your full name')
    await decidePortalChangeOrder(created.id, { decision: 'approved', signatureName: 'Renee Ellison' })
    expect(find().status).toBe('signed')

    // Status report and budget read the signed revision on the document
    const snap = buildStatusSnapshot(read(), P)!
    expect(snap.financials.lines.find((l) => l.label.startsWith('CO-009'))).toMatchObject({ contractStatus: 'Executed', value: changeOrderTotals(sent).price })

    await signInAs(MARCUS)
    const num = `${read().projects.find((p) => p.id === P)!.number}-CO-009`
    const maxLine = Math.max(
      ...read()
        .itemRequirements.filter((l) => l.projectId === P)
        .map((l) => l.lineNumber),
    )
    expect(await syncChangeOrderToD365(created.id)).toBe(num)

    // The mic lands on D365 Items Required under the CO task; labor stays off the IR
    const synced = find()
    const mic = synced.lines.find((l) => l.kind === 'equipment')!
    const ir = read().itemRequirements.find((l) => l.id === mic.irLineId)!
    expect(ir).toMatchObject({
      projectId: P,
      lineNumber: maxLine + 1,
      partNumber: 'MX418',
      qty: 1,
      crmSystem: 'CO-09',
      task: 'CO-09 Add lectern mic',
      lineStatus: 'Open order',
    })
    expect(ir.extPrice).toBe(mic.unitPrice)
    expect(synced.lines.find((l) => l.kind === 'labor')!.irLineId ?? null).toBeNull()
    expect((await getChangeOrder(created.id))!.irLines[mic.id]).toBe(maxLine + 1)
    const history = (await getChangeOrder(created.id))!.history.map((h) => h.text)
    expect(history).toContain('Client signed')
    expect(history[0]).toBe(`Synced to D365 as ${num}`)
  })

  it('waits on the director for a big CO, and a send back returns it to pricing', async () => {
    const c4 = co(4)
    expect((await getChangeOrder(c4.id))!.waitingOn).toEqual(['director'])
    await expect(sendChangeOrderToClient(c4.id)).rejects.toThrow('Finish internal approval')
    await signInAs(DANA)
    expect((await getChangeOrder(c4.id))!.canApprove).toEqual(['director'])
    await expect(decideChangeOrderStep(c4.id, 'director', 'rejected')).rejects.toThrow('Say what needs to change')
    await decideChangeOrderStep(c4.id, 'director', 'rejected', 'Split the GC floor cuts out')
    expect(co(4).status).toBe('pricing')
    await signInAs(MARCUS)
    await submitChangeOrder(c4.id)
    // A new round needs every step again
    expect((await getChangeOrder(c4.id))!.waitingOn).toEqual(['engineering', 'director'])
  })

  it('keeps edits to requested and pricing, and lets the PM reopen', async () => {
    const c7 = co(7)
    await expect(saveChangeOrderLine(c7.id, { kind: 'other', description: 'Lift', qty: 1, unitCost: 100, unitPrice: 150 })).rejects.toThrow('Reopen')
    await reviseChangeOrder(c7.id)
    await saveChangeOrderLine(c7.id, { kind: 'other', description: 'Lift', qty: 1, unitCost: 100, unitPrice: 150 })
    const line = co(7).lines.at(-1)!
    await removeChangeOrderLine(c7.id, line.id)
    expect(co(7).lines.some((l) => l.id === line.id)).toBe(false)
  })

  it('takes a declined CO off the financial log', async () => {
    await signInAs(CLIENT)
    const c3 = co(3)
    await expect(decidePortalChangeOrder(c3.id, { decision: 'declined', reason: '' })).rejects.toThrow('Tell the team why')
    await decidePortalChangeOrder(c3.id, { decision: 'declined', reason: 'Not this year' })
    expect(co(3).status).toBe('declined')
    expect(read().billingLines.some((l) => l.documentId === c3.documentId)).toBe(false)
    expect(read().notifications.some((n) => n.userId === MARCUS && n.event === 'changeOrder.declined')).toBe(true)
  })

  it('builds the CO log totals', async () => {
    const log = await listChangeOrders(P)
    const price = (c: ChangeOrder) => changeOrderTotals(c).price
    const signed = read().changeOrders.filter((c) => c.projectId === P && c.status === 'signed')
    expect(log.approvedTotal).toBeCloseTo(signed.reduce((s, c) => s + price(c), 0))
    expect(log.revisedContract).toBeCloseTo(log.originalContract + log.approvedTotal)
    expect(log.pendingClientTotal).toBe(price(co(3)))
    expect(log.unsyncedCount).toBe(1)
    expect(log.canManage).toBe(true)
  })

  it('voids an unsigned CO but never a signed one', async () => {
    await expect(voidChangeOrder(co(1).id, 'x')).rejects.toThrow('deduct CO')
    await voidChangeOrder(co(5).id, 'Owner dropped it')
    expect(co(5).status).toBe('void')
  })
})

describe('change orders in the portal', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs(CLIENT)
  })

  it('shows only what went to the client', async () => {
    const list = await listPortalChangeOrders(P)
    expect(list.map((c) => c.number)).toEqual(['CO-003', 'CO-001', 'CO-002', 'CO-008'])
    await expect(getPortalChangeOrder(co(4).id)).rejects.toThrow('Change order not found')
    await expect(listPortalChangeOrders('p-p-1057')).rejects.toThrow('Project not found')
  })

  it('keeps internal people out', async () => {
    await signInAs(MARCUS)
    await expect(listPortalChangeOrders(P)).rejects.toThrow('The portal is for client accounts')
  })
})

describe('change orders on D365 Items Required and RFIs', () => {
  beforeEach(() => resetDemo())

  it('tags CO lines on the IR the way D365 does', () => {
    expect(irTagFor('CO-001')).toBe('CO-01')
    expect(irTagFor('CO-012')).toBe('CO-12')
  })

  it('links every equipment line of a synced CO to an IR line, reusing the one the IR already has', () => {
    const db = read()
    const synced = db.changeOrders.filter((c) => c.d365 && db.itemRequirements.some((l) => l.projectId === c.projectId))
    expect(synced.length).toBeGreaterThan(0)
    for (const c of synced) {
      for (const l of c.lines.filter((x) => x.kind === 'equipment')) {
        const ir = db.itemRequirements.find((x) => x.id === l.irLineId)
        expect(ir, `${c.id} ${l.partNumber}`).toBeDefined()
        expect(ir!.crmSystem).toBe(irTagFor(c.number))
      }
    }
    // CO-001's display is the IR line the D365 seed already carries, not a second copy
    const first = synced.find((c) => c.number === 'CO-001')!
    const mx = db.itemRequirements.filter((l) => l.projectId === first.projectId && l.partNumber === 'MX-55' && l.crmSystem === 'CO-01')
    expect(mx).toHaveLength(1)
    // Unsynced CO-002 on Grace Fellowship has nothing linked yet
    expect(co(2).lines.every((l) => !l.irLineId)).toBe(true)
    // Line numbers stay unique per project
    const nums = db.itemRequirements.filter((l) => l.projectId === first.projectId).map((l) => l.lineNumber)
    expect(new Set(nums).size).toBe(nums.length)
  })

  it('starts a change order from an RFI and lists it on the RFI', async () => {
    await signInAs(MARCUS)
    const rfi = read().rfis.find((r) => r.projectId === P && r.costImpact === 'Yes')!
    const created = await createChangeOrder({
      projectId: P,
      title: rfi.subject,
      reason: 'Unforeseen condition',
      source: { kind: 'rfi', rfiId: rfi.id },
    })
    expect(created.source).toMatchObject({ kind: 'rfi', rfiId: rfi.id, ref: `RFI-${String(rfi.seq).padStart(2, '0')}` })
    const detail = (await getChangeOrder(created.id))!
    expect(detail.sourceRfi).toMatchObject({ id: rfi.id, link: `/projects/${P}/rfis/${rfi.id}` })
    expect(detail.sourceLabel).toBe(`RFI, ${detail.sourceRfi!.number}`)
    expect((await listChangeOrdersForRfi(rfi.id)).map((c) => c.id)).toContain(created.id)
    expect(
      read().activity.some((a) => a.entity === 'rfi' && a.entityId === rfi.id && a.field === 'changeOrder' && a.newValue === created.number),
    ).toBe(true)
    await expect(
      createChangeOrder({ projectId: 'p-p-1057', title: 'x', reason: 'Owner request', source: { kind: 'rfi', rfiId: rfi.id } }),
    ).rejects.toThrow('not on this project')
  })

  it('points the seeded lobby display CO at its RFI', () => {
    const lobby = co(5)
    const rfi = read().rfis.find((r) => r.id === lobby.source.rfiId)
    expect(rfi?.subject).toMatch(/lobby display/i)
  })
})
