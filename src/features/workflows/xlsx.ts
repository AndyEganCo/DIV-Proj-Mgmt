import writeXlsxFile, { type Cell, type Row } from 'write-excel-file/universal'
import type { LogExport } from '@/data/api'

/*
  Excel export for the RFI and submittal logs. Hex values here are
  spreadsheet colors (Excel has no CSS tokens): Div navy for the header band,
  status red for days past due.
*/

const NAVY = '#141A55'
const RED = '#E4002B'
const WIDE = new Set(['Title', 'Question summary', 'Response Summary', 'Follow-up Action', 'Notes'])

const excelDate = (iso: string) => new Date(`${iso}T00:00:00Z`)

export function logSheet<H extends string>(log: LogExport<H>): Row[] {
  const header: Row = log.headers.map((h) => ({ value: h, fontWeight: 'bold', textColor: '#FFFFFF', backgroundColor: NAVY, alignVertical: 'center', wrap: true, height: 30 }))
  const body = log.rows.map((row) =>
    log.headers.map((h): Cell => {
      const v = row[h]
      if (v === null || v === '') return null
      if (log.dateColumns.includes(h) && typeof v === 'string') return { value: excelDate(v), type: Date, format: 'mm/dd/yyyy' }
      if (h === 'Days past due' && typeof v === 'number') return { value: v, type: Number, textColor: RED, fontWeight: 'bold' }
      if (typeof v === 'number') return { value: v, type: Number }
      return { value: v, type: String, wrap: WIDE.has(h), alignVertical: 'top' }
    }),
  )
  return [header, ...body]
}

export async function downloadLog<H extends string>(log: LogExport<H>) {
  const rows = logSheet(log)
  const blob = await writeXlsxFile(rows, {
    sheet: log.sheetName,
    columns: log.headers.map((h) => ({ width: WIDE.has(h) ? 48 : /ball in court|submitted to|submitted by|responded by|reviewer|company/i.test(h) ? 22 : 13 })),
    stickyRowsCount: 1,
    stickyColumnsCount: 1,
    autoFilter: { from: { row: 1, column: 1 }, to: { row: rows.length, column: log.headers.length } },
    orientation: 'landscape',
  }).toBlob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = log.fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
