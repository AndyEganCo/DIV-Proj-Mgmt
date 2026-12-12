import { getTrackerExport, signInAs, TRACKER_HEADERS } from '@/data/api'
import { resetDemo } from '@/data/store'
import { trackerSheet, trackerWorkbook } from '../xlsx'

describe('tracker xlsx', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs('u-marcus-bell')
  })

  it('puts the tracker headers on row 1 and real dates in date columns', async () => {
    const exp = (await getTrackerExport('p-p-1042'))!
    const sheet = trackerSheet(exp)
    expect(sheet[0].map((c) => (c && typeof c === 'object' && 'value' in c ? c.value : c))).toEqual([...TRACKER_HEADERS])
    expect(sheet).toHaveLength(exp.rows.length + 1)
    const due = TRACKER_HEADERS.indexOf('DUE DATE')
    const withDue = sheet.slice(1).find((r) => r[due])!
    expect((withDue[due] as { value: unknown }).value).toBeInstanceOf(Date)
  })

  it('writes a valid xlsx package', async () => {
    const exp = (await getTrackerExport('p-p-1042'))!
    const buf = new Uint8Array(await trackerWorkbook(exp).toArrayBuffer())
    // Zip signature, which every .xlsx starts with
    expect([...buf.slice(0, 2)]).toEqual([0x50, 0x4b])
    expect(buf.length).toBeGreaterThan(2000)
  })
})
