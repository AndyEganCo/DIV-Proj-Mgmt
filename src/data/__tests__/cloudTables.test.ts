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

  it('sends a new photo row without image data, never a change, and deletes a removed one', () => {
    const db = fresh()
    const photo = { id: 'at-1', issueId: 'i-1', name: 'Rack.jpg', kind: 'photo' as const, url: 'blob:x', path: 'p-1/i-1/at-1.jpg', uploadedById: 'u', uploadedAt: '2026-12-14T10:00:00Z' }
    const empty = snapshotOf(db)
    db.attachments.push(photo)
    const [add] = diff(db, empty)
    expect(add.table.table).toBe('issue_attachments')
    expect(add.upserts[0].data).not.toHaveProperty('url')
    const snap = snapshotOf(db)
    db.attachments[0].name = 'Renamed.jpg'
    expect(diff(db, snap)).toEqual([])
    db.attachments.splice(0, 1)
    expect(diff(db, snap)[0].deletes).toEqual(['at-1'])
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

describe('cloud tables: team schedule and people', () => {
  const user = { id: 'u-1', name: 'Ravi', email: 'ravi@onediversified.com', appRole: 'member', title: 'DE', teamId: null } as never

  it('only updates people, never adds or deletes them, and never sends email or role', () => {
    const db = fresh()
    db.users = [user]
    const snap = snapshotOf(db)
    const added = structuredClone(db)
    added.users.push({ ...(user as object), id: 'u-2' } as never)
    expect(diff(added, snap)).toEqual([])
    db.users[0].teamId = 'team-1'
    db.users[0].appRole = 'admin'
    const [c] = diff(db, snap)
    expect(c.table.table).toBe('profiles')
    expect(c.upserts).toEqual([{ id: 'u-1', data: { name: 'Ravi', title: 'DE', teamId: 'team-1' } }])
    db.users[0].appRole = 'member'
    db.users.splice(db.users.length - 1, 1)
    expect(diff(db, snap).flatMap((x) => x.deletes)).toEqual([])
  })

  it('maps bookings, time off and requests to their tables, after their parents', () => {
    const order = CLOUD_TABLES.map((t) => t.table)
    for (const t of ['teams', 'assignments', 'time_off', 'move_requests', 'assignment_requests', 'view_scopes']) expect(order).toContain(t)
    expect(order.indexOf('profiles')).toBe(0)
    expect(order.indexOf('assignments')).toBeLessThan(order.indexOf('move_requests'))
    const db = fresh()
    const snap = snapshotOf(db)
    db.assignments.push({ id: 'as-1', userId: 'u-1', projectId: null } as never)
    const [c] = diff(db, snap)
    expect(c.table.table).toBe('assignments')
    expect(c.upserts[0]).toEqual({ id: 'as-1', data: { id: 'as-1', userId: 'u-1', projectId: null } })
  })
})
