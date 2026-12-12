import { latency, read } from '../store'
import type { DemoDatabase, Id, ProjectRole, User } from '../types'
import { getCurrentUser } from './session'

/**
 * Field mode helpers for the installable app. Install leads and installers
 * work in dim rooms and racks, so the app suggests dark mode to them once.
 * The suggestion is a per device preference, kept in localStorage like the session.
 */

/** Project roles that spend their day on site. */
export const FIELD_PROJECT_ROLES: ProjectRole[] = ['lead', 'installer']

const HINT_KEY = 'dph.darkModeHint'

/** True when the person holds a field role on any project, or has an install title and no project yet. */
export function isFieldUser(user: Pick<User, 'id' | 'title'>, db: Pick<DemoDatabase, 'projectMembers'> = read()): boolean {
  const roles = db.projectMembers.filter((m) => m.userId === user.id).map((m) => m.role)
  if (roles.length > 0) return roles.some((r) => FIELD_PROJECT_ROLES.includes(r))
  return /install/i.test(user.title)
}

function hintKey(userId: Id) {
  return `${HINT_KEY}.${userId}`
}

export interface DarkModeSuggestion {
  show: boolean
}

/** Whether to suggest dark mode to the signed in person. The UI also hides it when dark mode is already on. */
export async function getDarkModeSuggestion(): Promise<DarkModeSuggestion> {
  await latency()
  const user = getCurrentUser()
  if (!user) return { show: false }
  if (localStorage.getItem(hintKey(user.id))) return { show: false }
  return { show: isFieldUser(user) }
}

/** Remember the answer so the suggestion does not come back on this device. */
export async function dismissDarkModeSuggestion(answer: 'accepted' | 'dismissed'): Promise<void> {
  await latency()
  const user = getCurrentUser()
  if (user) localStorage.setItem(hintKey(user.id), answer)
}
