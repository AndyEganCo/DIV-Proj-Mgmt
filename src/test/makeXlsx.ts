import { strToU8, zipSync } from 'fflate'

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const col = (i: number) => {
  let s = ''
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}

/** A minimal one sheet .xlsx, for tests. Strings are inline, numbers are numbers. */
/** `outline` gives each row's group level, as a Smartsheet export has it. */
export function makeXlsx(rows: (string | number | null)[][], sheetName = 'Sheet1', outline: number[] = []): Uint8Array<ArrayBuffer> {
  const body = rows
    .map((cells, r) => {
      const cs = cells
        .map((v, c) => {
          if (v == null) return ''
          const ref = `${col(c)}${r + 1}`
          return typeof v === 'number' ? `<c r="${ref}"><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`
        })
        .join('')
      return `<row r="${r + 1}"${outline[r] ? ` outlineLevel="${outline[r]}"` : ''}>${cs}</row>`
    })
    .join('')
  const ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
  const zip = zipSync({
    'xl/workbook.xml': strToU8(`<workbook ${ns}><sheets><sheet name="${esc(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    ),
    'xl/worksheets/sheet1.xml': strToU8(`<worksheet ${ns}><sheetData>${body}</sheetData></worksheet>`),
  })
  return new Uint8Array(zip)
}
