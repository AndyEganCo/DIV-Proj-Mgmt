import { strFromU8, unzipSync } from 'fflate'
import { buildChangeOrderDraft, buildKickoffDraft, buildRfiDraft, buildTransmittalDraft, signInAs } from '@/data/api'
import { read, resetDemo } from '@/data/store'
import { buildDocx, documentXml } from '../export/docx'
import { coSheet, coXlsxBytes, kickoffDocx, rfiDocx, transmittalDocx } from '../export/forms'

const MARCUS = 'u-marcus-bell'
const GRACE = 'p-p-1042'

beforeEach(async () => {
  resetDemo()
  await signInAs(MARCUS)
})

const cellText = (rows: ReturnType<typeof coSheet>) =>
  rows.flatMap((r) => r.map((c) => (c && typeof c === 'object' && 'value' in c ? String(c.value) : c == null ? '' : String(c)))).filter(Boolean)

describe('Div form exports', () => {
  it('writes the RFI as a Word file in the real form layout', () => {
    const f = { ...buildRfiDraft(read(), GRACE, MARCUS), number: 'RFI-05', title: 'Rack power' }
    f.items = [{ question: 'Confirm PD-DC-125R & rack layout', proposal: '(6) PD-DC-125R', reference: 'Sheet A6' }]
    const logo = new Uint8Array([137, 80, 78, 71])
    const files = unzipSync(buildDocx(rfiDocx(f, logo)))
    expect(Object.keys(files)).toEqual(expect.arrayContaining(['word/document.xml', 'word/header1.xml', 'word/media/circle-d.png', '[Content_Types].xml']))
    const xml = strFromU8(files['word/document.xml'])
    for (const s of ['RFI #: ', '>05<', 'RFI DESCRIPTION', 'RESPONSE TO RFI', 'NEEDED BY: ', 'Confirm PD-DC-125R &amp; rack layout', 'w:fill="7B7B7B"']) expect(xml).toContain(s)
    expect(strFromU8(files['word/header1.xml'])).toContain('REQUEST FOR INFORMATION (RFI)')
  })

  it('writes the transmittal and the kickoff form', () => {
    const db = read()
    const t = db.transmittals.find((x) => x.documentId === 'd-p-1042-dwg')!
    const tr = documentXml(transmittalDocx(buildTransmittalDraft(db, GRACE, MARCUS, { kind: 'transmittal', id: t.id, label: '' })))
    expect(tr).toContain('WE ARE SENDING:')
    expect(tr).toContain('[X] Shop Drawings')
    expect(tr).toContain('IFC Rev 1')
    const ko = documentXml(kickoffDocx(buildKickoffDraft(db, GRACE, MARCUS)))
    expect(ko).toContain('Implementation Kickoff and Turnover')
    expect(ko).toContain('Is control programming in our scope?')
    expect(ko).toContain('Marcus Bell')
  })

  it('lays out the change order sheet with live formulas', async () => {
    const f = buildChangeOrderDraft(read(), GRACE, MARCUS)
    f.number = 'CO-04'
    f.equipment = [{ manufacturer: 'Middle Atlantic', model: 'PD-DC-125R', description: 'DC power (FOH)', qty: 4, unitCost: 455.38, margin: 0.2, notes: '' }]
    const rows = coSheet(f)
    const text = cellText(rows)
    for (const s of ['CONTRACT MODIFICATION', 'CHANGE ORDER # CO-04', 'EQUIPMENT & HARDWARE MODIFICATIONS', 'PD-DC-125R', 'NET MODIFICATION PRICE IMPACT', 'CURRENT PROJECT VALUE**', 'CLIENT SIGNATURE', 'Ran spellcheck'])
      expect(text).toContain(s)
    expect(text.some((t) => /^IF\(M\d+=0,0,K\d+\/M\d+\)$/.test(t))).toBe(true)
    const files = unzipSync(await coXlsxBytes(f))
    expect(strFromU8(files['xl/worksheets/sheet1.xml'])).toContain('fitToWidth="1"')
    expect(strFromU8(files['xl/workbook.xml'])).toContain(`'CO-04'!$A$1:$I$${rows.length}`)
  })
})
