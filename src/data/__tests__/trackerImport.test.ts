import { sampleTracker } from '@/test/sampleTracker'
import { readXlsx, serialToISO } from '@/lib/xlsx'
import {
  findHeaderRow,
  importTracker,
  listImports,
  mapPriority,
  mapStatus,
  matchPerson,
  parseDateCell,
  parseTaskNum,
  pickTrackerSheet,
  previewTrackerImport,
  rowHasErrors,
  signInAs,
  splitNames,
  undoImport,
} from '../api'
import { read, resetDemo } from '../store'

const PROJECT = 'p-p-1085'
const preview = () => previewTrackerImport(PROJECT, 'tracker.xlsx', sampleTracker())

describe('xlsx reader', () => {
  it('reads every tab and finds the tracker header under the title rows', () => {
    const wb = readXlsx(sampleTracker())
    expect(wb.sheets.map((s) => s.name)).toEqual(['Instructions', 'Tracker', 'Lists'])
    const found = pickTrackerSheet(wb.sheets)
    expect(found?.sheet.name).toBe('Tracker')
    expect(found?.header.row).toBe(4)
    expect(found?.header.missing).toEqual([])
  })

  it('converts Excel date serials', () => {
    expect(serialToISO(46000)).toBe('2025-12-09')
    expect(serialToISO(1)).toBe('1899-12-31')
  })

  it('rejects files that are not workbooks', () => {
    expect(() => readXlsx(new TextEncoder().encode('TASK NUM,SHORT DESC'))).toThrow(/not an Excel workbook/)
  })

  it('needs the short description column to call it a header', () => {
    expect(findHeaderRow([['Notes'], ['TASK NUM', 'STATUS', 'PRIORITY']])).toBeNull()
    expect(findHeaderRow([['task num', 'Short Desc', 'Status']])?.columns).toEqual({ taskNum: 0, title: 1, status: 2 })
  })
})

describe('cell mapping', () => {
  it('maps tracker statuses and priorities', () => {
    expect(mapStatus('Not Started').status).toBe('Not Started')
    expect(mapStatus('Open').status).toBe('Not Started')
    expect(mapStatus('WIP').status).toBe('In Progress')
    expect(mapStatus('Waiting').status).toBe('Waiting on Info')
    expect(mapStatus('Done').status).toBe('Complete')
    expect(mapStatus('Parked').status).toBe('On Hold')
    expect(mapStatus('Need quote')).toEqual({ status: 'Not Started', known: false })
    expect(mapPriority('2').priority).toBe('High')
    expect(mapPriority('urgent').priority).toBe('Critical')
    expect(mapPriority('').priority).toBe('Medium')
    expect(mapPriority('someday').known).toBe(false)
  })

  it('reads dates as serials or typed text', () => {
    expect(parseDateCell(46000)).toBe('2025-12-09')
    expect(parseDateCell('1/15/2027')).toBe('2027-01-15')
    expect(parseDateCell('2027-02-03')).toBe('2027-02-03')
    expect(parseDateCell('')).toBeNull()
    expect(parseDateCell('TBD')).toBeUndefined()
  })

  it('reads task numbers and name lists', () => {
    expect(parseTaskNum('T-0012')).toBe(12)
    expect(parseTaskNum('t12')).toBe(12)
    expect(parseTaskNum(7)).toBe(7)
    expect(parseTaskNum('EX')).toBeNull()
    expect(splitNames('Jordan Pike, Sam Rivera / Carla Mendes and Wes Harlan')).toEqual(['Jordan Pike', 'Sam Rivera', 'Carla Mendes', 'Wes Harlan'])
  })

  it('matches names to users and contacts', () => {
    resetDemo()
    const db = read()
    const ctx = { users: db.users, contacts: db.contacts, memberIds: db.projectMembers.filter((m) => m.projectId === 'p-p-1042').map((m) => m.userId) }
    expect(matchPerson('Marcus Bell', ctx)?.id).toBe('u-marcus-bell')
    expect(matchPerson('bell, marcus', ctx)?.id).toBe('u-marcus-bell')
    expect(matchPerson('M. Bell', ctx)?.id).toBe('u-marcus-bell')
    expect(matchPerson('Dana W', ctx)?.id).toBe('u-dana-whitfield')
    expect(matchPerson(db.users.find((u) => u.id === 'u-jordan-pike')!.email.toUpperCase(), ctx)?.id).toBe('u-jordan-pike')
    expect(matchPerson('Carla Mendes', ctx)).toMatchObject({ kind: 'contact', name: 'Carla Mendes' })
    expect(matchPerson('Marcus', ctx)?.id).toBe('u-marcus-bell')
    expect(matchPerson('Rick Alvarez', ctx)).toBeNull()
  })
})

describe('tracker import', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs('u-marcus-bell')
  })

  it('previews the sample: skips blank and example rows and flags problems', async () => {
    const p = await preview()
    expect(p.sheetName).toBe('Tracker')
    expect(p.headerRow).toBe(5)
    expect(p.skipped).toEqual([
      { rowNumber: 6, reason: 'example' },
      { rowNumber: 11, reason: 'blank' },
      { rowNumber: 23, reason: 'blank' },
    ])
    expect(p.rows).toHaveLength(17)
    expect(p.rows.filter(rowHasErrors).map((r) => r.rowNumber)).toEqual([20])
    expect(p.newContacts).toEqual(['Rick Alvarez', 'Jen Ostrowski'])

    const byRow = (n: number) => p.rows.find((r) => r.rowNumber === n)!
    expect(byRow(15).problems.map((x) => x.field)).toEqual(['dueDate'])
    expect(byRow(17)).toMatchObject({ status: 'Not Started', problems: [{ field: 'status', level: 'warning' }] })
    // Duplicate T-111 takes the next free number after the sheet's highest
    expect(byRow(19).seq).toBe(117)
    expect(byRow(19).problems[0].message).toMatch(/Imports as T-0117/)
  })

  it('imports the sample as the right issues', async () => {
    const before = read().issues.filter((i) => i.projectId === PROJECT).length
    const batch = await importTracker(await preview())
    const db = read()
    expect(batch.issueIds).toHaveLength(16)
    expect(db.issues.filter((i) => i.projectId === PROJECT)).toHaveLength(before + 16)

    const issues = batch.issueIds.map((id) => db.issues.find((i) => i.id === id)!)
    expect(issues.map((i) => i.seq)).toEqual([101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 117, 113, 114, 115, 116])

    const t101 = issues.find((i) => i.seq === 101)!
    expect(t101).toMatchObject({
      title: 'Confirm control room furniture vendor and lead time',
      activityArea: 'Client / Owner Coordination',
      system: 'Control System',
      reason: 'Schedule',
      status: 'Complete',
      priority: 'High',
      startDate: '2026-11-18',
      dueDate: '2026-12-04',
      closedDate: '2026-12-03',
      ownerPmId: 'u-leah-novak',
      assigneeId: 'u-olivia-grant',
      tags: ['imported'],
    })
    expect(t101.description).toMatch(/console vendors/)
    // UPDATE-NEXT becomes the first update
    expect(db.comments.filter((c) => c.issueId === t101.id).map((c) => c.body)).toEqual(['Owner picked the Evans console. Cutout drawing sent.'])
    const people = db.issuePeople.filter((p) => p.issueId === t101.id).map((p) => `${p.role}:${p.personId}`)
    expect(people).toEqual(
      expect.arrayContaining(['responsible:u-leah-novak', 'informComplete:u-leah-novak', 'watcher:u-dana-whitfield']),
    )
    expect(people.some((p) => p.startsWith('consulted:c-marco-bianchi'))).toBe(true)

    const t102 = issues.find((i) => i.seq === 102)!
    expect(t102).toMatchObject({ priority: 'Critical', meetingAgenda: true, closedDate: null, nextStep: 'DE pricing the 576 frame as an alternate. Need answer before IFC.' })
    expect(t101.nextStep).toBe('')
    expect(issues.find((i) => i.seq === 103)).toMatchObject({ status: 'Waiting on Info', priority: 'High' })

    // Unmatched assignee becomes a responsible outside contact flagged for review
    const t106 = issues.find((i) => i.seq === 106)!
    expect(t106.assigneeId).toBeNull()
    const rick = db.contacts.find((c) => c.name === 'Rick Alvarez')!
    expect(rick).toMatchObject({ needsReview: true })
    expect(db.issuePeople).toContainEqual({ issueId: t106.id, personId: rick.id, personKind: 'contact', role: 'responsible' })
    expect(batch.contactIds).toHaveLength(2)

    expect(db.activity.filter((a) => batch.issueIds.includes(a.entityId) && a.action === 'imported')).toHaveLength(16)
    expect(batch.skippedRows).toBe(4)
    expect((await listImports(PROJECT))[0]).toMatchObject({ id: batch.id, importedByName: 'Marcus Bell', undoneAt: null })
  })

  it('renumbers clashes when the same tracker is imported twice', async () => {
    await importTracker(await preview())
    const second = await preview()
    expect(second.rows.find((r) => r.rowNumber === 7)!.seq).toBe(118)
    const batch = await importTracker(second)
    const seqs = batch.issueIds.map((id) => read().issues.find((i) => i.id === id)!.seq)
    expect(new Set(seqs).size).toBe(16)
    expect(Math.min(...seqs)).toBe(118)
  })

  it('undo removes exactly that batch', async () => {
    const snapshot = structuredClone(read())
    const first = await importTracker(await preview())
    const second = await importTracker(await preview())
    await undoImport(first.id)

    const db = read()
    expect(db.issues.filter((i) => first.issueIds.includes(i.id))).toEqual([])
    expect(db.comments.some((c) => first.issueIds.includes(c.issueId))).toBe(false)
    expect(db.issuePeople.some((p) => first.issueIds.includes(p.issueId))).toBe(false)
    expect(db.activity.some((a) => first.issueIds.includes(a.entityId))).toBe(false)
    // The second batch and everything that was there before are untouched
    expect(db.issues.filter((i) => second.issueIds.includes(i.id))).toHaveLength(16)
    expect(db.issues.filter((i) => !second.issueIds.includes(i.id))).toEqual(snapshot.issues)
    // The second import reused the first one's new contacts, so they stay while it needs them
    expect(second.contactIds).toEqual([])
    expect(db.contacts.filter((c) => first.contactIds.includes(c.id))).toHaveLength(2)

    await undoImport(second.id)
    const after = read()
    expect(after.issues).toEqual(snapshot.issues)
    expect(after.issuePeople).toEqual(snapshot.issuePeople)
    expect(after.comments).toEqual(snapshot.comments)
    expect(after.contacts).toEqual(snapshot.contacts)
    expect(after.activity).toEqual(snapshot.activity)
    expect(after.imports.every((b) => b.undoneById === 'u-marcus-bell')).toBe(true)
    await expect(undoImport(second.id)).rejects.toThrow(/already undone/)
  })
})
