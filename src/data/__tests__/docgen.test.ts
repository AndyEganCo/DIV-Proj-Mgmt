import {
  buildChangeOrderDraft,
  changeOrderToForm,
  changeOrderTotals,
  buildKickoffDraft,
  buildRfiDraft,
  buildTransmittalDraft,
  coApprovalFlags,
  coTotals,
  coUnitPrice,
  createGeneratedDocument,
  deleteGeneratedDocument,
  docFileTarget,
  fileGeneratedDocument,
  listDocgenSources,
  nextDocNumber,
  rfiToForm,
  submittalToTransmittal,
  signInAs,
  updateGeneratedDocument,
} from '../api'
import { read, resetDemo } from '../store'
import type { ChangeOrderForm, CoFormLine, RfiForm } from '../types'

const MARCUS = 'u-marcus-bell'
const GRACE = 'p-p-1042'

beforeEach(async () => {
  resetDemo()
  await signInAs(MARCUS)
})

const line = (patch: Partial<CoFormLine>): CoFormLine => ({ manufacturer: 'Middle Atlantic', model: 'X', description: '', qty: 1, unitCost: 0, margin: 0.2, notes: '', ...patch })

describe('change order math (Div template formulas)', () => {
  it('prices at cost / (1 - margin) and handles credits', () => {
    expect(coUnitPrice({ unitCost: 425, margin: 0.2 })).toBe(531.25)
    const form = {
      equipment: [line({ qty: -6, unitCost: 364.78 }), line({ qty: 6, unitCost: 455.38 })],
      services: [line({ qty: 2, unitCost: 95 })],
      baseContractValue: 1_000_000,
      priorModificationsValue: 968.19,
    }
    const t = coTotals(form)
    expect(t.equipment).toBe(679.5)
    expect(t.services).toBe(237.5)
    expect(t.net).toBe(Math.round((t.equipment + t.services) * 100) / 100)
    expect(t.currentProjectValue).toBe(Math.round((t.net + 1_000_968.19) * 100) / 100)
    expect(t.blendedMargin).toBeCloseTo(0.2, 2)
  })

  it('flags low margin and large bill complete changes for approval', () => {
    const base = buildChangeOrderDraft(read(), GRACE, MARCUS)
    const lowMargin: ChangeOrderForm = { ...base, equipment: [line({ unitCost: 1000, margin: 0.1 })] }
    expect(coApprovalFlags(lowMargin)[0]).toMatch(/Under 20% needs approval/)
    const big: ChangeOrderForm = { ...base, terms: 'billComplete', equipment: [line({ unitCost: 24000, margin: 0.25 })] }
    expect(coApprovalFlags(big)).toEqual(['Bill complete over $25,000 needs approval.'])
    expect(coApprovalFlags({ ...big, terms: '50/40/10' })).toEqual([])
  })
})

describe('drafts fill from project data', () => {
  it('numbers after the register and earlier drafts', () => {
    const db = read()
    // Seed has CO-001 to CO-008 in the change order log
    expect(nextDocNumber(db, GRACE, 'changeOrder')).toBe('CO-009')
    expect(nextDocNumber(db, GRACE, 'rfi')).toBe('RFI-08')
    expect(nextDocNumber(db, 'p-p-1057', 'rfi')).toBe('RFI-07')
  })

  it('fills a change order header, contract values and labor rows', () => {
    const db = read()
    const p = db.projects.find((x) => x.id === GRACE)!
    const f = buildChangeOrderDraft(db, GRACE, MARCUS, null, '2026-12-12')
    expect(f.projectNumber).toBe(p.number)
    expect(f.clientName).toBe(p.name)
    expect(f.client.name).toBe('Grace Fellowship Church')
    expect(f.client.attn).toBe('Pastor James Holloway')
    expect(f.projectManager).toBe('Marcus Bell')
    expect(f.writtenBy).toBe('Marcus Bell')
    expect(f.baseContractValue).toBe(p.contractValue ?? 0)
    const coValues = db.documents
      .filter((d) => d.projectId === GRACE && d.type === 'Change Order')
      .reduce((a, d) => a + (db.revisions.find((r) => r.id === d.currentRevisionId)?.value ?? 0), 0)
    expect(f.priorModificationsValue).toBeCloseTo(coValues, 2)
    expect(f.services.map((s) => s.model)).toEqual(['ENG', 'PM', 'PC', 'INSTALL LEAD', 'INSTALL TECH', 'G&A'])
  })

  it('lays out a change order from the CO log in the Div template', () => {
    const db = read()
    const co = db.changeOrders.find((x) => x.id === 'co-p-1042-1')!
    const f = buildChangeOrderDraft(db, GRACE, MARCUS, { kind: 'changeOrder', id: co.id, label: co.number })
    expect(f).toEqual(changeOrderToForm(db, co.id, MARCUS))
    expect(f.number).toBe('CO-001')
    expect(f.title).toBe(co.title)
    expect(f.narrative).toBe(co.scope)
    expect(f.equipment.map((l) => l.model)).toEqual(co.lines.filter((l) => l.kind !== 'labor').map((l) => l.partNumber))
    expect(f.services.find((r) => r.model === 'INSTALL TECH')!.qty).toBe(co.lines.find((l) => l.laborRole === 'Install tech')!.qty)
    expect(f.services.find((r) => r.model === 'PROG')).toBeDefined()
    expect(coTotals(f).net).toBeCloseTo(changeOrderTotals(co).price, 0)
  })

  it('starts an RFI from an issue with its location', () => {
    const db = read()
    const issue = db.issues.find((i) => i.projectId === GRACE && i.locationId)!
    const f = buildRfiDraft(db, GRACE, MARCUS, { kind: 'issue', id: issue.id, label: '' }, '2026-12-14')
    expect(f.title).toBe(issue.title)
    expect(f.neededBy).toBe('2026-12-18')
    expect(f.submittedTo).toBe('BrightBuild Construction / Carla Mendes')
    expect(f.items[0].question).toBe(issue.description || issue.title)
    expect(f.items[0].reference).not.toBe('')
  })

  it('builds a transmittal from a transmittal record and a kickoff form from the project', () => {
    const db = read()
    const t = db.transmittals.find((x) => x.documentId === 'd-p-1042-dwg')!
    const tr = buildTransmittalDraft(db, GRACE, MARCUS, { kind: 'transmittal', id: t.id, label: '' })
    expect(tr.items[0]).toMatchObject({ number: db.documents.find((d) => d.id === 'd-p-1042-dwg')!.number, revision: 'IFC Rev 1', type: 'Shop Drawings' })
    expect(tr.remarks).toBe(t.note)
    const ko = buildKickoffDraft(db, GRACE, MARCUS)
    expect(ko.info.projectManager).toBe('Marcus Bell')
    expect(ko.deliverables.find((x) => x.label === 'Drawing release date')?.date).not.toBeNull()
    expect(ko.questions).toHaveLength(17)
  })

  it('offers register RFIs, submittals, register COs and transmittals as sources', async () => {
    const s = await listDocgenSources(GRACE)
    expect(s.changeOrder[0].source).toMatchObject({ kind: 'changeOrder', label: expect.stringMatching(/^CO-008 /) })
    // Register documents that belong to a CO in the log are not offered twice
    expect(s.changeOrder.some((o) => o.source.kind === 'document')).toBe(false)
    expect(s.changeOrder.find((o) => o.source.kind === 'rfi')?.source.label).toBe('RFI-04 Dedicated circuits for the AV racks')
    expect(s.rfi[0].source.kind).toBe('rfi')
    expect(s.rfi.some((o) => o.source.kind === 'issue')).toBe(true)
    expect(s.transmittal[0].source.kind).toBe('submittal')
    expect(s.transmittal.some((o) => o.source.kind === 'transmittal')).toBe(true)
  })

  it('lays out a register RFI in the Div form without retyping it', () => {
    const db = read()
    const rfi = db.rfis.find((r) => r.projectId === GRACE && r.seq === 4)!
    const f = rfiToForm(db, rfi.id)
    expect(f.number).toBe('RFI-04')
    expect(f.title).toBe(rfi.subject)
    expect(f.items).toEqual([{ question: rfi.question, proposal: rfi.proposal, reference: `Spec ${rfi.specSection}, ${rfi.drawingRef}` }])
    expect(f.response).toMatch(/TP-1 has the spaces/)
    expect(f.responseDate).toBe(rfi.answeredAt!.slice(0, 10))
    expect(buildRfiDraft(db, GRACE, MARCUS, { kind: 'rfi', id: rfi.id, label: '' })).toEqual(f)
  })

  it('starts a CO from an answered RFI and a transmittal from a submittal', () => {
    const db = read()
    const rfi = db.rfis.find((r) => r.projectId === GRACE && r.seq === 4)!
    const co = buildChangeOrderDraft(db, GRACE, MARCUS, { kind: 'rfi', id: rfi.id, label: '' })
    expect(co.rfiRef).toBe('RFI-04')
    expect(co.title).toBe('Dedicated circuits for the AV racks per RFI-04')
    const sub = db.submittals.find((x) => x.projectId === GRACE && x.seq === 2)!
    const t = submittalToTransmittal(db, sub.id, MARCUS)
    expect(t.re).toBe(`SUB-002 Rev 0 ${sub.title}`)
    expect(t.sending).toBe('Product Data')
    expect(t.items).toHaveLength(1)
    expect(t.to.attn).not.toBe('')
  })
})

describe('file names and folders follow the DPC standard', () => {
  it('files a CO in its own folder under 1600 with the Div file name', () => {
    const db = read()
    const p = db.projects.find((x) => x.id === GRACE)!
    const f = { ...buildChangeOrderDraft(db, GRACE, MARCUS), number: 'CO-03', title: 'Racks Power', rfiRef: 'RFI-05' }
    const t = docFileTarget({ number: 'HOWATLAN-0020999', name: p.name }, f, '2026-11-16')
    expect(t.folder).toBe('1000-PROJECT_MANAGE/1600-CHANGE_ORDERS/CO-03 - Racks Power')
    expect(t.base).toBe('0020999 - Grace Fellowship CO3 RFI05 Racks Power 111626')
    const r = { ...buildRfiDraft(db, GRACE, MARCUS), number: 'RFI-05', title: 'Rack Power' }
    expect(docFileTarget({ number: 'HOWATLAN-0020999', name: p.name }, r, '2026-11-16')).toEqual({
      folder: '1000-PROJECT_MANAGE/1400-COMMUNICATIONS/1450-RFI/RFI-05 Rack Power',
      base: 'Diversified RFI-05 HOWATLAN-0020999 Grace Fellowship - Rack Power',
    })
  })
})

describe('generated documents api', () => {
  it('creates, edits with audit, files to SharePoint and keeps the CO log entry in step', async () => {
    const doc = await createGeneratedDocument(GRACE, 'changeOrder')
    expect(doc.status).toBe('draft')
    const form = doc.form as ChangeOrderForm
    await updateGeneratedDocument(doc.id, { ...form, title: 'Add lobby display', equipment: [line({ unitCost: 800, margin: 0.2 })] })
    const audit = read().activity.filter((a) => a.entityId === doc.id && a.action === 'updated')
    expect(audit.map((a) => a.field)).toEqual(['title', 'value'])
    const filed = await fileGeneratedDocument(doc.id)
    expect(filed.status).toBe('filed')
    expect(filed.version).toBe(1)
    expect(filed.folderPath).toBe(`1000-PROJECT_MANAGE/1600-CHANGE_ORDERS/${form.number} - Add lobby display`)
    expect(filed.fileNames.map((n) => n.split('.').pop())).toEqual(['xlsx', 'pdf'])
    expect(filed.sharePointUrl).toContain('1600-CHANGE_ORDERS')
    // The blank draft went into the CO log as CO-009 and follows the form while it is priced
    expect(form.number).toBe('CO-009')
    expect(doc.source?.kind).toBe('changeOrder')
    const co = read().changeOrders.find((x) => x.id === doc.source!.id)!
    expect(co).toMatchObject({ number: 'CO-009', title: 'Add lobby display', status: 'requested' })
    expect(changeOrderTotals(co).price).toBe(1000)
    // The CO workflow owns the register document, so filing adds none
    expect(read().documents.some((d) => d.projectId === GRACE && d.number === form.number)).toBe(false)
    expect((await fileGeneratedDocument(doc.id)).version).toBe(2)
    await expect(deleteGeneratedDocument(doc.id)).rejects.toThrow(/stay on record/)
  })

  it('puts a blank RFI in the RFI log as a draft and removes it if the draft is deleted unused', async () => {
    const doc = await createGeneratedDocument(GRACE, 'rfi')
    const form = doc.form as RfiForm
    expect(form.number).toBe('RFI-08')
    const rfi = () => read().rfis.find((r) => r.id === doc.source?.id)
    expect(rfi()).toMatchObject({ seq: 8, status: 'Draft', subject: 'Untitled RFI' })
    await updateGeneratedDocument(doc.id, { ...form, title: 'Stage pocket depth', items: [{ question: 'Is the pocket 4 inches deep?', proposal: 'Use 4 inch pockets', reference: 'AV-501' }] })
    expect(rfi()).toMatchObject({ subject: 'Stage pocket depth', question: 'Is the pocket 4 inches deep?', proposal: 'Use 4 inch pockets', drawingRef: 'AV-501' })
    await deleteGeneratedDocument(doc.id)
    expect(rfi()).toBeUndefined()
  })

  it('seeds a filed RFI and transmittal and a CO draft on P-1042', () => {
    const docs = read().generatedDocuments.filter((d) => d.projectId === GRACE)
    expect(docs.map((d) => `${d.number} ${d.status}`).sort()).toEqual(['CO-004 draft', 'RFI-04 filed', 'TR-01 filed'])
  })
})
