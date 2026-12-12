import { latency, read } from '../store'
import type { Id, Location, Organization, Project } from '../types'
import { getCurrentUserId } from './session'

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
