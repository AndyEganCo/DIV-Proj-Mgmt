import { latency, read } from '../store'
import type { DemoDatabase, Id, Location, Organization, Project, User } from '../types'
import { getCurrentUser, getCurrentUserId } from './session'

export interface ProjectSummary extends Project {
  client: Organization
  openIssues: number
  pastDueIssues: number
}

function summarize(p: Project): ProjectSummary {
  const db = read()
  const today = new Date().toISOString().slice(0, 10)
  const issues = db.issues.filter((i) => i.projectId === p.id && i.status !== 'Complete' && i.status !== 'Cancelled')
  return {
    ...p,
    client: db.organizations.find((o) => o.id === p.clientOrgId)!,
    openIssues: issues.length,
    pastDueIssues: issues.filter((i) => i.dueDate && i.dueDate < today).length,
  }
}

export async function listProjects(opts: { mine?: boolean } = {}): Promise<ProjectSummary[]> {
  await latency()
  const db = read()
  const me = getCurrentUserId()
  const projects = opts.mine && me ? db.projects.filter((p) => db.projectMembers.some((m) => m.projectId === p.id && m.userId === me)) : db.projects
  return projects.map(summarize)
}

export async function getProject(id: Id): Promise<ProjectSummary | null> {
  await latency()
  const p = read().projects.find((x) => x.id === id)
  return p ? summarize(p) : null
}

export async function listLocations(projectId: Id): Promise<Location[]> {
  await latency()
  return read().locations.filter((l) => l.projectId === projectId)
}

/**
 * What the signed in person mostly does on a project. The project tab strip uses it to put
 * that person's tabs first and tuck the rest under More, so not everyone sees every tab.
 */
export type ProjectFocus = 'pm' | 'engineering' | 'field' | 'leadership' | 'general'

export function projectFocusFor(
  user: Pick<User, 'id' | 'title' | 'appRole'>,
  projectId: Id,
  db: Pick<DemoDatabase, 'projectMembers'> = read(),
): ProjectFocus {
  const role = db.projectMembers.find((m) => m.projectId === projectId && m.userId === user.id)?.role
  if (role === 'pm') return 'pm'
  if (role === 'de' || role === 'programmer') return 'engineering'
  if (role === 'lead' || role === 'installer') return 'field'
  if (user.appRole === 'admin' || /director|vp|vice president/i.test(user.title)) return 'leadership'
  if (/project manager|coordinator/i.test(user.title)) return 'pm'
  if (/install|field|technician/i.test(user.title)) return 'field'
  if (/engineer|design|programm/i.test(user.title)) return 'engineering'
  return 'general'
}

export async function getMyProjectFocus(projectId: Id): Promise<ProjectFocus> {
  await latency()
  const me = getCurrentUser()
  return me ? projectFocusFor(me, projectId) : 'general'
}
