import writeXlsxFile, { type Row } from 'write-excel-file/universal'
import type { PeopleTemplate } from '@/data/api'

// Spreadsheet colors (Excel has no CSS tokens): Div navy header band
const NAVY = '#141A55'

export function templateRows(t: PeopleTemplate): Row[] {
  const header: Row = t.headers.map((h) => ({ value: h, fontWeight: 'bold', textColor: '#FFFFFF', backgroundColor: NAVY, height: 24, alignVertical: 'center' }))
  const example: Row = t.example.map((v) => (v ? { value: v, type: String, textColor: '#6B7280' } : null))
  return [header, example]
}

/** Downloads the people template, with the allowed values on a second sheet. */
export async function downloadPeopleTemplate(t: PeopleTemplate) {
  const notes: Row[] = [[{ value: 'How to fill it in', fontWeight: 'bold' }], ...t.notes.map((n): Row => [{ value: n, type: String, wrap: true }])]
  const blob = await writeXlsxFile([
    {
      data: templateRows(t),
      sheet: t.sheetName,
      columns: t.headers.map((h) => ({ width: h === 'Email' ? 34 : h === 'Region' ? 22 : h === 'Holidays' || h === 'Phone' ? 14 : 24 })),
      stickyRowsCount: 1,
    },
    { data: notes, sheet: 'Notes', columns: [{ width: 100 }] },
  ]).toBlob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = t.fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
