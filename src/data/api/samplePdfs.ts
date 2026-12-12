import { hex, PAGE, PdfDocument, type PdfPage, type Rgb, textWidth, wrapText } from '@/lib/pdf/writer'

/**
 * Fictional sample files for the mock SharePoint library: a change order, an issued
 * drawing set and a submittal package, drawn from the demo data so the numbers on the
 * page match the screen. The real app never builds these. It shows the files that
 * are already in the project's SharePoint site (see sharePointFiles.ts).
 */

const NAVY = hex('#141A55')
const BLUE = hex('#00ABFA')
const DEEP = hex('#0762C8')
const INK = hex('#1F2333')
const GREY = hex('#6B7086')
const RULE = hex('#C9CEDF')
const TINT = hex('#EEF1FB')
const RED = hex('#E4002B')
const WHITE: Rgb = [1, 1, 1]

const usd = (v: number) => `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export interface ProjectBlock {
  name: string
  /** D365 project id, HOWATLAN-0021142 */
  number: string
  client: string
  site: string
}

function letterhead(p: PdfPage, title: string, project: ProjectBlock) {
  p.rect(0, 0, p.width, 6, { fill: NAVY })
  p.text(48, 52, 'DIVERSIFIED', { size: 15, font: 'bold', color: NAVY })
  p.text(48, 66, 'Audio, video and media systems integration', { size: 7.5, color: GREY })
  p.text(p.width - 48, 52, title, { size: 15, font: 'bold', color: NAVY, align: 'right' })
  p.text(p.width - 48, 66, `${project.number}  |  ${project.name}`, { size: 7.5, color: GREY, align: 'right' })
  p.line(48, 80, p.width - 48, 80, { stroke: RULE, lineWidth: 0.75 })
}

function footer(p: PdfPage, left: string, page: number, pages: number) {
  p.line(48, p.height - 40, p.width - 48, p.height - 40, { stroke: RULE, lineWidth: 0.5 })
  p.text(48, p.height - 26, left, { size: 7, color: GREY })
  p.text(p.width - 48, p.height - 26, `Page ${page} of ${pages}`, { size: 7, color: GREY, align: 'right' })
}

function field(p: PdfPage, x: number, y: number, label: string, value: string, width = 220) {
  p.text(x, y, label.toUpperCase(), { size: 6.5, font: 'bold', color: GREY })
  wrapText(value, 9.5, width).slice(0, 2).forEach((line, i) => p.text(x, y + 13 + i * 12, line, { size: 9.5, color: INK }))
}

// ---------- Change order ----------

export interface ChangeOrderPdfInput {
  project: ProjectBlock
  coNumber: string
  title: string
  /** Draft or Signed */
  purpose: string
  value: number
  issuedDate: string
  pmName: string
  quoteNumber: string
  signedDate?: string
  signedBy?: string
}

/** Split a CO value into plausible pricing lines that add up to the total. */
export function changeOrderLines(title: string, value: number): { item: string; detail: string; amount: number }[] {
  const shares = [0.56, 0.27, 0.11]
  const parts = shares.map((s) => Math.round((value * s) / 10) * 10)
  const last = value - parts.reduce((a, b) => a + b, 0)
  return [
    { item: 'Equipment and materials', detail: `Hardware, cabling and mounting for: ${title.toLowerCase()}`, amount: parts[0] },
    { item: 'Installation labor', detail: 'Field labor, rough in through trim out', amount: parts[1] },
    { item: 'Programming and commissioning', detail: 'DSP and control updates, test and verify', amount: parts[2] },
    { item: 'Project management and engineering', detail: 'Drawing updates, submittals, coordination', amount: last },
  ]
}

export function buildChangeOrderPdf(i: ChangeOrderPdfInput): Uint8Array {
  const doc = new PdfDocument()
  const p = doc.addPage(PAGE.letter)
  letterhead(p, 'Change Order', i.project)

  p.text(48, 112, `${i.coNumber}  ${i.title}`, { size: 14, font: 'bold', color: INK })
  const signed = i.purpose === 'Signed'
  const tag = signed ? 'SIGNED' : 'DRAFT FOR OWNER REVIEW'
  const tw = textWidth(tag, 7, 'bold') + 14
  p.rect(p.width - 48 - tw, 100, tw, 16, signed ? { fill: hex('#00BFB2') } : { stroke: hex('#FC9630'), lineWidth: 1 })
  p.text(p.width - 48 - tw / 2, 111, tag, { size: 7, font: 'bold', color: signed ? WHITE : hex('#A35A00'), align: 'center' })

  field(p, 48, 140, 'Client', i.project.client)
  field(p, 300, 140, 'Project', `${i.project.name} (${i.project.number})`)
  field(p, 48, 180, 'Site', i.project.site)
  field(p, 300, 180, 'D365 quote', i.quoteNumber)
  field(p, 48, 220, 'Date issued', i.issuedDate)
  field(p, 300, 220, 'Project manager', i.pmName)

  p.text(48, 272, 'SCOPE OF CHANGE', { size: 6.5, font: 'bold', color: GREY })
  let y = p.paragraph(
    48,
    288,
    `Diversified will furnish and install the following in addition to the contracted scope: ${i.title.toLowerCase()}. Work includes updates to the IFC drawings and BOM, coordination with the general contractor, and commissioning of the affected systems. Schedule impact is none unless noted.`,
    p.width - 96,
    { size: 9.5, color: INK },
  )

  y += 14
  p.rect(48, y, p.width - 96, 20, { fill: TINT })
  p.text(56, y + 13.5, 'Item', { size: 8, font: 'bold', color: NAVY })
  p.text(p.width - 56, y + 13.5, 'Amount', { size: 8, font: 'bold', color: NAVY, align: 'right' })
  y += 20
  for (const line of changeOrderLines(i.title, i.value)) {
    p.text(56, y + 15, line.item, { size: 9.5, font: 'bold', color: INK })
    p.text(56, y + 27, line.detail, { size: 8, color: GREY })
    p.text(p.width - 56, y + 15, usd(line.amount), { size: 9.5, color: INK, align: 'right' })
    y += 36
    p.line(48, y, p.width - 48, y, { stroke: RULE, lineWidth: 0.5 })
  }
  p.text(p.width - 160, y + 22, 'Change order total', { size: 9.5, font: 'bold', color: INK, align: 'right' })
  p.text(p.width - 56, y + 22, usd(i.value), { size: 12, font: 'bold', color: NAVY, align: 'right' })

  y += 56
  p.text(48, y, 'TERMS', { size: 6.5, font: 'bold', color: GREY })
  y = p.paragraph(
    48,
    y + 14,
    'Pricing is valid for 30 days. Billing follows the contract schedule of values. Equipment is ordered on receipt of the signed change order. All other terms of the original agreement remain in effect.',
    p.width - 96,
    { size: 8.5, color: GREY },
  )

  // Signature blocks
  const sy = Math.max(y + 36, 640)
  const col = (p.width - 96 - 24) / 2
  ;[
    { who: 'Accepted by client', name: signed ? (i.signedBy ?? 'Owner representative') : '', date: signed ? (i.signedDate ?? '') : '' },
    { who: 'Diversified', name: i.pmName, date: i.issuedDate },
  ].forEach((b, k) => {
    const x = 48 + k * (col + 24)
    if (b.name) p.text(x + 4, sy - 6, b.name, { size: 15, font: 'italic', color: DEEP })
    p.line(x, sy, x + col, sy, { stroke: INK, lineWidth: 0.75 })
    p.text(x, sy + 12, b.who, { size: 7.5, color: GREY })
    p.text(x + col, sy + 12, b.date ? `Date ${b.date}` : 'Date', { size: 7.5, color: GREY, align: 'right' })
  })

  footer(p, `${i.coNumber} ${i.title}${signed ? ' - signed' : ''}.pdf`, 1, 1)
  return doc.toBytes({ title: `${i.coNumber} ${i.title}`, author: i.pmName, subject: 'Change order' })
}

// ---------- Drawing set ----------

export interface DrawingSetPdfInput {
  project: ProjectBlock
  revisionLabel: string
  purpose: string
  issuedDate: string
  changeSummary: string
  /** Oldest first, up to and including this revision */
  history: { label: string; date: string; summary: string }[]
  engineer: string
  rooms: string[]
  rackItems: { part: string; manufacturer: string; description: string }[]
}

const SHEETS = [
  { no: 'TA00-T001', title: 'Cover sheet and sheet index' },
  { no: 'TA01-A101', title: 'AV floor plan' },
  { no: 'TA01-C501', title: 'Rack elevations' },
  { no: 'TA01-F601', title: 'Video and audio signal flow' },
] as const

function titleBlock(p: PdfPage, i: DrawingSetPdfInput, sheet: (typeof SHEETS)[number]) {
  const x = p.width - 210
  const top = 24
  const bottom = p.height - 24
  p.rect(24, top, p.width - 48, p.height - 48, { stroke: INK, lineWidth: 1.5 })
  p.line(x, top, x, bottom, { stroke: INK, lineWidth: 1 })
  p.text(x + 14, top + 30, 'DIVERSIFIED', { size: 14, font: 'bold', color: NAVY })
  p.text(x + 14, top + 44, 'Systems integration', { size: 7, color: GREY })
  let y = top + 70
  const row = (label: string, value: string, h = 34) => {
    p.line(x, y, p.width - 24, y, { stroke: RULE, lineWidth: 0.5 })
    p.text(x + 10, y + 12, label.toUpperCase(), { size: 5.5, font: 'bold', color: GREY })
    wrapText(value, 8, 170)
      .slice(0, 2)
      .forEach((l, k) => p.text(x + 10, y + 23 + k * 10, l, { size: 8, color: INK }))
    y += h
  }
  row('Client', i.project.client)
  row('Project', i.project.name, 40)
  row('Site', i.project.site, 40)
  row('Project number', i.project.number)
  row('Engineer', i.engineer)
  // Revision table
  p.line(x, y, p.width - 24, y, { stroke: RULE, lineWidth: 0.5 })
  p.text(x + 10, y + 12, 'REVISIONS', { size: 5.5, font: 'bold', color: GREY })
  y += 18
  i.history.slice(-5).forEach((h) => {
    p.text(x + 10, y + 8, h.label, { size: 6.5, font: 'bold', color: INK })
    p.text(x + 176, y + 8, h.date, { size: 6.5, color: GREY, align: 'right' })
    p.text(x + 10, y + 17, wrapText(h.summary, 6, 180)[0] ?? '', { size: 6, color: GREY })
    y += 22
  })
  // Sheet number box
  const sy = bottom - 96
  p.line(x, sy, p.width - 24, sy, { stroke: INK, lineWidth: 1 })
  p.text(x + 10, sy + 14, 'SHEET TITLE', { size: 5.5, font: 'bold', color: GREY })
  p.text(x + 10, sy + 28, sheet.title.toUpperCase(), { size: 8.5, font: 'bold', color: INK })
  p.text(x + 10, sy + 48, `${i.purpose === 'IFC' ? 'ISSUED FOR CONSTRUCTION' : 'FOR REVIEW'}  ${i.revisionLabel.toUpperCase()}`, { size: 6.5, font: 'bold', color: DEEP })
  p.text(x + 10, sy + 58, i.issuedDate, { size: 6.5, color: GREY })
  p.text(p.width - 34, sy + 84, sheet.no, { size: 20, font: 'bold', color: NAVY, align: 'right' })
}

function coverSheet(p: PdfPage, i: DrawingSetPdfInput) {
  p.text(70, 110, i.project.client.toUpperCase(), { size: 12, font: 'bold', color: GREY })
  p.text(70, 150, i.project.name, { size: 30, font: 'bold', color: NAVY })
  p.text(70, 178, 'Audio visual systems', { size: 16, color: INK })
  p.text(70, 210, `${i.purpose === 'IFC' ? 'Issued for construction' : 'Design intent, for review'}, ${i.revisionLabel}, ${i.issuedDate}`, { size: 11, color: DEEP })
  p.text(70, 280, 'SHEET INDEX', { size: 8, font: 'bold', color: GREY })
  SHEETS.forEach((s, k) => {
    p.text(70, 302 + k * 20, s.no, { size: 10, font: 'bold', color: INK })
    p.text(170, 302 + k * 20, s.title, { size: 10, color: INK })
  })
  p.text(70, 420, 'REVISION NOTES', { size: 8, font: 'bold', color: GREY })
  p.paragraph(70, 440, i.changeSummary, 520, { size: 10, color: INK })
  p.text(70, 560, 'GENERAL NOTES', { size: 8, font: 'bold', color: GREY })
  ;[
    '1. Verify all dimensions in the field before rough in. Report conflicts to the Diversified PM.',
    '2. Conduit, back boxes and power by the electrical contractor unless noted.',
    '3. Cable numbers on these sheets match the wirelist. Do not renumber in the field.',
    '4. Do not build or order from a superseded revision.',
  ].forEach((t, k) => p.text(70, 580 + k * 16, t, { size: 9, color: INK }))
}

function floorPlan(p: PdfPage, i: DrawingSetPdfInput) {
  const rooms = i.rooms.length ? i.rooms.slice(0, 6) : ['Main room']
  const area = { x: 60, y: 60, w: p.width - 330, h: p.height - 150 }
  const cols = Math.min(3, rooms.length)
  const rows = Math.ceil(rooms.length / cols)
  const w = area.w / cols
  const h = area.h / rows
  rooms.forEach((room, k) => {
    const x = area.x + (k % cols) * w
    const y = area.y + Math.floor(k / cols) * h
    p.rect(x, y, w, h, { stroke: INK, lineWidth: 2.5 })
    p.text(x + 12, y + 20, room.toUpperCase(), { size: 9, font: 'bold', color: INK })
    // display wall, speakers and a camera in each room
    p.rect(x + w / 2 - 50, y + 8, 100, 6, { fill: BLUE })
    ;[0.25, 0.5, 0.75].forEach((f) => p.circle(x + w * f, y + h * 0.45, 7, { stroke: DEEP, lineWidth: 1 }))
    p.rect(x + w - 26, y + h - 30, 14, 10, { stroke: RED, lineWidth: 1 })
    p.text(x + w - 30, y + h - 34, `CAM-${k + 1}`, { size: 6, color: RED, align: 'right' })
    p.line(x + w * 0.25, y + h * 0.45, x + w - 19, y + h - 30, { stroke: GREY, lineWidth: 0.5, dash: [3, 2] })
  })
  p.text(area.x, area.y + area.h + 26, 'LEGEND', { size: 7, font: 'bold', color: GREY })
  p.circle(area.x + 6, area.y + area.h + 40, 5, { stroke: DEEP })
  p.text(area.x + 18, area.y + area.h + 43, 'Ceiling speaker', { size: 7, color: INK })
  p.rect(area.x + 110, area.y + area.h + 36, 12, 5, { fill: BLUE })
  p.text(area.x + 128, area.y + area.h + 43, 'Display', { size: 7, color: INK })
  p.rect(area.x + 190, area.y + area.h + 35, 10, 8, { stroke: RED })
  p.text(area.x + 206, area.y + area.h + 43, 'PTZ camera, see C501 for rack', { size: 7, color: INK })
}

function rackElevation(p: PdfPage, i: DrawingSetPdfInput) {
  const items = i.rackItems.length ? i.rackItems : [{ part: 'TBD', manufacturer: 'ONE DIV', description: 'To be determined' }]
  const racks = [items.slice(0, Math.ceil(items.length / 2)), items.slice(Math.ceil(items.length / 2))]
  racks.forEach((list, r) => {
    const x = 90 + r * 380
    const top = 80
    const ru = 14
    p.text(x, top - 14, `RACK ${r + 1}, 42 RU`, { size: 9, font: 'bold', color: INK })
    p.rect(x, top, 230, ru * 42 + 12, { stroke: INK, lineWidth: 2 })
    for (let u = 0; u <= 42; u++) p.line(x - 14, top + 6 + u * ru, x - 4, top + 6 + u * ru, { stroke: RULE, lineWidth: 0.5 })
    let slot = 2
    list.forEach((item) => {
      const height = item.description.toLowerCase().includes('display') ? 1 : item.description.toLowerCase().match(/amp|switch|processor/) ? 2 : 1
      const y = top + 6 + slot * ru
      p.rect(x + 8, y, 214, height * ru - 2, { fill: TINT, stroke: NAVY, lineWidth: 0.75 })
      p.text(x + 14, y + 9.5, `${item.manufacturer} ${item.part}`.slice(0, 40), { size: 6.5, font: 'bold', color: NAVY })
      p.text(x + 240, y + 9.5, wrapText(item.description, 6.5, 120)[0] ?? '', { size: 6.5, color: GREY })
      slot += height + 1
    })
    p.text(x + 115, top + ru * 42 + 30, `${list.length} devices, see BOM for quantities`, { size: 7, color: GREY, align: 'center' })
  })
}

function signalFlow(p: PdfPage, i: DrawingSetPdfInput) {
  const rooms = (i.rooms.length ? i.rooms : ['Main room']).slice(0, 5)
  const box = (x: number, y: number, label: string, sub: string, w = 150) => {
    p.rect(x, y, w, 40, { stroke: NAVY, lineWidth: 1, fill: TINT })
    p.text(x + w / 2, y + 17, label, { size: 8, font: 'bold', color: NAVY, align: 'center' })
    p.text(x + w / 2, y + 29, sub, { size: 6.5, color: GREY, align: 'center' })
  }
  box(420, 300, 'Video matrix', 'Rack 1, U12', 170)
  box(420, 420, 'DSP', 'Rack 1, U18', 170)
  rooms.forEach((room, k) => {
    const y = 90 + k * 110
    box(70, y, `${room} inputs`, 'Wall plate, HDMI and mic')
    box(800, y, `${room} outputs`, 'Display and speakers')
    p.line(220, y + 20, 420, 320, { stroke: DEEP, lineWidth: 0.75 })
    p.line(590, 320, 800, y + 20, { stroke: DEEP, lineWidth: 0.75 })
    p.line(220, y + 26, 420, 440, { stroke: GREY, lineWidth: 0.75, dash: [4, 2] })
    p.line(590, 440, 800, y + 26, { stroke: GREY, lineWidth: 0.75, dash: [4, 2] })
    p.text(300, y + 14, `V-${100 + k}`, { size: 6, color: DEEP })
    p.text(300, y + 36, `A-${200 + k}`, { size: 6, color: GREY })
  })
  p.text(70, p.height - 60, 'Solid lines: video over HDBaseT. Dashed: Dante audio. Cable numbers match the wirelist.', { size: 7.5, color: GREY })
}

export function buildDrawingSetPdf(i: DrawingSetPdfInput): Uint8Array {
  const doc = new PdfDocument()
  const draw = [coverSheet, floorPlan, rackElevation, signalFlow]
  SHEETS.forEach((sheet, k) => {
    const p = doc.addPage(PAGE.tabloidLandscape)
    titleBlock(p, i, sheet)
    draw[k](p, i)
  })
  return doc.toBytes({ title: `${i.project.name} AV drawings ${i.revisionLabel}`, author: i.engineer, subject: 'Drawing set' })
}

// ---------- Submittal ----------

export interface SubmittalPdfInput {
  project: ProjectBlock
  number: string
  title: string
  revisionLabel: string
  issuedDate: string
  changeSummary: string
  engineer: string
  /** True for the first issue, which came back from the architect with comments */
  reviewed: boolean
  items: { part: string; manufacturer: string; description: string }[]
  seismic: boolean
}

export function buildSubmittalPdf(i: SubmittalPdfInput): Uint8Array {
  const doc = new PdfDocument()
  const items = i.items.slice(0, 3)
  const pages = 1 + items.length + (i.seismic ? 1 : 0)
  const cover = doc.addPage(PAGE.letter)
  letterhead(cover, 'Submittal', i.project)
  cover.text(48, 112, `${i.number}  ${i.title}`, { size: 14, font: 'bold', color: INK })
  field(cover, 48, 140, 'Spec section', '27 41 16, Integrated audio video systems')
  field(cover, 300, 140, 'Revision', `${i.revisionLabel}, ${i.issuedDate}`)
  field(cover, 48, 180, 'Submitted to', `Architect, for ${i.project.client}`)
  field(cover, 300, 180, 'Submitted by', `${i.engineer}, Diversified`)
  cover.text(48, 232, 'CONTENTS', { size: 6.5, font: 'bold', color: GREY })
  items.forEach((it, k) => cover.text(48, 250 + k * 16, `${k + 2}.  ${it.manufacturer} ${it.part}, ${it.description}`, { size: 9.5, color: INK }))
  if (i.seismic) cover.text(48, 250 + items.length * 16, `${items.length + 2}.  Seismic mount calculations and anchor details`, { size: 9.5, color: INK })
  cover.text(48, 330, 'NOTES', { size: 6.5, font: 'bold', color: GREY })
  cover.paragraph(48, 346, i.changeSummary, cover.width - 96, { size: 9.5, color: INK })

  // Review stamp
  const sx = cover.width - 268
  cover.rect(sx, 430, 220, 150, { stroke: i.reviewed ? RED : RULE, lineWidth: 1.5 })
  cover.text(sx + 110, 450, 'ARCHITECT REVIEW', { size: 8, font: 'bold', color: i.reviewed ? RED : GREY, align: 'center' })
  ;['No exceptions taken', 'Make corrections noted', 'Revise and resubmit', 'Rejected'].forEach((s, k) => {
    const y = 470 + k * 18
    cover.rect(sx + 14, y, 9, 9, { stroke: i.reviewed ? RED : GREY, lineWidth: 0.75 })
    if (i.reviewed && k === 2) cover.text(sx + 15, y + 8, 'X', { size: 9, font: 'bold', color: RED })
    cover.text(sx + 30, y + 8, s, { size: 8, color: i.reviewed ? RED : GREY })
  })
  if (i.reviewed) cover.text(sx + 14, 560, 'See comments 1 to 4. Provide seismic data.', { size: 7, font: 'italic', color: RED })
  else cover.text(sx + 14, 560, 'Pending review', { size: 7, font: 'italic', color: GREY })
  footer(cover, `${i.number} ${i.title} ${i.revisionLabel}.pdf`, 1, pages)

  items.forEach((it, k) => {
    const p = doc.addPage(PAGE.letter)
    letterhead(p, 'Product data', i.project)
    p.text(48, 112, it.manufacturer.toUpperCase(), { size: 8, font: 'bold', color: GREY })
    p.text(48, 132, it.part, { size: 18, font: 'bold', color: INK })
    p.text(48, 150, it.description, { size: 10, color: GREY })
    p.rect(48, 172, 240, 150, { fill: TINT })
    p.rect(88, 200, 160, 92, { stroke: NAVY, lineWidth: 1.5 })
    p.text(168, 312, 'Product image', { size: 7, color: GREY, align: 'center' })
    const specs = [
      ['Model', it.part],
      ['Manufacturer', it.manufacturer],
      ['Power', `${80 + k * 45} W typical`],
      ['Weight', `${12 + k * 7} lb`],
      ['Operating temp', '32 to 104 F'],
      ['Certifications', 'UL, FCC Class A, RoHS'],
    ]
    specs.forEach(([a, b], r) => {
      const y = 180 + r * 22
      p.line(310, y + 14, p.width - 48, y + 14, { stroke: RULE, lineWidth: 0.5 })
      p.text(310, y + 9, a, { size: 8, color: GREY })
      p.text(p.width - 48, y + 9, b, { size: 8.5, color: INK, align: 'right' })
    })
    p.text(48, 360, 'OVERVIEW', { size: 6.5, font: 'bold', color: GREY })
    p.paragraph(
      48,
      376,
      `The ${it.part} is specified for ${i.project.name}. Quantities and locations are per the IFC drawings and the project BOM. Mounting, power and data requirements are shown on the floor plan and rack elevations.`,
      p.width - 96,
      { size: 9.5, color: INK },
    )
    footer(p, `${i.number} ${i.title} ${i.revisionLabel}.pdf`, k + 2, pages)
  })

  if (i.seismic) {
    const p = doc.addPage(PAGE.letter)
    letterhead(p, 'Seismic data', i.project)
    p.text(48, 112, 'Seismic mount calculations', { size: 14, font: 'bold', color: INK })
    p.paragraph(48, 134, 'Added in response to architect comment 3. Anchor design per ASCE 7, site class D, Ip = 1.0. Calculations by the mount manufacturer.', p.width - 96, { size: 9.5, color: INK })
    const rows = [
      ['Component', 'Weight', 'Fp', 'Anchors'],
      ['Display and mount', '96 lb', '58 lb', '(4) 3/8 in toggle'],
      ['Equipment rack', '410 lb', '246 lb', '(4) 1/2 in wedge'],
      ['Ceiling speaker', '14 lb', '9 lb', 'Seismic tether'],
    ]
    rows.forEach((r, k) => {
      const y = 190 + k * 24
      if (k === 0) p.rect(48, y - 14, p.width - 96, 22, { fill: TINT })
      r.forEach((c, j) => p.text(56 + j * 128, y, c, { size: 9, font: k === 0 ? 'bold' : 'regular', color: k === 0 ? NAVY : INK }))
    })
    footer(p, `${i.number} ${i.title} ${i.revisionLabel}.pdf`, pages, pages)
  }
  return doc.toBytes({ title: `${i.number} ${i.title} ${i.revisionLabel}`, author: i.engineer, subject: 'Submittal' })
}
