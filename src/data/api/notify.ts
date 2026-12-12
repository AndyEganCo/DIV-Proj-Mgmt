import { newId } from '../store'
import type { DemoDatabase, Id, NotificationChannel, NotificationEvent, NotificationFrequency } from '../types'

export interface NotifyInput {
  event: NotificationEvent
  recipientIds: Id[]
  actorId: Id
  title: string
  body: string
  link: string
  projectId: Id | null
  /** When it happened. Defaults to now. The seed uses this to replay history. */
  at?: string
}

/** A person's setting for one channel. Missing settings mean instant. */
export function prefFor(db: DemoDatabase, userId: Id, channel: NotificationChannel): NotificationFrequency {
  return db.notificationPrefs.find((p) => p.userId === userId && p.channel === channel)?.frequency ?? 'instant'
}

/**
 * The notification engine. Call inside write(). Creates an in app notification
 * for each recipient (never the actor), and queues mock email and Teams
 * messages in the outbox according to each person's preferences.
 * A Supabase Edge Function replaces the outbox step later.
 */
export function notify(db: DemoDatabase, input: NotifyInput) {
  const recipients = [...new Set(input.recipientIds)].filter((id) => id && id !== input.actorId)
  const createdAt = input.at ?? new Date().toISOString()
  const emailTo: string[] = []
  const teamsTo: string[] = []

  for (const userId of recipients) {
    const user = db.users.find((u) => u.id === userId)
    const contact = user ? null : db.contacts.find((c) => c.id === userId)
    if (contact) {
      // Outside contacts get email only
      emailTo.push(contact.email)
      continue
    }
    if (!user) continue
    const pref = (channel: NotificationChannel) => prefFor(db, userId, channel)
    if (pref('inApp') !== 'off') {
      db.notifications.unshift({
        id: newId('n'),
        userId,
        event: input.event,
        title: input.title,
        body: input.body,
        link: input.link,
        projectId: input.projectId,
        read: false,
        createdAt,
      })
    }
    // Daily digest people get one rollup a day instead (sendDailyDigest)
    if (pref('email') === 'instant') emailTo.push(user.email)
    if (pref('teams') === 'instant') teamsTo.push(user.name)
  }

  if (emailTo.length)
    db.outbox.unshift({ id: newId('ob'), channel: 'email', to: emailTo, subject: input.title, body: input.body, link: input.link, event: input.event, createdAt })
  if (teamsTo.length)
    db.outbox.unshift({ id: newId('ob'), channel: 'teams', to: teamsTo, subject: input.title, body: input.body, link: input.link, event: input.event, createdAt })

  return recipients
}

/**
 * Rolls up the 24 hours of notices before `at` into one digest per channel for
 * everyone on daily email or Teams. `skip` lets the daily job leave out digests
 * it already sent today. Returns a key for each digest queued.
 */
export function queueDailyDigests(db: DemoDatabase, at: string, skip: (key: string) => boolean = () => false): string[] {
  const since = new Date(new Date(at).getTime() - 24 * 60 * 60 * 1000).toISOString()
  const keys: string[] = []
  for (const user of db.users) {
    const recent = db.notifications
      .filter((n) => n.userId === user.id && n.createdAt >= since && n.createdAt <= at)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    if (!recent.length) continue
    for (const channel of ['email', 'teams'] as const) {
      if (prefFor(db, user.id, channel) !== 'daily') continue
      const key = `digest:${user.id}:${channel}:${at.slice(0, 10)}`
      if (skip(key)) continue
      db.outbox.unshift({
        id: newId('ob'),
        channel,
        to: [channel === 'email' ? user.email : user.name],
        subject: `Your daily digest: ${recent.length} ${recent.length === 1 ? 'update' : 'updates'}`,
        body: 'Here is what changed on your projects in the last 24 hours.',
        link: '/notifications',
        event: recent[0].event,
        createdAt: at,
        digestItems: recent.map((n) => ({ title: n.title, link: n.link })),
        digestKind: 'daily',
      })
      keys.push(key)
    }
  }
  return keys
}
