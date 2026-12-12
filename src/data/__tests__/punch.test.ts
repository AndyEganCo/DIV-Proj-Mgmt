import { bulkUpdatePunch, createPunchItem, finishPunchWalk, getPunchReport, groupByRoom, listPunchItems, signInAs, type PunchItem } from '../api'
import { read, resetDemo } from '../store'
import type { Location } from '../types'

const P = 'p-p-1057'

describe('punch api', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs('u-wes-harlan')
  })

  it('seeds a punch list on the commissioning project with unassigned items from a walk', async () => {
    const items = await listPunchItems(P)
    expect(items.length).toBeGreaterThanOrEqual(10)
    expect(items.every((i) => i.tags.includes('punch'))).toBe(true)
    expect(items.some((i) => !i.assigneeId)).toBe(true)
  })

  it('logs a punch item tagged punch with the next number and notifies nobody', async () => {
    const db = read()
    const nextSeq = Math.max(...db.issues.filter((i) => i.projectId === P).map((i) => i.seq)) + 1
    const notices = db.notifications.length
    const room = db.locations.find((l) => l.projectId === P)!
    const issue = await createPunchItem({ projectId: P, title: '  Wall plate 4 missing label ', locationId: room.id, priority: 'Low' })
    expect(issue).toMatchObject({ seq: nextSeq, title: 'Wall plate 4 missing label', tags: ['punch'], locationId: room.id, priority: 'Low', assigneeId: null })
    expect(read().notifications.length).toBe(notices)
    expect(read().activity.some((a) => a.entityId === issue.id && a.action === 'created')).toBe(true)
  })

  it('rejects a blank title and a room from another project', async () => {
    await expect(createPunchItem({ projectId: P, title: '  ' })).rejects.toThrow('Add a short title')
    const other = read().locations.find((l) => l.projectId !== P)!
    await expect(createPunchItem({ projectId: P, title: 'X', locationId: other.id })).rejects.toThrow('not on this project')
  })

  it('sends the PM one summary when a walk ends', async () => {
    const a = await createPunchItem({ projectId: P, title: 'One' })
    const b = await createPunchItem({ projectId: P, title: 'Two' })
    const pmId = read().projects.find((p) => p.id === P)!.pmId
    const result = await finishPunchWalk(P, [a.id, b.id])
    expect(result.count).toBe(2)
    const toPm = read().notifications.filter((n) => n.userId === pmId && n.link === `/projects/${P}/punch`)
    expect(toPm).toHaveLength(1)
    expect(toPm[0].title).toBe('Wes Harlan logged 2 punch items on HOWATLAN-0021157')
  })

  it('bulk assign notifies each assignee once and audits every item', async () => {
    const ids = await Promise.all(['A', 'B', 'C'].map((t) => createPunchItem({ projectId: P, title: t }).then((i) => i.id)))
    const before = read().notifications.length
    const result = await bulkUpdatePunch(ids, { assigneeId: 'u-jordan-pike', priority: 'High', dueDate: '2027-01-08', clientVisible: true })
    expect(result).toEqual({ updated: 3, notified: ['u-jordan-pike'] })

    const db = read()
    const added = db.notifications.slice(0, db.notifications.length - before)
    expect(added.filter((n) => n.userId === 'u-jordan-pike')).toHaveLength(1)
    expect(added[0]).toMatchObject({ event: 'issue.assigned', title: '3 punch items on HOWATLAN-0021157 assigned to you' })
    const sent = db.outbox.filter((o) => o.subject === '3 punch items on HOWATLAN-0021157 assigned to you')
    expect(sent.length).toBeGreaterThan(0)
    expect(new Set(sent.map((o) => o.channel)).size).toBe(sent.length)

    for (const id of ids) {
      const issue = db.issues.find((i) => i.id === id)!
      expect(issue).toMatchObject({ assigneeId: 'u-jordan-pike', priority: 'High', dueDate: '2027-01-08', clientVisible: true })
      const fields = db.activity.filter((a) => a.entityId === id && a.action === 'updated').map((a) => a.field)
      expect(fields).toEqual(expect.arrayContaining(['assigneeId', 'priority', 'dueDate', 'clientVisible']))
    }
  })

  it('splits notices by assignee and skips the actor and unchanged items', async () => {
    const [a, b] = await Promise.all(['A', 'B'].map((t) => createPunchItem({ projectId: P, title: t })))
    await bulkUpdatePunch([a.id], { assigneeId: 'u-wes-harlan' })
    await bulkUpdatePunch([b.id], { assigneeId: 'u-jordan-pike' })
    // Same values again: nothing changes, nobody is told twice
    const again = await bulkUpdatePunch([a.id, b.id], { assigneeId: 'u-jordan-pike' })
    expect(again).toEqual({ updated: 1, notified: ['u-jordan-pike'] })
    expect(read().notifications.filter((n) => n.userId === 'u-wes-harlan' && n.event === 'issue.assigned' && n.createdAt > a.createdAt)).toHaveLength(0)
  })

  it('groups items by room in walking order with no room last', () => {
    const locs = [
      { id: 'l1', building: 'Main', floor: '1', room: 'Lobby' },
      { id: 'l2', building: 'Main', floor: '1', room: 'Booth' },
    ] as Location[]
    const item = (id: string, locationId: string | null, status: PunchItem['status'] = 'Not Started') =>
      ({ id, locationId, status, location: locs.find((l) => l.id === locationId) ?? null }) as PunchItem
    const groups = groupByRoom([item('a', null), item('b', 'l2'), item('c', 'l1', 'Complete'), item('d', 'l1')], locs)
    expect(groups.map((g) => g.label)).toEqual(['Main · Lobby', 'Main · Booth', 'No room'])
    expect(groups[0]).toMatchObject({ open: 1 })
    expect(groups[0].items).toHaveLength(2)
  })

  it('builds a report of open items by room, and a client copy', async () => {
    const report = (await getPunchReport(P))!
    const listed = report.groups.flatMap((g) => g.items)
    expect(listed.every((i) => i.status !== 'Complete' && i.status !== 'Cancelled')).toBe(true)
    expect(listed.length).toBe(report.totals.open)
    const client = (await getPunchReport(P, { clientCopy: true, includeClosed: true }))!
    expect(client.groups.flatMap((g) => g.items).every((i) => i.clientVisible)).toBe(true)
    expect(client.project.code).toBe('HOWATLAN-0021157')
  })
})
