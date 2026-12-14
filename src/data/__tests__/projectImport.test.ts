import { importProjects, listProjects, planProjectImport, previewProjectImport, readD365ProjectsExport, signInAs } from '@/data/api'
import { read, resetDemo } from '@/data/store'
import { readXlsx } from '@/lib/xlsx'
import { makeXlsx } from '@/test/makeXlsx'

const HEADER = [
  'Project ID', 'Project name', 'Legal entity', 'Project contract ID', 'Customer name', 'Project type', 'Project Status', 'Project stage',
  'Integration source', 'CP/PW_Certified Payroll', 'Sales engineer', 'Actual start date', 'Actual end date', 'Contract value',
  'Service project value', 'Contract vehicle', 'Project coordinator', 'Program manager', 'WBS status', 'Created with project 2.0',
]
const row = (id: string, name: string, client: string, extra: Partial<Record<string, string | number>> = {}) =>
  HEADER.map((h) => extra[h] ?? ({ 'Project ID': id, 'Project name': name, 'Customer name': client, 'Project Status': 'Integration', 'Project stage': 'In process', 'Contract value': 1234567.89, 'Program manager': 'Riley Sutter', 'Project coordinator': 'Casey Lund' } as Record<string, string | number>)[h] ?? null)

const toBuffer = (u8: Uint8Array) => u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer

describe('D365 project import', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs('u-andy-egan')
  })

  it('reads the export columns and leaves contract values out', () => {
    const wb = readXlsx(makeXlsx([HEADER, row('howatlan-0030001', 'Lakeside Worship AVL', 'Lakeside Church', { 'Actual start date': 46000 })]))
    const { rows } = readD365ProjectsExport(wb.sheets)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ row: 2, number: 'HOWATLAN-0030001', name: 'Lakeside Worship AVL', customerName: 'Lakeside Church' })
    expect(rows[0].info).toMatchObject({ status: 'Integration', stage: 'In process', programManager: 'Riley Sutter', coordinator: 'Casey Lund', actualStart: '2025-12-09', actualEnd: null })
    expect(JSON.stringify(rows[0])).not.toContain('1234567')
  })

  it('refuses a file that is not a Projects export', () => {
    expect(() => readD365ProjectsExport(readXlsx(makeXlsx([['TASK NUM', 'SHORT DESC']])).sheets)).toThrow(/D365 Projects export/)
  })

  it('plans adds, updates, no changes and skips', () => {
    const db = read()
    const known = db.projects[0]
    const client = db.organizations.find((o) => o.id === known.clientOrgId)!
    const wb = readXlsx(
      makeXlsx([
        HEADER,
        row('HOWATLAN-0030002', 'New Hall', 'New Client'),
        row(known.number, known.name + ' Phase 2', client.name),
        row('HOWATLAN-0030002', 'Again', 'New Client'),
        row('BAD-1', 'Bad', 'X'),
        row('HOWATLAN-0030003', 'No client', ''),
      ]),
    )
    const lines = planProjectImport(db, readD365ProjectsExport(wb.sheets).rows)
    expect(lines.map((l) => l.action)).toEqual(['add', 'update', 'skip', 'skip', 'skip'])
    expect(lines[1].changes).toContain('Name')
    expect(lines[2].reason).toMatch(/twice/)
    expect(lines[3].reason).toMatch(/not a D365 ID/)
    expect(lines[4].reason).toMatch(/customer/)
  })

  it('adds new projects, updates known ones and leaves issues and teams alone', async () => {
    const before = read()
    const known = before.projects[0]
    const members = before.projectMembers.filter((m) => m.projectId === known.id).length
    const issues = before.issues.filter((i) => i.projectId === known.id).length
    const file = makeXlsx([HEADER, row('HOWATLAN-0030004', 'Harbor Arena', 'Harbor Sports'), row(known.number, 'Renamed in D365', 'Renamed Client')])
    const preview = await previewProjectImport('Projects_123.xlsx', toBuffer(file))
    expect(await importProjects(preview)).toEqual({ added: 1, updated: 1 })
    const db = read()
    const added = db.projects.find((p) => p.number === 'HOWATLAN-0030004')!
    expect(added).toMatchObject({ name: 'Harbor Arena', d365: { status: 'Integration', programManager: 'Riley Sutter' } })
    expect(db.organizations.find((o) => o.id === added.clientOrgId)?.name).toBe('Harbor Sports')
    const updated = db.projects.find((p) => p.id === known.id)!
    expect(updated.name).toBe('Renamed in D365')
    expect(db.projectMembers.filter((m) => m.projectId === known.id)).toHaveLength(members)
    expect(db.issues.filter((i) => i.projectId === known.id)).toHaveLength(issues)
    // A second run of the same file changes nothing
    const again = await previewProjectImport('Projects_123.xlsx', toBuffer(file))
    expect(again.lines.map((l) => l.action)).toEqual(['same', 'same'])
    expect((await listProjects()).some((p) => p.number === 'HOWATLAN-0030004')).toBe(true)
  })

  it('puts the D365 program manager on the team as PM when they have an account', async () => {
    const pmUser = read().users.find((u) => u.id === 'u-marcus-bell')!
    const file = makeXlsx([HEADER, row('HOWATLAN-0030006', 'Chapel Refresh', 'Chapel Co', { 'Program manager': pmUser.name.toUpperCase() })])
    await importProjects(await previewProjectImport('p.xlsx', toBuffer(file)))
    const db = read()
    const p = db.projects.find((x) => x.number === 'HOWATLAN-0030006')!
    expect(p.pmId).toBe(pmUser.id)
    expect(db.projectMembers).toContainEqual({ projectId: p.id, userId: pmUser.id, role: 'pm' })
  })

  it('checks the file type and size', async () => {
    await expect(previewProjectImport('projects.csv', new ArrayBuffer(10))).rejects.toThrow(/xlsx/)
    await expect(previewProjectImport('big.xlsx', new ArrayBuffer(6 * 1024 * 1024))).rejects.toThrow(/5 MB/)
  })

  it('is admins only', async () => {
    const file = makeXlsx([HEADER, row('HOWATLAN-0030005', 'A', 'B')])
    const preview = await previewProjectImport('p.xlsx', toBuffer(file))
    await signInAs('u-marcus-bell')
    await expect(previewProjectImport('p.xlsx', toBuffer(file))).rejects.toThrow(/admins/)
    await expect(importProjects(preview)).rejects.toThrow(/admins/)
    expect(read().projects.some((p) => p.number === 'HOWATLAN-0030005')).toBe(false)
  })
})
