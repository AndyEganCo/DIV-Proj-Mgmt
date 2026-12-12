import { latency, read, write } from '../store'
import type { Id, Notification, OutboxMessage } from '../types'
import { requireCurrentUser } from './session'

export async function listMyNotifications(): Promise<Notification[]> {
  await latency()
  const me = requireCurrentUser()
  return read().notifications.filter((n) => n.userId === me.id)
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

/** Mock email and Teams messages, newest first. */
export async function listOutbox(): Promise<OutboxMessage[]> {
  await latency()
  return [...read().outbox]
}
