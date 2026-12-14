import { CLOUD_TABLES, diff, snapshotOf, toRow } from '@/data/cloud/tables'
import { profileToUser } from '@/data/cloud/sync'
import { buildBetaSeed } from '@/data/seed'
import type { DemoDatabase, Issue } from '@/data/types'

const issue = (id: string, extra: Partial<Issue> = {}) => ({ id, projectId: 'p-1', seq: 1, title: 'Rack door', ...extra }) as unknown as Issue
const fresh = (): DemoDatabase => structuredClone(buildBetaSeed())

describe('cloud tables', () => {
  it('sends nothing when nothing changed', () => {
    const db = fresh()
    expect(diff(db, snapshotOf(db))).toEqual([])
  })

  it('sends new and changed rows, with the project column, and deletes removed ones', () => {
    const db = fresh()
    db.issues.push(issue('i-1'), issue('i-2', { seq: 2 }))
    const snap = snapshotOf(db)
    db.issues[0].title = 'Rack door will not latch'
    db.issues.splice(1, 1)
    db.issues.push(issue('i-3', { seq: 3 }))
    const [c] = diff(db, snap)
    expect(c.table.table).toBe('issues')
    expect(c.upserts.map((r) => [r.id, r.project_id])).toEqual([
      ['i-1', 'p-1'],
      ['i-3', 'p-1'],
    ])
    expect(c.deletes).toEqual(['i-2'])
  })

  it('never sends a change or delete of history', () => {
    const db = fresh()
    db.activity.push({ id: 'a-1', entity: 'issue', entityId: 'i-1', projectId: 'p-1', actorId: 'u', action: 'created', at: '2026-12-14T10:00:00Z' })
    const snap = snapshotOf(db)
    db.activity[0].action = 'tampered'
    expect(diff(db, snap)).toEqual([])
    db.activity.splice(0, 1)
    expect(diff(db, snap)).toEqual([])
  })

  it('leaves the project of rows under an issue to the server', () => {
    const t = CLOUD_TABLES.find((x) => x.key === 'comments')!
    expect(toRow(t, { id: 'c-1', issueId: 'i-1', body: 'hi' })).toEqual({ id: 'c-1', data: { id: 'c-1', issueId: 'i-1', body: 'hi' } })
  })

  it('gives records without an id a stable one', () => {
    const people = CLOUD_TABLES.find((x) => x.key === 'issuePeople')!
    expect(people.id({ issueId: 'i-1', personKind: 'user', personId: 'u-1', role: 'watcher' })).toBe('i-1|user|u-1|watcher')
    const members = CLOUD_TABLES.find((x) => x.key === 'projectMembers')!
    expect(members.id({ projectId: 'p-1', userId: 'u-1', role: 'pm' })).toBe('p-1|u-1')
  })

  it('pushes parents before children', () => {
    const order = CLOUD_TABLES.map((t) => t.key)
    expect(order.indexOf('projects')).toBeLessThan(order.indexOf('issues'))
    expect(order.indexOf('issues')).toBeLessThan(order.indexOf('comments'))
    expect(order.indexOf('issues')).toBeLessThan(order.indexOf('issuePeople'))
  })

  it('takes role and identity from the profile columns, not its data', () => {
    const u = profileToUser({ id: 'uid-1', email: 'a@onediversified.com', app_role: 'member', data: { name: 'Pat Lee', appRole: 'admin', id: 'someone-else' } })
    expect(u).toMatchObject({ id: 'uid-1', email: 'a@onediversified.com', appRole: 'member', name: 'Pat Lee' })
  })
})
