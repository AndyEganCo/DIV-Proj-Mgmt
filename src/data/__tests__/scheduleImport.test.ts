import {
  cellDate,
  contentId,
  guessWorkType,
  importSchedule,
  matchSchedulePerson,
  planScheduleImport,
  previewScheduleImport,
  signInAs,
  timeOffType,
} from '@/data/api'
import { read, resetDemo } from '@/data/store'
import { makeXlsx } from '@/test/makeXlsx'

const HEADER = ['% Complete', 'Task Name', 'Duration', 'Start', 'Finish', 'Assigned To', 'Status', 'Project Manager', 'Project ID / Comments', 'Predecessors', 'Allocation %']
const toBuffer = (u8: Uint8Array) => u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer
// Excel serials: 46027 = 2026-01-05
const d = (iso: string) => (Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 86_400_000

/** A small FP Engineering style sheet: an ungrouped sprint, then a sprint with team rows. */
function sheet(existing: string) {
  const rows: (string | number | null)[][] = [
    HEADER,
    [0.5, 'Sprint 1', '12d', d('2026-01-05'), d('2026-01-16')],
    [null, 'Duration Marker', '12d', d('2026-01-05'), d('2026-01-16')],
    [1, 'Harbor Church - CD DI', '5d', d('2026-01-05'), d('2026-01-09'), existing, 'Complete', 'Pat PM', 'HOWATLAN-0099999', null, 1],
    [0.25, 'Harbor Church - On Site', '2d', d('2026-01-12'), d('2026-01-13'), 'Nora Quill', 'In Progress', null, null, null, '0.5'],
    [null, 'Nora PTO', '1d', d('2026-01-14'), d('2026-01-14'), 'Nora Quill'],
    [null, 'Paid Holiday - MLK Jr Day', '1d', d('2026-01-19'), d('2026-01-19')],
    [null, 'Sprint 2', '12d', d('2026-01-19'), d('2026-01-30')],
    [null, 'Harbor Light Team', null, d('2026-01-19'), d('2026-01-30')],
    [null, 'Lakeview - FP IFC', '4d', d('2026-01-20'), d('2026-01-23'), 'Nora Quill, Otto Vance'],
    [null, null, null, null, null, 'Otto Vance'],
    [null, 'Lakeview - FP IFC', '4d', d('2026-01-20'), d('2026-01-23'), 'Nora Quill'],
    [null, 'Shared work', '1d', d('2026-01-21'), d('2026-01-21'), 'West CAD Team'],
    [null, 'No dates', '1d', null, null, 'Otto Vance'],
  ]
  const outline = [0, 0, 1, 1, 1, 1, 1, 0, 1, 2, 2, 2, 2, 2]
  return { rows, outline }
}

describe('schedule import from the Smartsheet export', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs('u-andy-egan')
  })

  it('reads sprints, bookings, time off, teams and people, and leaves out what it cannot use', () => {
    const db = read()
    const known = db.users.find((u) => u.orgId === 'org-div')!
    const plan = planScheduleImport(db, sheet(known.name), 'fp.xlsx')
    expect(plan).toMatchObject({ from: '2026-01-05', to: '2026-01-19', sprints: 2, newTeams: ['Harbor Light Team'], placeholders: 1 })
    // 2 in sprint 1, Lakeview shared by two people, and Nora's second Lakeview row with the same dates
    expect(plan.bookings).toHaveLength(5)
    const onSite = plan.bookings.find((b) => b.title === 'Harbor Church - On Site')!
    expect(onSite).toMatchObject({ start: '2026-01-12', end: '2026-01-13', allocation: 50, percentComplete: 25, status: 'In Progress', workType: 'On Site', onSite: true })
    const done = plan.bookings.find((b) => b.title === 'Harbor Church - CD DI')!
    expect(done).toMatchObject({ status: 'Complete', percentComplete: 100, workType: 'CD DI', notes: 'HOWATLAN-0099999\nPM: Pat PM' })
    expect(plan.timeOff).toEqual([expect.objectContaining({ type: 'PTO', start: '2026-01-14', label: 'Nora PTO' })])
    // Repeated rows get their own ids
    expect(new Set(plan.bookings.map((b) => b.id)).size).toBe(5)
    const people = Object.fromEntries(plan.people.map((p) => [p.name, p]))
    expect(people[known.name].userId).toBe(known.id)
    expect(people['Nora Quill']).toMatchObject({ userId: null, teamName: 'Harbor Light Team' })
    expect(people['Otto Vance']).toMatchObject({ userId: null, teamName: 'Harbor Light Team' })
    expect(plan.skipped.map((s) => s.reason)).toEqual(['Holiday, already on the holiday calendar', 'Assigned to a group, not a person', 'No start or finish date'])
  })

  it('imports with no email for new people, and a second run adds nothing', async () => {
    const before = read()
    const outbox = before.outbox.length
    const notes = before.notifications.length
    const plan = await previewScheduleImport('fp.xlsx', toBuffer(makeXlsx(sheet('Nobody Known').rows, 'F_P', sheet('').outline)))
    const r = await importSchedule(plan, ['nobody known'])
    expect(r).toMatchObject({ bookings: 4, timeOff: 1, people: 2, teams: 1, alreadyThere: 0, failed: [] })
    const db = read()
    const nora = db.users.find((u) => u.name === 'Nora Quill')!
    expect(nora).toMatchObject({ email: '', signInOff: true, holidaySet: 'US' })
    expect(db.teams.find((t) => t.id === nora.teamId)?.name).toBe('Harbor Light Team')
    expect(db.users.some((u) => u.name === 'Nobody Known')).toBe(false)
    expect(db.assignments.filter((a) => a.userId === nora.id)).toHaveLength(3)
    // An import never notifies or emails anyone
    expect(db.outbox.length).toBe(outbox)
    expect(db.notifications.length).toBe(notes)

    // Edit one, then load the same file again: nothing new, nothing overwritten
    const edited = db.assignments.find((a) => a.userId === nora.id)!
    edited.title = 'Changed after import'
    const again = await previewScheduleImport('fp.xlsx', toBuffer(makeXlsx(sheet('Nobody Known').rows, 'F_P', sheet('').outline)))
    expect(again.people.find((p) => p.name === 'Nora Quill')?.userId).toBe(nora.id)
    const r2 = await importSchedule(again, ['nobody known'])
    expect(r2).toMatchObject({ bookings: 0, timeOff: 0, people: 0, teams: 0, alreadyThere: 5 })
    expect(read().assignments.find((a) => a.id === edited.id)?.title).toBe('Changed after import')
  })

  it('a newer export swaps moved rows, drops deleted ones and updates status, but never touches app bookings', async () => {
    const file = (rows: (string | number | null)[][]) => toBuffer(makeXlsx(rows, 'F_P', sheet('').outline.slice(0, rows.length)))
    const first = sheet('Nobody Known')
    await importSchedule(await previewScheduleImport('fp.xlsx', file(first.rows)), ['nobody known'])
    const nora = read().users.find((u) => u.name === 'Nora Quill')!
    // A booking made in the app inside the file's dates
    read().assignments.push({ ...read().assignments.find((a) => a.userId === nora.id)!, id: 'as-made-in-app', title: 'Made in the app' })

    // Newer export: on site row moved a day and now 75%, PTO deleted
    const next = first.rows.map((r) => [...r])
    next[4][0] = 0.75
    next[4][3] = d('2026-01-13')
    next[5] = [null, 'Nora note', '1d', d('2026-01-14'), d('2026-01-14'), null]
    next[9][0] = 0.5
    const plan = await previewScheduleImport('fp.xlsx', file(next))
    expect(plan.removed.map((r) => [r.kind, r.title])).toEqual([
      ['booking', 'Harbor Church - On Site'],
      ['timeOff', 'Nora PTO'],
    ])
    expect(plan.updates).toEqual([
      expect.objectContaining({ title: 'Lakeview - FP IFC', percentComplete: 50, was: expect.objectContaining({ percentComplete: 0 }) }),
      expect.objectContaining({ title: 'Lakeview - FP IFC', percentComplete: 50 }),
    ])
    const r = await importSchedule(plan, ['nobody known'], { remove: true, update: true })
    expect(r).toMatchObject({ bookings: 1, removed: 2, updated: 2 })
    const mine = read().assignments.filter((a) => a.userId === nora.id)
    expect(mine.filter((a) => a.title === 'Harbor Church - On Site')).toEqual([expect.objectContaining({ start: '2026-01-13', percentComplete: 75 })])
    expect(mine.some((a) => a.id === 'as-made-in-app')).toBe(true)
    expect(read().timeOff.some((t) => t.label === 'Nora PTO')).toBe(false)

    // Unticked, nothing is removed or changed
    const again = await previewScheduleImport('fp.xlsx', file(first.rows))
    expect(again.removed.length).toBeGreaterThan(0)
    const r2 = await importSchedule(again, ['nobody known'])
    expect(r2).toMatchObject({ removed: 0, updated: 0 })
  })

  it('works out dates, work types, time off and names', () => {
    expect(cellDate(46027)).toBe('2026-01-05')
    expect(cellDate('1/5/26')).toBe('2026-01-05')
    expect(cellDate('2026-01-05T00:00:00')).toBe('2026-01-05')
    expect(cellDate('soon')).toBeNull()
    expect(guessWorkType('Free Chapel - RF Commissioning')).toBe('Commissioning')
    expect(guessWorkType('WNC Phase 2 - CD IFC & coordination')).toBe('CD IFC')
    expect(guessWorkType('Austin Ridge - FP - DI')).toBe('FP DI')
    expect(guessWorkType('Crossroads - Punch List Trip')).toBe('Punch List')
    expect(timeOffType('Sean PTO')).toBe('PTO')
    expect(timeOffType('WNC/Comp time')).toBe('Comp')
    expect(timeOffType('Compline review')).toBeNull()
    expect(contentId('fp', ['a', 'b'])).toBe(contentId('fp', ['a', 'b']))
    expect(contentId('fp', ['a', 'b'])).not.toBe(contentId('fp', ['a', 'c']))
    const users = [
      { id: '1', name: 'Alex Bentle' },
      { id: '2', name: "Sean O'Neill" },
      { id: '3', name: 'Justin Neill' },
    ]
    expect(matchSchedulePerson('Alexander Bentle', users)?.id).toBe('1')
    expect(matchSchedulePerson("sean o'neill", users)?.id).toBe('2')
    expect(matchSchedulePerson('Justin Fairfax', users)).toBeNull()
  })

  it('refuses a file that is not the schedule', async () => {
    await expect(previewScheduleImport('x.xlsx', toBuffer(makeXlsx([['Name', 'Email']])))).rejects.toThrow('FP Engineering schedule')
  })
})
