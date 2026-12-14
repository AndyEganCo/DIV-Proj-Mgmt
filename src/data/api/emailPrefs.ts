import { cloudConfigured, readCloudEmailPrefs, saveCloudEmailPrefs } from '../cloud/sync'
import { latency, read, write } from '../store'
import { getCurrentUserId } from './session'

/**
 * Which issue emails a person gets. Everything is on until they turn it off. On the beta this
 * is their own row in Supabase (notification_prefs), which the server checks before it queues
 * or sends an email. The demo keeps it on the user record.
 */
export const EMAIL_EVENTS = [
  { key: 'created', label: 'New issue on a project I own', hint: 'Someone logs an issue that names you as owner PM.' },
  { key: 'assigned', label: 'Assigned to me', hint: 'Someone assigns an issue to you.' },
  { key: 'mentioned', label: 'Mentioned in a comment', hint: 'Someone @mentions you on an issue.' },
  { key: 'status', label: 'Status changes', hint: 'An issue you own, are assigned to or watch changes status.' },
  { key: 'closed', label: 'Issue closed', hint: 'An issue you own, are assigned to or asked to hear about is closed.' },
] as const

export type EmailEvent = (typeof EMAIL_EVENTS)[number]['key']
export type EmailPrefs = { enabled: boolean } & Record<EmailEvent, boolean>

export const DEFAULT_EMAIL_PREFS: EmailPrefs = { enabled: true, created: true, assigned: true, mentioned: true, status: true, closed: true }

/** Reads stored settings. Only an explicit false turns something off, like the server. */
export function normalizeEmailPrefs(stored: unknown): EmailPrefs {
  const email = (stored && typeof stored === 'object' ? (stored as Record<string, unknown>).email : null) as Record<string, unknown> | null
  const out = { ...DEFAULT_EMAIL_PREFS }
  if (email && typeof email === 'object') {
    for (const k of Object.keys(out) as (keyof EmailPrefs)[]) out[k] = email[k] !== false
  }
  return out
}

export async function getMyEmailPrefs(): Promise<EmailPrefs> {
  await latency()
  if (cloudConfigured()) return normalizeEmailPrefs(await readCloudEmailPrefs())
  const me = read().users.find((u) => u.id === getCurrentUserId())
  return normalizeEmailPrefs(me?.emailPrefs ?? null)
}

export async function saveMyEmailPrefs(prefs: EmailPrefs): Promise<EmailPrefs> {
  await latency()
  const clean = normalizeEmailPrefs({ email: prefs })
  if (cloudConfigured()) {
    await saveCloudEmailPrefs({ email: clean })
    return clean
  }
  const id = getCurrentUserId()
  write((db) => {
    const me = db.users.find((u) => u.id === id)
    if (!me) throw new Error('Sign in first')
    me.emailPrefs = { email: clean }
  })
  return clean
}
