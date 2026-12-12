import type { OutboxMessage } from '@/data/types'
import { EVENT_META } from '@/features/notifications/events'

/** The call to action a message carries, based on where its link goes. */
export function actionLabel(link: string, digest = false) {
  if (link.endsWith('/meeting')) return 'Open meeting view'
  if (digest) return 'Open notifications'
  if (link.startsWith('/portal')) return 'Review in your portal'
  if (/\/issues\/[^/]+$/.test(link)) return 'Open issue'
  if (link.includes('/documents')) return 'Open document'
  if (link.includes('/shipping')) return 'Open shipping'
  if (link.startsWith('/schedule')) return 'Open engineering schedule'
  if (/\/status\/[^/]+$/.test(link)) return 'Open status report'
  return 'Open in Project Hub'
}

/** Digests with their own event (meeting, sprint summary) keep its label. Other rollups are the daily digest. */
const OWN_DIGESTS: OutboxMessage['event'][] = ['meeting.digest', 'schedule.summary']
export function digestLabel(message: OutboxMessage) {
  return message.digestItems && !OWN_DIGESTS.includes(message.event) ? 'Daily digest' : EVENT_META[message.event].label
}

/** Mock sender. Becomes the real shared mailbox when email goes live. */
export const EMAIL_FROM = 'Diversified Project Hub <projecthub@onediversified.example>'

