import { strFromU8, unzipSync } from 'fflate'

/**
 * Small .xlsx reader for the browser. An .xlsx file is a zip of XML parts; we
 * only need cell values, so this reads the workbook, shared strings and each
 * sheet and returns plain rows. No formulas are evaluated: cached values are used.
 */

export type CellValue = string | number | boolean | null

export interface Sheet {
  name: string
  /** rows[r][c], zero based. Row r is Excel row r + 1. */
  rows: CellValue[][]
  /** Outline (indent) level of each row, as Smartsheet and grouped Excel sheets export it. 0 when not grouped. */
  outline: number[]
}

export interface Workbook {
  sheets: Sheet[]
  /** True when the workbook counts dates from 1904 (old Mac Excel) */
  date1904: boolean
}

/** Largest single part of a workbook we unpack (a sheet with tens of thousands of rows is well under this). */
const MAX_PART_BYTES = 64 * 1024 * 1024

const parser = () => new DOMParser()

function xml(files: Record<string, Uint8Array>, path: string): Document | null {
  const data = files[path]
  if (!data) return null
  const doc = parser().parseFromString(strFromU8(data), 'application/xml')
  if (doc.getElementsByTagName('parsererror').length) throw new Error(`Could not read ${path}`)
  return doc
}

const byTag = (el: Document | Element, tag: string) => Array.from(el.getElementsByTagNameNS('*', tag))

/** Text of a shared string or inline string, joining rich text runs. */
function stringItem(el: Element) {
  return byTag(el, 't')
    .filter((t) => !t.parentElement || t.parentElement.localName !== 'rPh') // skip phonetic hints
    .map((t) => t.textContent ?? '')
    .join('')
}

/** "AB12" to zero based column index 27 */
export function columnIndex(ref: string) {
  const letters = ref.match(/^[A-Z]+/i)?.[0].toUpperCase() ?? 'A'
  let n = 0
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

function attr(el: Element, localName: string) {
  for (const a of Array.from(el.attributes)) if (a.localName === localName) return a.value
  return null
}

function resolveTarget(target: string) {
  if (target.startsWith('/')) return target.slice(1)
  return `xl/${target.replace(/^\.\//, '')}`
}

export function readXlsx(data: ArrayBuffer | Uint8Array): Workbook {
  let files: Record<string, Uint8Array>
  let tooBig = false
  try {
    // Only the XML parts are read, and none may unpack past MAX_PART_BYTES, so a crafted
    // file cannot blow up memory in the browser
    files = unzipSync(data instanceof Uint8Array ? data : new Uint8Array(data), {
      filter: (f) => {
        if (!f.name.endsWith('.xml') && !f.name.endsWith('.rels')) return false
        if (f.originalSize > MAX_PART_BYTES) tooBig = true
        return !tooBig
      },
    })
  } catch {
    throw new Error('This file is not an Excel workbook. Save it as .xlsx and try again.')
  }
  if (tooBig) throw new Error('This workbook is too large to read here. Save a smaller copy and try again.')
  const workbook = xml(files, 'xl/workbook.xml')
  if (!workbook) throw new Error('This file is not an Excel workbook. Save it as .xlsx and try again.')

  const rels = xml(files, 'xl/_rels/workbook.xml.rels')
  const targets = new Map<string, string>()
  if (rels) byTag(rels, 'Relationship').forEach((r) => targets.set(r.getAttribute('Id') ?? '', r.getAttribute('Target') ?? ''))

  const sst = xml(files, 'xl/sharedStrings.xml')
  const shared = sst ? byTag(sst, 'si').map(stringItem) : []

  const pr = byTag(workbook, 'workbookPr')[0]
  const date1904 = pr ? ['1', 'true'].includes(pr.getAttribute('date1904') ?? '') : false

  const sheets: Sheet[] = byTag(workbook, 'sheet').map((s, i) => {
    const name = s.getAttribute('name') ?? `Sheet${i + 1}`
    const target = targets.get(attr(s, 'id') ?? '')
    const doc = xml(files, target ? resolveTarget(target) : `xl/worksheets/sheet${i + 1}.xml`)
    return { name, ...(doc ? readSheet(doc, shared) : { rows: [], outline: [] }) }
  })
  return { sheets, date1904 }
}

function readSheet(doc: Document, shared: string[]): { rows: CellValue[][]; outline: number[] } {
  const rows: CellValue[][] = []
  const outline: number[] = []
  byTag(doc, 'row').forEach((rowEl, ri) => {
    const r = Number(rowEl.getAttribute('r') ?? ri + 1) - 1
    const row: CellValue[] = []
    let next = 0
    byTag(rowEl, 'c').forEach((c) => {
      const ref = c.getAttribute('r')
      const col = ref ? columnIndex(ref) : next
      next = col + 1
      const type = c.getAttribute('t')
      const v = byTag(c, 'v')[0]?.textContent ?? null
      let value: CellValue = null
      if (type === 's') value = v == null ? null : (shared[Number(v)] ?? null)
      else if (type === 'inlineStr') value = byTag(c, 'is')[0] ? stringItem(byTag(c, 'is')[0]) : null
      else if (type === 'b') value = v === '1'
      else if (type === 'str' || type === 'e') value = v
      else if (v != null && v !== '') value = Number(v)
      if (value !== null && value !== '') row[col] = value
    })
    for (let i = 0; i < row.length; i++) if (row[i] === undefined) row[i] = null
    rows[r] = row
    outline[r] = Number(rowEl.getAttribute('outlineLevel') ?? 0) || 0
  })
  for (let i = 0; i < rows.length; i++) {
    if (!rows[i]) rows[i] = []
    if (!outline[i]) outline[i] = 0
  }
  return { rows, outline }
}

/** Excel date serial to YYYY-MM-DD. */
export function serialToISO(serial: number, date1904 = false) {
  const days = Math.floor(serial) + (date1904 ? 1462 : 0)
  // Day 0 is 1899-12-30 once Excel's 1900 leap year bug is accounted for
  const ms = Date.UTC(1899, 11, 30) + days * 86_400_000
  return new Date(ms).toISOString().slice(0, 10)
}
