import { latency, newId, read, write } from '../store'
import type { Id, Notification, NotificationChannel, NotificationEvent, NotificationFrequency, OutboxMessage } from '../types'
import { prefFor } from './notify'
import { requireCurrentUser } from './session'

export const NOTIFICATION_CHANNELS: NotificationChannel[] = ['inApp', 'email', 'teams']

/** Newest first. */
export async function listMyNotifications(): Promise<Notification[]> {
  await latency()
  const me = requireCurrentUser()
  return read()
    .notifications.filter((n) => n.userId === me.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export async function markNotificationRead(id: Id) {
  await latency()
  write((db) => {
    const n = db.notifications.find((x) => x.id === id)
    if (n) n.read = true
  })
}

export async function markAllNotificationsRead() {
  await latency()
  const me = requireCurrentUser()
  write((db) => db.notifications.filter((n) => n.userId === me.id).forEach((n) => (n.read = true)))
}

export interface OutboxFilter {
  channel?: OutboxMessage['channel']
  event?: NotificationEvent
}

/** Mock email and Teams messages, newest first. */
export async function listOutbox(filter: OutboxFilter = {}): Promise<OutboxMessage[]> {
  await latency()
  return read()
    .outbox.filter((m) => !filter.channel || m.channel === filter.channel)
    .filter((m) => !filter.event || m.event === filter.event)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export type NotificationPrefs = Record<NotificationChannel, NotificationFrequency>

export async function getMyNotificationPrefs(): Promise<NotificationPrefs> {
  await latency()
  const me = requireCurrentUser()
  const db = read()
  return { inApp: prefFor(db, me.id, 'inApp'), email: prefFor(db, me.id, 'email'), teams: prefFor(db, me.id, 'teams') }
}

/** Change how the signed in person hears about things, per channel. In app has no digest, so daily means instant there. */
export async function updateMyNotificationPrefs(patch: Partial<NotificationPrefs>): Promise<NotificationPrefs> {
  await latency()
  const me = requireCurrentUser()
  write((db) => {
    for (const channel of NOTIFICATION_CHANNELS) {
      let frequency = patch[channel]
      if (!frequency) continue
      if (channel === 'inApp' && frequency === 'daily') frequency = 'instant'
      const existing = db.notificationPrefs.find((p) => p.userId === me.id && p.channel === channel)
      if (existing) existing.frequency = frequency
      else db.notificationPrefs.push({ userId: me.id, channel, frequency })
    }
  })
  return getMyNotificationPrefs()
}

/**
 * Mock of the 7 AM digest job (a Supabase cron later). For everyone on daily
 * email or Teams, rolls up the last 24 hours of notices into one message per
 * channel. Returns how many digests went out.
 */
export async function sendDailyDigest(): Promise<number> {
  await latency()
  return write((db) => {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    const createdAt = new Date().toISOString()
    let sent = 0
    for (const user of db.users) {
      const recent = db.notifications.filter((n) => n.userId === user.id && n.createdAt >= since)
      if (!recent.length) continue
      for (const channel of ['email', 'teams'] as const) {
        if (prefFor(db, user.id, channel) !== 'daily') continue
        db.outbox.unshift({
          id: newId('ob'),
          channel,
          to: [channel === 'email' ? user.email : user.name],
          subject: `Your daily digest: ${recent.length} ${recent.length === 1 ? 'update' : 'updates'}`,
          body: `Here is what changed on your projects in the last 24 hours.`,
          link: '/notifications',
          event: recent[0].event,
          createdAt,
          digestItems: recent.map((n) => ({ title: n.title, link: n.link })),
        })
        sent += 1
      }
    }
    return sent
  })
}
