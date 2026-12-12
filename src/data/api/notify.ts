import { newId } from '../store'
import type { DemoDatabase, Id, NotificationEvent } from '../types'

export interface NotifyInput {
  event: NotificationEvent
  recipientIds: Id[]
  actorId: Id
  title: string
  body: string
  link: string
  projectId: Id | null
}

/**
 * The notification engine. Call inside write(). Creates an in app notification
 * for each recipient (never the actor), and queues mock email and Teams
 * messages in the outbox according to each person's preferences.
 * A Supabase Edge Function replaces the outbox step later.
 */
export function notify(db: DemoDatabase, input: NotifyInput) {
  const recipients = [...new Set(input.recipientIds)].filter((id) => id && id !== input.actorId)
  const createdAt = new Date().toISOString()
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
    const pref = (channel: 'inApp' | 'email' | 'teams') =>
      db.notificationPrefs.find((p) => p.userId === userId && p.channel === channel)?.frequency ?? 'instant'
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
    if (pref('email') === 'instant') emailTo.push(user.email)
    if (pref('teams') === 'instant') teamsTo.push(user.name)
  }

  if (emailTo.length)
    db.outbox.unshift({ id: newId('ob'), channel: 'email', to: emailTo, subject: input.title, body: input.body, link: input.link, event: input.event, createdAt })
  if (teamsTo.length)
    db.outbox.unshift({ id: newId('ob'), channel: 'teams', to: teamsTo, subject: input.title, body: input.body, link: input.link, event: input.event, createdAt })

  return recipients
}
