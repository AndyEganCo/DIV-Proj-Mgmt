import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import writeXlsxFile, { type Cell, type Row } from 'write-excel-file/universal'
import { coExtCost, coExtPrice, coTotals, coUnitPrice, CO_CHECKLIST } from '@/data/api'
import type { ChangeOrderForm, CoFormLine, KickoffForm, RfiForm, TransmittalForm } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { bandCell, cell, labelCell, p, type DocxCell, type DocxDocument, type DocxTable } from './docx'

/*
  Each Div form as an export: the change order as the xlsx "Contract
  modification" sheet (live formulas, cost columns to the right of the print
  area like the template), the others as Word documents in the real forms'
  table layout. Colors are spreadsheet and Word colors, not UI tokens.
*/

const d = (iso: string | null | undefined) => (iso ? formatDate(iso, 'M/d/yyyy') : '')
const long = (iso: string | null | undefined) => (iso ? formatDate(iso, 'MMMM d, yyyy') : '')
const two = (n: string) => n.replace(/^[A-Z]+-0*/, '').padStart(2, '0')

// ---------- RFI ----------

export function rfiDocx(f: RfiForm, logo?: Uint8Array): DocxDocument {
  const W = [5215, 5745]
  const body = [
    p(f.intro, { after: 8 }),
    ...f.items.flatMap((it, i) => [
      p(`${i + 1}. ${it.question}`, { after: 4 }),
      ...(it.reference ? [p(`Reference: ${it.reference}`, { italic: true, after: 4 })] : []),
      ...(it.proposal ? [p(`Proposed: ${it.proposal}`, { after: 8 })] : [p('', { after: 4 })]),
    ]),
    p(f.closing, { after: 4 }),
  ]
  const table: DocxTable = {
    type: 'table',
    widths: W,
    rows: [
      [labelCell('RFI #:', two(f.number)), labelCell('SUBMITTED TO:', f.submittedTo)],
      [labelCell('DATE:', d(f.date)), cell('')],
      [labelCell('NEEDED BY:', d(f.neededBy)), labelCell('SUBMITTED BY:', f.submittedByCompany)],
      [labelCell('PROJECT:', f.projectName), cell('')],
      [labelCell('PROJECT #:', f.projectNumber), cell('')],
      [bandCell('RFI DESCRIPTION', 2)],
      [{ paras: body, span: 2 }],
      [labelCell('ATTACHMENTS:', f.attachments, { span: 2 })],
      [labelCell('SUBMITTED BY:', f.submittedByPerson, { span: 2 })],
      [bandCell('RESPONSE TO RFI', 2)],
      [{ paras: (f.response || ' ').split('\n').map((t) => p(t, { after: 4 })), span: 2 }],
      [labelCell('RESPONSE BY:', f.responseBy), labelCell('DATE:', d(f.responseDate))],
    ],
  }
  return { blocks: [table], logo, headerTitle: 'REQUEST FOR INFORMATION (RFI)', footerText: `Diversified ${f.number} ${f.projectNumber}` }
}

// ---------- Submittal transmittal ----------

const box = (on: boolean) => (on ? '[X]' : '[  ]')

export function transmittalDocx(f: TransmittalForm, logo?: Uint8Array): DocxDocument {
  const head: DocxTable = {
    type: 'table',
    widths: [1500, 4900, 1500, 2900],
    rows: [
      [cell('PROJECT:', { bold: true }), cell(`${f.projectNumber} / ${f.projectName}`), cell('NUMBER:', { bold: true }), cell(f.number)],
      [cell('TO:', { bold: true }), cell(`${f.to.company}\n${f.to.address}`), cell('DATE:', { bold: true }), cell(long(f.date))],
      [cell('ATTN:', { bold: true }), cell(f.to.attn), cell('RE:', { bold: true }), cell(f.re)],
    ],
  }
  const sending = (['Product Data', 'Shop Drawings', 'Samples', 'Drawings', 'Other'] as const).map((s) => `${box(f.sending === s)} ${s}`).join('   ')
  const forWhat = (['Review and Approval', 'Information', 'Record', 'Construction'] as const).map((s) => `${box(f.submittedFor === s)} ${s}`).join('   ')
  const what: DocxTable = {
    type: 'table',
    widths: [2400, 8400],
    rows: [
      [cell('WE ARE SENDING:', { bold: true }), cell(sending)],
      [cell('SUBMITTED FOR:', { bold: true }), cell(forWhat)],
      [cell('DUE DATE:', { bold: true }), cell(long(f.dueDate))],
    ],
  }
  const items: DocxTable = {
    type: 'table',
    widths: [2000, 4600, 1400, 1900, 900],
    rows: [
      ['Submittal no', 'Submittal name', 'Revision', 'Type', 'Copies'].map((h) => cell(h, { bold: true, color: 'FFFFFF', shade: '7B7B7B' })),
      ...(f.items.length ? f.items : [{ number: '', name: '', revision: '', type: '', copies: 0 }]).map((it) => [
        cell(it.number),
        cell(it.name),
        cell(it.revision),
        cell(it.type),
        cell(it.copies ? String(it.copies) : ''),
      ]),
    ],
  }
  const foot: DocxTable = {
    type: 'table',
    widths: [1500, 9300],
    rows: [
      [cell('REMARKS:', { bold: true }), cell(f.remarks || ' ')],
      [cell('CC:', { bold: true }), cell(f.cc || ' ')],
      [cell('FROM:', { bold: true }), cell(`${f.fromName}, One Diversified`)],
    ],
  }
  return { blocks: [head, p(''), what, p(''), items, p(''), foot], logo, headerTitle: 'TRANSMITTAL', footerText: `${f.projectNumber} transmittal ${f.number}` }
}

// ---------- Kickoff and turnover ----------

export function kickoffDocx(f: KickoffForm, logo?: Uint8Array): DocxDocument {
  const i = f.info
  const W = [2300, 3100, 2300, 3100]
  const pair = (a: string, av: string, b: string, bv: string): DocxCell[] => [cell(a, { bold: true }), cell(av), cell(b, { bold: true }), cell(bv)]
  const money = (n: number) => (n ? `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}` : '$')
  const num = (n: number) => (n ? String(n) : '')
  const sections = [...new Set(f.questions.map((q) => q.section))]
  const blocks: DocxDocument['blocks'] = [
    p('Save in DPC. Update date at each modification.', { italic: true, size: 8, align: 'right', after: 2 }),
    p('Implementation Kickoff and Turnover', { bold: true, size: 15, align: 'center', after: 4 }),
    p(`Creation date: ${d(f.createdDate)}      Date modified: ${d(f.modifiedDate)}`, { align: 'center', after: 8 }),
    {
      type: 'table',
      widths: W,
      rows: [
        [bandCell('Project information', 4)],
        pair('Customer name:', i.customer, 'Project name:', i.projectName),
        pair('Sales executive:', i.salesExec, 'Project number:', i.projectNumber),
        pair('Project manager:', i.projectManager, 'Project value:', money(i.projectValue)),
        pair('Project coordinator:', i.coordinator, 'Shop location (build):', i.shopLocation),
        pair('Engineer:', i.engineer, 'Delivery location:', i.deliveryLocation),
        pair('Purchasing rep:', i.purchasingRep, 'Full height racks:', num(i.fullHeightRacks)),
        pair('Program manager:', i.programManager, 'Small racks:', num(i.smallRacks)),
        pair('Fab. manager:', i.fabManager, 'Number of systems:', num(i.systems)),
        [cell('Note: Standard workplace build needs 2 weeks notice, larger builds need 4 weeks notice', { italic: true, span: 4, size: 9 })],
        [bandCell('Hours and dates', 4)],
        pair('Fabrication hours:', num(f.hours.fabrication), 'Control hours:', num(f.hours.control)),
        pair('DSP hours:', num(f.hours.dsp), 'Shop testing hours:', num(f.hours.shopTesting)),
        pair('Field commissioning hours:', num(f.hours.fieldCommissioning), 'Rack ship date:', d(f.dates.rackShip)),
        pair('Rack test date:', d(f.dates.rackTest), 'Client turnover date:', d(f.dates.clientTurnover)),
        pair('First date of operations:', d(f.dates.firstOperations), '', ''),
      ],
    },
    p(''),
    {
      type: 'table',
      widths: [3600, 2000, 5200],
      rows: [
        [cell('Engineering deliverables', { bold: true, color: 'FFFFFF', shade: '7B7B7B' }), cell('Date', { bold: true, color: 'FFFFFF', shade: '7B7B7B' }), cell('Notes', { bold: true, color: 'FFFFFF', shade: '7B7B7B' })],
        ...f.deliverables.map((x) => [cell(x.label), cell(d(x.date)), cell(x.notes)]),
      ],
    },
    ...sections.flatMap((s) => [
      p(''),
      {
        type: 'table' as const,
        widths: [5200, 1600, 4000],
        rows: [
          [cell(s, { bold: true, color: 'FFFFFF', shade: '7B7B7B' }), cell('Answer', { bold: true, color: 'FFFFFF', shade: '7B7B7B' }), cell('Notes', { bold: true, color: 'FFFFFF', shade: '7B7B7B' })],
          ...f.questions.filter((q) => q.section === s).map((q) => [cell(q.question), cell(q.answer), cell(q.notes)]),
        ],
      },
    ]),
    p(''),
    { type: 'table', widths: [10800], rows: [[bandCell('Scope of work and notes', 1)], [cell(f.scope || ' ')]] },
  ]
  return { blocks, logo, footerText: `${i.projectNumber} kickoff and turnover` }
}

// ---------- Change order xlsx ----------

const MONEY = '$#,##0.00;($#,##0.00)'
const PCT = '0.0%'
const thin = { borderStyle: 'thin' as const, borderColor: '#000000' }

type Formula = { value: string; type: 'Formula'; format?: string; fontWeight?: 'bold' }
const fx = (value: string, format = MONEY): Formula => ({ value, type: 'Formula', format })
const txt = (value: string, extra: Record<string, unknown> = {}): Cell => (value ? ({ value, type: String, ...extra } as Cell) : null)
const box2 = (on: boolean) => txt(on ? 'X' : '', { align: 'center', fontWeight: 'bold' })

/**
 * Rows in the template's grid: column B item, C manufacturer, D model,
 * E description, F qty, G unit price, H extended price, then hidden from print
 * K unit cost, L margin, M 1 - margin, N extended cost, O notes.
 */
export function coSheet(f: ChangeOrderForm): Row[] {
  const rows: Row[] = []
  const blank = (): Row => Array.from({ length: 15 }, () => null)
  const at = (row: Row, col: string, c: Cell | Formula) => {
    row['ABCDEFGHIJKLMNO'.indexOf(col)] = c as Cell
    return row
  }
  const push = (...cells: [string, Cell | Formula][]) => {
    const r = blank()
    cells.forEach(([c, v]) => at(r, c, v))
    rows.push(r)
    return rows.length
  }
  // Rows 1 to 4 leave room for the logo image, as in the template
  push(['A', null])
  push(['A', null])
  push(['A', null])
  push(['A', null])
  const lbl = (s: string) => txt(s, { fontWeight: 'bold' })
  const span2 = (s: string) => txt(s, { fontWeight: 'bold', columnSpan: 2 })
  push(['B', lbl('CLIENT:')], ['C', txt(f.client.name, { fontWeight: 'bold' })], ['F', txt('CONTRACT MODIFICATION', { fontWeight: 'bold', fontSize: 14 })])
  push(['B', lbl('ATTN:')], ['C', txt(f.client.attn)], ['F', txt(`CHANGE ORDER # ${f.number}`, { fontWeight: 'bold', fontSize: 14 })])
  push(['B', lbl('ADDRESS:')], ['C', txt(f.client.address1)], ['F', lbl('PROJECT IMPACT')], ['H', lbl('SHIP TO')])
  push(['B', lbl('ADDRESS:')], ['C', txt(f.client.address2)], ['H', box2(f.shipTo === 'norcross')], ['I', txt('NORCROSS')])
  push(['F', box2(f.impact.schedule)], ['G', txt('SCHEDULE')], ['H', box2(f.shipTo === 'clientSite')], ['I', txt('CLIENT SITE')])
  push(['B', span2('CLIENT NAME')], ['D', txt(f.clientName)], ['F', box2(f.impact.equipment)], ['G', txt('EQUIPMENT')], ['H', box2(f.shipTo === 'other')], ['I', txt(f.shipTo === 'other' ? `OTHER: ${f.shipToOther}` : 'OTHER (Below)')])
  push(['B', span2('INTERNAL PROJECT NUMBER')], ['D', txt(f.projectNumber)], ['F', box2(f.impact.services)], ['G', txt('SERVICES')], ['H', lbl('TERMS')])
  push(['B', span2('MODIFICATION NUMBER')], ['D', txt(f.number)], ['F', box2(f.impact.other)], ['G', txt('OTHER')], ['H', box2(f.terms === 'billComplete')], ['I', txt('Bill Complete')], ['K', txt('Bill Complete requires approval for more than 25k', { textColor: '#666666' })])
  push(['B', span2('PROJECT MANAGER')], ['D', txt(f.projectManager)], ['F', box2(f.reason === 'clientRequest')], ['G', txt('CLIENT REQUEST')], ['H', box2(f.terms === '50/40/10')], ['I', txt('50/40/10')], ['K', txt('Standard Terms, no approval required', { textColor: '#666666' })])
  push(['B', span2('ACCOUNT MANAGER')], ['D', txt(f.accountManager)], ['F', box2(f.reason === 'scopeChange')], ['G', txt('SCOPE CHANGE')], ['H', box2(f.terms === 'other')], ['I', txt(f.terms === 'other' ? `Other: ${f.termsOther}` : 'Other')])
  push(['B', span2('SUBMISSION DATE')], ['D', txt(long(f.submissionDate))], ['F', lbl('MODIFICATION TITLE')])
  push(['B', span2('WRITTEN BY')], ['D', txt(f.writtenBy)], ['F', txt(f.title)])
  push(['A', null])
  push(['B', txt('Narrative Summary', { fontWeight: 'bold', backgroundColor: '#D9D9D9' })])
  push(['B', { value: f.narrative || ' ', type: String, wrap: true, alignVertical: 'top', columnSpan: 7, height: 64 } as Cell])
  push(['A', null])

  const head = ['Item', 'Manufacturer', 'Model', 'Description', 'Qty', 'Unit Price', 'Extended Price']
  const section = (title: string, lines: CoFormLine[], minRows: number, totalLabel: string) => {
    push(['B', txt(title, { fontWeight: 'bold', backgroundColor: '#D9D9D9' })])
    const hr = blank()
    'BCDEFGH'.split('').forEach((c, i) => at(hr, c, txt(head[i], { fontWeight: 'bold', align: 'center', ...thin })))
    ;['Unit Cost', 'Margin %', 'Margin Calc.', 'Ext. Cost', 'Notes'].forEach((h, i) => at(hr, 'KLMNO'[i], txt(h, { fontWeight: 'bold', textColor: '#666666' })))
    rows.push(hr)
    const first = rows.length + 1
    const count = Math.max(minRows, lines.length)
    for (let i = 0; i < count; i++) {
      const l = lines[i]
      const n = rows.length + 1
      const r = blank()
      at(r, 'B', txt(String(i + 1).padStart(2, '0'), { align: 'center', ...thin }))
      at(r, 'C', l ? txt(l.manufacturer, thin) : ({ value: '', type: String, ...thin } as Cell))
      at(r, 'D', l ? txt(l.model, thin) : ({ value: '', type: String, ...thin } as Cell))
      at(r, 'E', l ? ({ value: l.description, type: String, wrap: true, ...thin } as Cell) : ({ value: '', type: String, ...thin } as Cell))
      at(r, 'F', l && l.qty ? ({ value: l.qty, type: Number, align: 'center', ...thin } as Cell) : ({ value: '', type: String, ...thin } as Cell))
      at(r, 'G', { ...fx(`IF(M${n}=0,0,K${n}/M${n})`), ...thin } as Formula)
      at(r, 'H', { ...fx(`G${n}*F${n}`), ...thin } as Formula)
      at(r, 'K', l ? ({ value: l.unitCost, type: Number, format: MONEY } as Cell) : null)
      at(r, 'L', { value: l?.margin ?? 0.2, type: Number, format: PCT } as Cell)
      at(r, 'M', fx(`1-L${n}`, PCT))
      at(r, 'N', fx(`K${n}*F${n}`))
      at(r, 'O', l ? txt(l.notes) : null)
      rows.push(r)
    }
    const last = rows.length
    const t = rows.length + 1
    push(['F', txt(totalLabel, { fontWeight: 'bold', align: 'right' })], ['H', { ...fx(`SUM(H${first}:H${last})`), fontWeight: 'bold' }], ['L', fx(`IF(H${t}=0,0,(H${t}-N${t})/H${t})`, PCT)], ['M', txt('Ext. Total')], ['N', fx(`SUM(N${first}:N${last})`)])
    return t
  }
  const eq = section('EQUIPMENT & HARDWARE MODIFICATIONS', f.equipment, 6, 'TOTAL EQUIPMENT & HARDWARE MODIFICATIONS:')
  const sv = section('PROFESSIONAL SERVICES & MISCELLANEOUS MODIFICATIONS', f.services, 6, 'TOTAL PROFESSIONAL SERVICES & MISCELLANEOUS MODIFICATIONS:')
  push(['A', null])
  const net = rows.length + 1
  push(['B', lbl('Scheduled Completion Date Prior to Modification')], ['E', txt(d(f.completionBefore))], ['F', txt('NET MODIFICATION PRICE IMPACT', { fontWeight: 'bold', align: 'right', columnSpan: 2 })], ['H', { ...fx(`H${eq}+H${sv}`), fontWeight: 'bold' }], ['K', txt('Blended:')], ['L', fx(`IF(H${net}=0,0,(H${net}-(N${eq}+N${sv}))/H${net})`, PCT)])
  const base = rows.length + 1
  push(['F', txt('BASE CONTRACT VALUE*', { align: 'right', columnSpan: 2 })], ['H', { value: f.baseContractValue, type: Number, format: MONEY } as Cell])
  push(['B', lbl('Estimated Completion Date Inclusive of Modification')], ['E', txt(d(f.completionAfter))], ['F', txt('PRIOR MODIFICATIONS VALUE', { align: 'right', columnSpan: 2 })], ['H', { value: f.priorModificationsValue, type: Number, format: MONEY } as Cell])
  push(['F', txt('CURRENT PROJECT VALUE**', { fontWeight: 'bold', align: 'right', columnSpan: 2 })], ['H', { ...fx(`H${net}+H${base}+H${base + 1}`), fontWeight: 'bold' }], ['K', txt('Approval required if margin is less than 20.', { textColor: '#666666' })])
  push(['A', null])
  push(['B', txt('X', { fontWeight: 'bold' })], ['L', lbl('CO Checklist')], ['N', lbl('Initial')])
  push(['B', txt('CLIENT SIGNATURE', { fontWeight: 'bold', topBorderStyle: 'thin' })], ['G', txt('DATE', { fontWeight: 'bold', topBorderStyle: 'thin' })], ['K', txt(CO_CHECKLIST[0])])
  CO_CHECKLIST.slice(1).forEach((c, i) => {
    if (i === 1) push(['B', txt('*Base Contract Value is EXCLUSIVE of reimbursable expenses to include freight, travel, hardware, and taxes as applicable.', { fontSize: 8 })], ['K', txt(c)])
    else if (i === 2) push(['B', txt('**All additional reimbursable expenses to include freight, travel, hardware, and taxes will be additional as required.', { fontSize: 8 })], ['K', txt(c)])
    else push(['K', txt(c)])
  })
  push(['E', txt('CONFIDENTIAL', { textColor: '#E4002B', fontSize: 8, align: 'center' })])
  return rows
}

/**
 * Print setup the writer does not offer: fit to one page wide and print only
 * columns A to I, so the cost columns stay internal, as in the template.
 */
export function withPrintSetup(xlsx: ArrayBuffer, sheetName: string, lastRow: number): Uint8Array {
  const files = unzipSync(new Uint8Array(xlsx))
  const sheetPath = 'xl/worksheets/sheet1.xml'
  let sheet = strFromU8(files[sheetPath])
  sheet = sheet.replace(/(<worksheet[^>]*>)/, '$1<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>')
  const setup = '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup orientation="portrait" fitToWidth="1" fitToHeight="0"/>'
  sheet = sheet.includes('<drawing') ? sheet.replace('<drawing', `${setup}<drawing`) : sheet.replace('</worksheet>', `${setup}</worksheet>`)
  files[sheetPath] = strToU8(sheet)
  const wb = strFromU8(files['xl/workbook.xml']).replace(
    /<definedNames\/>|<definedNames>/,
    (m) => `<definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">'${sheetName}'!$A$1:$I$${lastRow}</definedName>${m === '<definedNames/>' ? '</definedNames>' : ''}`,
  )
  files['xl/workbook.xml'] = strToU8(wb)
  return zipSync(files)
}

export async function coXlsxBytes(f: ChangeOrderForm, logo?: ArrayBuffer): Promise<Uint8Array> {
  const raw = await (await coWorkbook(f, logo)).toArrayBuffer()
  return withPrintSetup(raw, f.number, coSheet(f).length)
}

export async function coWorkbook(f: ChangeOrderForm, logo?: ArrayBuffer) {
  return writeXlsxFile(
    coSheet(f),
    {
    sheet: f.number,
    columns: [{ width: 2 }, { width: 10 }, { width: 18 }, { width: 18 }, { width: 44 }, { width: 7 }, { width: 14 }, { width: 16 }, { width: 14 }, { width: 3 }, { width: 11 }, { width: 9 }, { width: 11 }, { width: 12 }, { width: 30 }],
    images: logo ? [{ content: logo, contentType: 'image/png', width: 52, height: 52, dpi: 96, anchor: { row: 1, column: 3 }, title: 'Diversified' }] : undefined,
    },
    { fontFamily: 'Arial', fontSize: 9 },
  )
}

/** Plain numbers for previews and tests that mirror the sheet's formulas */
export const coLineView = (l: CoFormLine) => ({ unitPrice: coUnitPrice(l), extPrice: coExtPrice(l), extCost: coExtCost(l) })
export { coTotals }

