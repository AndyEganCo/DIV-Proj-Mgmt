import { getPeopleTemplate, importPeople, planPeopleImport, previewPeopleImport, readPeopleSheet, signInAs } from '@/data/api'
import { read, resetDemo } from '@/data/store'
import { templateRows } from '@/features/schedule/setup/peopleTemplate'
import { makeXlsx } from '@/test/makeXlsx'

const HEADER = ['Name', 'Email', 'Title', 'Team', 'Holidays', 'Region', 'Phone']
const toBuffer = (u8: Uint8Array) => u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer

describe('add people from Excel', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs('u-andy-egan')
  })

  it('checks every row: adds good ones, skips known people and repeats, flags mistakes', () => {
    const db = read()
    const team = db.teams[0]
    const known = db.users.find((u) => u.teamId)!
    const rows = readPeopleSheet([
      ['People on the schedule'],
      HEADER,
      ['Ravi Kumar', 'Ravi.Kumar@onediversified.com', 'Design Engineer', team.name.toUpperCase(), 'India', '', '+91 80 5555 0101'],
      ['Ravi Again', 'ravi.kumar@onediversified.com', '', '', '', '', ''],
      ['Known', known.email, '', '', '', '', ''],
      ['', 'nobody@onediversified.com', '', '', '', '', ''],
      ['Gmail', 'someone@gmail.com', '', '', '', '', ''],
      ['No team', 'x@onediversified.com', '', 'Team Nowhere', '', '', ''],
      ['Bad cal', 'y@onediversified.com', '', '', 'Mars', '', ''],
      [null, null, null],
    ])
    const lines = planPeopleImport(db, rows)
    expect(lines.map((l) => [l.row, l.action])).toEqual([
      [3, 'add'],
      [4, 'skip'],
      [5, 'skip'],
      [6, 'error'],
      [7, 'error'],
      [8, 'error'],
      [9, 'error'],
    ])
    expect(lines[0].person).toMatchObject({ email: 'ravi.kumar@onediversified.com', teamId: team.id, holidaySet: 'IN', region: 'GCC India', phone: '+91 80 5555 0101' })
    expect(lines[1].reason).toBe('Listed twice in this file')
    expect(lines[2].reason).toBe('Already on the schedule')
    expect(lines[4].reason).toBe('Email must end in @onediversified.com')
    expect(lines[5].reason).toBe('No team called Team Nowhere')
  })

  it('reads an uploaded file and adds only the good rows, with sign in off', async () => {
    const file = makeXlsx([HEADER, ['Ana Ortiz', 'ana.ortiz@onediversified.com', 'Programmer', '', '', '', ''], ['Bad', 'bad@example.com', '', '', '', '', '']])
    const preview = await previewPeopleImport('people.xlsx', toBuffer(file))
    expect(preview.lines.map((l) => l.action)).toEqual(['add', 'error'])
    const before = read().users.length
    const r = await importPeople(preview)
    expect(r).toEqual({ added: 1, failed: [] })
    expect(read().users).toHaveLength(before + 1)
    expect(read().users.find((u) => u.email === 'ana.ortiz@onediversified.com')).toMatchObject({ signInOff: true, holidaySet: 'US', region: 'Faith & Performance' })
    // Running the same preview again adds nobody twice
    expect((await importPeople(preview)).added).toBe(0)
  })

  it('says plainly when the file is not the template', async () => {
    await expect(previewPeopleImport('x.xlsx', toBuffer(makeXlsx([['Project ID', 'Project name']])))).rejects.toThrow('people template')
  })

  it('builds a template whose headers read back, and is admin only', async () => {
    const t = await getPeopleTemplate()
    const rows = templateRows(t).map((r) => r.map((c) => (c && typeof c === 'object' && 'value' in c ? (c.value as string) : null)))
    const [line] = planPeopleImport(read(), readPeopleSheet(rows))
    expect(line).toMatchObject({ action: 'add', person: { email: 'jane.example@onediversified.com' } })
    expect(t.notes.join(' ')).toContain(read().teams[0].name)
    await signInAs('u-dana-whitfield')
    await expect(getPeopleTemplate()).rejects.toThrow('Only admins')
  })
})
