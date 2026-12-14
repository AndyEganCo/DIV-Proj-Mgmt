import { latency, read, write } from '../store'
import type { Id, Notification, NotificationChannel, NotificationEvent, NotificationFrequency, OutboxMessage } from '../types'
import { now } from '@/lib/dates'
import { cloudConfigured } from '../cloud/sync'
import { fetchCloudNotifications, markCloudNotificationsRead } from '../cloud/notifications'
import { prefFor, queueDailyDigests } from './notify'
import { requireCurrentUser } from './session'

export const NOTIFICATION_CHANNELS: NotificationChannel[] = ['inApp', 'email', 'teams']

/** Newest first. */
export async function listMyNotifications(): Promise<Notification[]> {
  await latency()
  const me = requireCurrentUser()
  if (cloudConfigured()) return fetchCloudNotifications(me.id)
  return read()
    .notifications.filter((n) => n.userId === me.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export async function markNotificationRead(id: Id) {
  await latency()
  if (cloudConfigured()) return markCloudNotificationsRead({ id })
  write((db) => {
    const n = db.notifications.find((x) => x.id === id)
    if (n) n.read = true
  })
}

export async function markAllNotificationsRead() {
  await latency()
  const me = requireCurrentUser()
  if (cloudConfigured()) return markCloudNotificationsRead()
  write((db) => db.notifications.filter((n) => n.userId === me.id).forEach((n) => (n.read = true)))
}

/** Opening an issue reads what it was about: its unread notices go quiet, and stay out of the digest. */
export async function markIssueNotificationsRead(issueId: Id) {
  await latency()
  const me = requireCurrentUser()
  if (cloudConfigured()) return markCloudNotificationsRead({ issueId })
  const suffix = `/issues/${issueId}`
  const unread = read().notifications.some((n) => n.userId === me.id && !n.read && n.link.endsWith(suffix))
  if (!unread) return
  write((db) => db.notifications.filter((n) => n.userId === me.id && !n.read && n.link.endsWith(suffix)).forEach((n) => (n.read = true)))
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
 * channel. Returns how many digests went out. The daily job (runDailyJobs)
 * sends the same digests once a day; this button sends them on demand.
 */
export async function sendDailyDigest(): Promise<number> {
  await latency()
  return write((db) => queueDailyDigests(db, now().toISOString()).length)
}
