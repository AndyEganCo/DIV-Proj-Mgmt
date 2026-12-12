import {
  createIssue,
  getMyNotificationPrefs,
  listMyNotifications,
  listOutbox,
  markAllNotificationsRead,
  sendDailyDigest,
  signInAs,
  updateIssue,
  updateMyNotificationPrefs,
} from '../api'
import { buildSeed } from '../seed'
import { read, receiveExternalChange, resetDemo, subscribe } from '../store'

const asJordan = () => signInAs('u-jordan-pike')
const logIssueForJordan = async (title: string) => {
  await signInAs('u-wes-harlan')
  return createIssue({ projectId: 'p-p-1042', title, assigneeId: 'u-jordan-pike' })
}

describe('notification prefs', () => {
  beforeEach(() => resetDemo())

  it('defaults to instant everywhere', async () => {
    await asJordan()
    expect(await getMyNotificationPrefs()).toEqual({ inApp: 'instant', email: 'instant', teams: 'instant' })
  })

  it('turning email off stops email but keeps in app and Teams', async () => {
    await asJordan()
    await updateMyNotificationPrefs({ email: 'off' })
    const issue = await logIssueForJordan('Email off check')
    const db = read()
    expect(db.notifications.some((n) => n.userId === 'u-jordan-pike' && n.link.endsWith(issue.id))).toBe(true)
    const sent = db.outbox.filter((o) => o.link.endsWith(issue.id))
    expect(sent.find((o) => o.channel === 'email')?.to.some((t) => t.startsWith('jordan'))).toBeFalsy()
    expect(sent.find((o) => o.channel === 'teams')?.to).toContain('Jordan Pike')
  })

  it('turning Teams off stops Teams posts', async () => {
    await asJordan()
    await updateMyNotificationPrefs({ teams: 'off' })
    const issue = await logIssueForJordan('Teams off check')
    const teams = read().outbox.find((o) => o.channel === 'teams' && o.link.endsWith(issue.id))
    expect(teams?.to ?? []).not.toContain('Jordan Pike')
  })

  it('turning in app off stops the bell', async () => {
    await asJordan()
    await updateMyNotificationPrefs({ inApp: 'off' })
    const issue = await logIssueForJordan('In app off check')
    expect(read().notifications.some((n) => n.userId === 'u-jordan-pike' && n.link.endsWith(issue.id))).toBe(false)
  })

  it('daily digest holds email until the digest runs', async () => {
    await asJordan()
    await updateMyNotificationPrefs({ email: 'daily' })
    const issue = await logIssueForJordan('Digest check')
    const email = read().outbox.find((o) => o.channel === 'email' && o.link.endsWith(issue.id))
    expect(email?.to.some((t) => t.startsWith('jordan'))).toBeFalsy()

    const sent = await sendDailyDigest()
    expect(sent).toBeGreaterThan(0)
    const digest = read().outbox.find((o) => o.digestItems && o.channel === 'email' && o.to[0].startsWith('jordan'))
    expect(digest?.digestItems?.some((d) => d.link.endsWith(issue.id))).toBe(true)
  })

  it('treats daily as instant for in app, which has no digest', async () => {
    await asJordan()
    expect((await updateMyNotificationPrefs({ inApp: 'daily' })).inApp).toBe('instant')
  })

  it('only changes the signed in person', async () => {
    await asJordan()
    await updateMyNotificationPrefs({ email: 'off' })
    await signInAs('u-marcus-bell')
    expect((await getMyNotificationPrefs()).email).toBe('instant')
  })
})

describe('notification feed and outbox', () => {
  beforeEach(() => resetDemo())

  it('lists my notifications newest first and marks all read', async () => {
    await signInAs('u-marcus-bell')
    const mine = await listMyNotifications()
    expect(mine.length).toBeGreaterThan(5)
    expect([...mine].sort((a, b) => b.createdAt.localeCompare(a.createdAt))).toEqual(mine)
    expect(mine.some((n) => !n.read)).toBe(true)
    await markAllNotificationsRead()
    expect((await listMyNotifications()).every((n) => n.read)).toBe(true)
  })

  it('notifies the assignee when an issue is reassigned', async () => {
    const issue = await logIssueForJordan('Reassign me')
    await signInAs('u-marcus-bell')
    await updateIssue(issue.id, { assigneeId: 'u-sam-rivera' })
    expect(read().notifications.some((n) => n.userId === 'u-sam-rivera' && n.event === 'issue.assigned')).toBe(true)
  })

  it('filters the outbox by channel and event', async () => {
    const teams = await listOutbox({ channel: 'teams' })
    expect(teams.length).toBeGreaterThan(0)
    expect(teams.every((m) => m.channel === 'teams')).toBe(true)
    const closed = await listOutbox({ event: 'issue.closed' })
    expect(closed.length).toBeGreaterThan(0)
    expect(closed.every((m) => m.event === 'issue.closed')).toBe(true)
  })

  it('seeds a believable inbox for every demo persona', () => {
    const db = buildSeed()
    for (const id of ['u-marcus-bell', 'u-jordan-pike', 'u-wes-harlan', 'u-dana-whitfield', 'u-andy-egan']) {
      const mine = db.notifications.filter((n) => n.userId === id)
      expect(mine.length, id).toBeGreaterThan(1)
      expect(mine.some((n) => !n.read), id).toBe(true)
    }
    expect(JSON.stringify(buildSeed().notifications)).toBe(JSON.stringify(db.notifications))
  })

  it('picks up writes from another tab', () => {
    const other = buildSeed()
    other.notifications.unshift({ ...other.notifications[0], id: 'n-other-tab', title: 'From the other tab' })
    let heard = 0
    const unsub = subscribe(() => (heard += 1))
    receiveExternalChange(JSON.stringify(other))
    unsub()
    expect(heard).toBe(1)
    expect(read().notifications[0].title).toBe('From the other tab')
  })
})
