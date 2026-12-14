import { cloudConfigured, refreshFromCloud } from '../cloud/sync'
import type { DemoDatabase, Id, ProjectRole, User } from '../types'

/** Role for someone who joins a team through an issue, from their title. Never PM: that is set by an admin. */
export function roleFromTitle(title: string): ProjectRole {
  const t = title.toLowerCase()
  if (t.includes('programmer')) return 'programmer'
  if (t.includes('install')) return 'installer'
  if (t.includes('engineer') || t.includes('designer') || /(^|\s)de(\s|$)/.test(t)) return 'de'
  return 'viewer'
}

/**
 * Someone assigned to an issue, or added to its people, joins the project team so they can open
 * it. Only staff on the project bring people in, and only active Diversified staff join; nobody
 * is ever taken off a team. On the beta the server does this (trigger issue_person_member), so
 * here we only pull the new team in once the save lands. The demo store does it in place.
 * Call inside write().
 */
export function bringOntoTeam(db: DemoDatabase, projectId: Id, userId: Id | null | undefined, me: User) {
  if (!userId || userId === me.id) return
  if (db.projectMembers.some((m) => m.projectId === projectId && m.userId === userId)) return
  const person = db.users.find((u) => u.id === userId)
  if (!person || person.deactivated || person.orgId !== 'org-div' || person.appRole === 'admin') return
  const meOnProject = me.appRole === 'admin' || db.projectMembers.some((m) => m.projectId === projectId && m.userId === me.id)
  if (me.orgId !== 'org-div' || !meOnProject) return
  if (cloudConfigured()) {
    // The save goes out right after this write; the refresh waits until nothing is left to save
    setTimeout(() => void refreshFromCloud(), 3000)
    return
  }
  db.projectMembers.push({ projectId, userId, role: roleFromTitle(person.title) })
}
