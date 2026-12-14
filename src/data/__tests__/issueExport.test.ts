import { trackerWorkbook } from '@/features/meeting/xlsx'
import { getIssueListExport, listIssueRows, PROJECT_HEADERS, previewTrackerImport, safeFileName, signInAs, TRACKER_HEADERS } from '../api'
import { read, resetDemo } from '../store'

const PROJECT = 'p-p-1042'

describe('issue list Excel export', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs('u-marcus-bell')
  })

  it('exports the issues given, in the order given, with the tracker columns for one project', async () => {
    const rows = await listIssueRows({ projectId: PROJECT })
    const ids = rows.slice(0, 5).map((r) => r.id).reverse()
    const exp = await getIssueListExport(ids, { projectId: PROJECT })
    expect(exp.headers).toEqual(TRACKER_HEADERS)
    expect(exp.sheetName).toBe('Tracker')
    const code = read().projects.find((p) => p.id === PROJECT)!.code
    expect(exp.fileName).toMatch(new RegExp(`^${code} Issues \\d{4}-\\d{2}-\\d{2}\\.xlsx$`))
    const byId = new Map(rows.map((r) => [r.id, r]))
    expect(exp.rows.map((r) => r['SHORT DESC'])).toEqual(ids.map((id) => byId.get(id)!.title))
  })

  it('adds project columns when the export spans projects', async () => {
    const rows = await listIssueRows({})
    expect(new Set(rows.map((r) => r.projectId)).size).toBeGreaterThan(1)
    const exp = await getIssueListExport(rows.map((r) => r.id))
    expect(exp.headers).toEqual([...TRACKER_HEADERS, ...PROJECT_HEADERS])
    expect(exp.fileName).toMatch(/^All projects Issues /)
    expect(exp.rows.every((r) => typeof r['PROJECT ID'] === 'string' && r['PROJECT ID'])).toBe(true)
  })

  it('names the file by project when the all issues list is filtered to one project', async () => {
    const rows = (await listIssueRows({})).filter((r) => r.projectId === PROJECT)
    const exp = await getIssueListExport(rows.map((r) => r.id))
    expect(exp.headers).toEqual(TRACKER_HEADERS)
    expect(exp.fileName.startsWith(rows[0].projectCode)).toBe(true)
  })

  it('never includes issues outside what the person can see', async () => {
    const db = read()
    const mine = new Set(db.projectMembers.filter((m) => m.userId === 'u-marcus-bell').map((m) => m.projectId))
    const other = db.issues.find((i) => !mine.has(i.projectId))
    expect(other).toBeDefined()
    const own = db.issues.find((i) => i.projectId === PROJECT)!
    const all = await getIssueListExport([own.id, other!.id, 'i-does-not-exist'])
    expect(all.rows).toHaveLength(1)
    // A project scope only takes that project's issues
    const scoped = await getIssueListExport([own.id, other!.id], { projectId: PROJECT })
    expect(scoped.rows.map((r) => r['SHORT DESC'])).toEqual([own.title])
  })

  it('keeps file names safe', () => {
    expect(safeFileName('A/B:C*D?"E<F>G|H')).toBe('A B C D E F G H')
  })

  it('round trips through the tracker import', async () => {
    const rows = await listIssueRows({ projectId: PROJECT })
    const exp = await getIssueListExport(rows.map((r) => r.id), { projectId: PROJECT })
    const buf = new Uint8Array(await trackerWorkbook(exp).toArrayBuffer())
    const preview = await previewTrackerImport('p-p-1085', exp.fileName, buf)
    expect(preview.missingColumns).toEqual([])
    expect(preview.rows).toHaveLength(rows.length)
    expect(preview.rows.map((r) => r.title)).toEqual(exp.rows.map((r) => r['SHORT DESC']))
    expect(preview.rows.map((r) => r.status)).toEqual(exp.rows.map((r) => r.STATUS))
    expect(preview.rows.map((r) => r.priority)).toEqual(exp.rows.map((r) => r.PRIORITY))
    expect(preview.rows.map((r) => r.dueDate)).toEqual(exp.rows.map((r) => r['DUE DATE']))
  })

  it('writes text that looks like a formula as plain text', async () => {
    const own = read().issues.find((i) => i.projectId === PROJECT)!
    const exp = await getIssueListExport([own.id], { projectId: PROJECT })
    exp.rows[0]['SHORT DESC'] = '=HYPERLINK("http://x","y")'
    const buf = new Uint8Array(await trackerWorkbook(exp).toArrayBuffer())
    const { unzipSync, strFromU8 } = await import('fflate')
    const sheet = strFromU8(unzipSync(buf)['xl/worksheets/sheet1.xml'])
    expect(sheet).not.toContain('<f>')
  })
})
