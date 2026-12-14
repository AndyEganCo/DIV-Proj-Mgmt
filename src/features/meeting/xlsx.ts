import writeXlsxFile, { type Cell, type Row } from 'write-excel-file/universal'
import { TRACKER_DATE_COLUMNS, TRACKER_HEADERS, type ExportHeader, type TrackerExport } from '@/data/api'

/*
  Excel export in the tracker's layout: row 1 is the header row with the
  tracker's exact column names, so the file opens like the sheet people know
  and imports back. Hex values here are spreadsheet colors (Excel has no CSS
  tokens): navy #001E62 for the header band, status red #E4002B for past due.
*/

const NAVY = '#001E62'
const RED = '#E4002B'

const WIDTHS: Partial<Record<ExportHeader, number>> = {
  'TASK NUM': 11,
  'ACTIVITY-AREA': 26,
  'SHORT DESC': 42,
  'CONCEPT-SYST': 22,
  'OWNER-PM': 18,
  MOTIVE: 20,
  STATUS: 16,
  PRIORITY: 11,
  'PAST DUE': 10,
  DETAILS: 50,
  'UPDATE-NEXT': 46,
  'ASSIGNED TO': 18,
  RESPONSIBLE: 24,
  'INFORM-COMPLETE': 24,
  CONSULTED: 24,
  'Include in Meeting Agenda': 14,
  'Inform (Keep in the loop)': 24,
  'Created By': 18,
  'Modified By': 18,
  'ASSIGNED TO EMAIL': 30,
  'INFORM-COMPLETE EMAIL': 34,
  'PROJECT ID': 18,
  PROJECT: 30,
}

const headersOf = (data: TrackerExport) => data.headers ?? TRACKER_HEADERS

/** Date only strings become real Excel dates at UTC midnight, so no time zone shifts the day. */
const excelDate = (iso: string) => new Date(`${iso}T00:00:00Z`)

export function trackerSheet(data: TrackerExport): Row[] {
  const headers = headersOf(data)
  const header: Row = headers.map((h) => ({
    value: h,
    fontWeight: 'bold',
    textColor: '#FFFFFF',
    backgroundColor: NAVY,
    alignVertical: 'center',
    wrap: true,
    height: 30,
  }))
  const body = data.rows.map((row) =>
    headers.map((h): Cell => {
      const v = row[h] ?? null
      if (v === null || v === '') return null
      if ((TRACKER_DATE_COLUMNS as readonly ExportHeader[]).includes(h) && typeof v === 'string') return { value: excelDate(v), type: Date, format: 'mm/dd/yyyy' }
      if (h === 'PAST DUE' && typeof v === 'number')
        return v > 0 ? { value: v, type: Number, textColor: RED, fontWeight: 'bold' } : { value: v, type: Number }
      if (h === 'PRIORITY' && v === 'Critical') return { value: v, type: String, textColor: RED, fontWeight: 'bold' }
      if (typeof v === 'number') return { value: v, type: Number }
      // Always a plain text cell, never a formula, so text like "=HYPERLINK(...)" stays text
      return { value: v, type: String, wrap: h === 'DETAILS' || h === 'UPDATE-NEXT' || h === 'SHORT DESC', alignVertical: 'top' }
    }),
  )
  return [header, ...body]
}

export function trackerWorkbook(data: TrackerExport) {
  const rows = trackerSheet(data)
  const headers = headersOf(data)
  return writeXlsxFile(rows, {
    sheet: data.sheetName,
    columns: headers.map((h) => ({ width: WIDTHS[h] ?? 13 })),
    stickyRowsCount: 1,
    stickyColumnsCount: 1,
    autoFilter: { from: { row: 1, column: 1 }, to: { row: rows.length, column: headers.length } },
    orientation: 'landscape',
  })
}

export async function downloadTracker(data: TrackerExport) {
  const blob = await trackerWorkbook(data).toBlob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = data.fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
