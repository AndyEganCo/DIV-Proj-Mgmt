import { pinToday } from '@/lib/dates'
import { getIssueColumnPrefs, listIssueRows, pastDueDays, saveIssueColumnPrefs, signInAs, updateIssue } from '../api'
import { read, resetDemo } from '../store'

describe('issue list api', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs('u-marcus-bell')
  })
  afterEach(() => pinToday(null))

  it('follows the tracker sheet past due rule', () => {
    pinToday(new Date(2026, 11, 12))
    expect(pastDueDays({ status: 'In Progress', dueDate: '2026-12-09' })).toBe(3)
    expect(pastDueDays({ status: 'In Progress', dueDate: '2026-12-15' })).toBe(-3)
    expect(pastDueDays({ status: 'Complete', dueDate: '2026-12-09' })).toBeNull()
    expect(pastDueDays({ status: 'Cancelled', dueDate: '2026-12-09' })).toBeNull()
    expect(pastDueDays({ status: 'Not Started', dueDate: null })).toBeNull()
  })

  it('lists one project with names filled in', async () => {
    const rows = await listIssueRows({ projectId: 'p-p-1042' })
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.every((r) => r.projectId === 'p-p-1042' && r.projectCode === 'HOWATLAN-0021142')).toBe(true)
    expect(rows[0].ownerPmName).toBeTruthy()
  })

  it('scopes all issues to projects I am on', async () => {
    const db = read()
    const mine = new Set(db.projectMembers.filter((m) => m.userId === 'u-marcus-bell').map((m) => m.projectId))
    const rows = await listIssueRows()
    expect(rows.length).toBe(db.issues.filter((i) => mine.has(i.projectId)).length)
    expect(rows.every((r) => mine.has(r.projectId))).toBe(true)
  })

  it('shows an admin every issue, even on projects they are not on', async () => {
    const db = read()
    const admin = db.users.find((u) => u.appRole === 'admin')!
    db.projectMembers = db.projectMembers.filter((m) => m.userId !== admin.id)
    await signInAs(admin.id)
    const rows = await listIssueRows()
    expect(rows.length).toBe(read().issues.length)
  })

  it('blanks past due once an issue closes', async () => {
    const late = read().issues.find((i) => i.projectId === 'p-p-1042' && i.status !== 'Complete' && i.status !== 'Cancelled')!
    await updateIssue(late.id, { dueDate: '2020-01-01' })
    let row = (await listIssueRows({ projectId: 'p-p-1042' })).find((r) => r.id === late.id)!
    expect(row.pastDueDays).toBeGreaterThan(0)
    await updateIssue(late.id, { status: 'Complete' })
    row = (await listIssueRows({ projectId: 'p-p-1042' })).find((r) => r.id === late.id)!
    expect(row.pastDueDays).toBeNull()
  })

  it('saves column choices per user', () => {
    saveIssueColumnPrefs('u-marcus-bell', ['number', 'title'])
    expect(getIssueColumnPrefs('u-marcus-bell')).toEqual(['number', 'title'])
    expect(getIssueColumnPrefs('u-wes-harlan')).toBeNull()
  })
})
