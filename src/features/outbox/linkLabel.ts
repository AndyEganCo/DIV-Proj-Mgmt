import type { OutboxMessage } from '@/data/types'
import { EVENT_META } from '@/features/notifications/events'

/** The call to action a message carries, based on where its link goes. */
export function actionLabel(link: string, digest = false) {
  if (link.endsWith('/meeting')) return 'Open meeting view'
  if (digest) return 'Open notifications'
  if (/\/issues\/[^/]+$/.test(link)) return 'Open issue'
  if (link.includes('/documents')) return 'Open document'
  if (link.includes('/shipping')) return 'Open shipping'
  if (link.startsWith('/schedule')) return 'Open people board'
  return 'Open in Project Hub'
}

/** Daily digests roll up notices; a meeting digest is its own event. */
export function digestLabel(message: OutboxMessage) {
  return message.digestItems && message.event !== 'meeting.digest' ? 'Daily digest' : EVENT_META[message.event].label
}

/** Mock sender. Becomes the real shared mailbox when email goes live. */
export const EMAIL_FROM = 'Diversified Project Hub <projecthub@onediversified.example>'
