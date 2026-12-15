import { latency, newId, read, write } from '../store'
import type { DemoDatabase, Id, Issue, Location, Organization, Project, User } from '../types'
import { getCurrentUser, getCurrentUserId, isAdmin, requireAdmin } from './session'
import { bookingRightsFor, isScheduleManager } from './bookingRights'
import { todayISO } from '@/lib/dates'
import { isInternalProject, withInternalProjects } from '../internalProjects'
import { projectRef, rememberProjectRefs, type ProjectRefEntry } from '@/lib/projectRef'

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

/**
 * Who can change a project's issues, updates, people, photos and lists. Every Diversified staff
 * member sees every project, but only the project team, admins and leads (directors and schedule
 * team leads) change it. Mirrors private.can_edit in supabase/migrations/*_staff_see_all_projects.sql.
 */
export function canEditProjectIn(db: Pick<DemoDatabase, 'projectMembers' | 'teams' | 'projects' | 'users'>, user: User | null, projectId: Id): boolean {
  if (!user || !projectId) return false
  if (isAdmin(user)) return true
  if (db.projectMembers.some((m) => m.projectId === projectId && m.userId === user.id)) return true
  // Leads: directors, VPs and schedule team leads at Diversified (never a client with a big title)
  return user.orgId === 'org-div' && isScheduleManager(bookingRightsFor(db, user))
}

/**
 * Someone working an issue without being on the team (Andy, Dec 15): its assignee, or a person
 * responsible on it, may change that issue and post updates on it, nothing else on the project.
 * Diversified staff only. Mirrors private.works_on_issue in *_project_team_rules.sql.
 */
export function worksOnIssueIn(db: Pick<DemoDatabase, 'issuePeople'>, user: User | null, issue: Pick<Issue, 'id' | 'assigneeId'>): boolean {
  if (!user || user.orgId !== 'org-div' || user.deactivated) return false
  if (issue.assigneeId === user.id) return true
  return db.issuePeople.some((p) => p.issueId === issue.id && p.personKind === 'user' && p.personId === user.id && p.role === 'responsible')
}

/** What the signed in person may change on one issue: everything (project) or the issue itself only */
export async function issueRights(issueId: Id): Promise<{ project: boolean; issue: boolean }> {
  await latency()
  const db = read()
  const user = getCurrentUser()
  const issue = db.issues.find((i) => i.id === issueId)
  if (!issue) return { project: false, issue: false }
  const project = canEditProjectIn(db, user, issue.projectId)
  return { project, issue: project || worksOnIssueIn(db, user, issue) }
}

/** True when the signed in person can change this project's issues */
export async function canEditProject(projectId: Id): Promise<boolean> {
  await latency()
  return canEditProjectIn(read(), getCurrentUser(), projectId)
}

/** The note shown where someone can see a project but not change it */
export const VIEW_ONLY_NOTE = 'View only. The project team and leads make changes here.'

/**
 * Projects for lists. The Presales, Internal, Training and Other placeholders only come with
 * internal: true, first. mine: projects whose team you are on. editable: projects you can change.
 */
export async function listProjects(opts: { mine?: boolean; internal?: boolean; editable?: boolean } = {}): Promise<ProjectSummary[]> {
  await latency()
  const db = read()
  const me = getCurrentUserId()
  const user = getCurrentUser()
  const real = db.projects.filter((p) => !isInternalProject(p.id))
  const onTeam = opts.mine && me ? real.filter((p) => db.projectMembers.some((m) => m.projectId === p.id && m.userId === me)) : real
  const projects = opts.editable ? onTeam.filter((p) => canEditProjectIn(db, user, p.id)) : onTeam
  const internal = opts.internal ? withInternalProjects(db.projects.filter((p) => isInternalProject(p.id)), (p) => p, todayISO()) : []
  rememberProjectRefs(db.projects)
  return [...internal, ...projects].map(summarize)
}

/** Every project's id and the address segment it goes by (its D365 number, or its id). */
export type { ProjectRefEntry } from '@/lib/projectRef'

/** Id to address lookup for project links. Fills the link lookup in lib/projectRef too. */
export async function listProjectRefs(): Promise<ProjectRefEntry[]> {
  await latency()
  const projects = read().projects
  rememberProjectRefs(projects)
  return projects.map((p) => ({ id: p.id, ref: projectRef(p) }))
}


export async function getProject(id: Id): Promise<ProjectSummary | null> {
  await latency()
  const db = read()
  rememberProjectRefs(db.projects)
  const p = db.projects.find((x) => x.id === id)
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

/** A D365 Project ID: team and office prefix, a dash, then 7 digits (HOWATLAN-0020648). */
export const PROJECT_ID_PATTERN = /^[A-Z][A-Z0-9]{1,11}-\d{7}$/

export interface NewProjectInput {
  /** D365 Project ID */
  number: string
  name: string
  clientName: string
}

/** Checks a new project before it is saved. Returns the problem, or null when it is fine. */
export function validateNewProject(db: DemoDatabase, input: NewProjectInput): string | null {
  const number = input.number.trim().toUpperCase()
  if (!PROJECT_ID_PATTERN.test(number)) return 'Use the D365 Project ID, for example HOWATLAN-0020648.'
  if (db.projects.some((p) => p.number.toUpperCase() === number)) return `${number} is already in the hub.`
  if (!input.name.trim()) return 'Add the project name.'
  if (input.name.trim().length > 120) return 'Keep the project name under 120 characters.'
  if (!input.clientName.trim()) return 'Add the client.'
  if (input.clientName.trim().length > 120) return 'Keep the client name under 120 characters.'
  return null
}

/**
 * Adds a project by its D365 Project ID, so issues can be logged on it. Admins only.
 * The person who adds it becomes its PM and a member. The rest of the project record
 * (stage, dates, people) comes from D365 once that sync is approved.
 */
export async function createProject(input: NewProjectInput): Promise<Project> {
  await latency()
  const me = requireAdmin()
  return write((db) => {
    const problem = validateNewProject(db, input)
    if (problem) throw new Error(problem)
    const number = input.number.trim().toUpperCase()
    const clientName = input.clientName.trim()
    let client = db.organizations.find((o) => o.kind === 'client' && o.name.toLowerCase() === clientName.toLowerCase())
    if (!client) {
      client = { id: newId('org'), name: clientName, kind: 'client' }
      db.organizations.push(client)
    }
    const today = new Date().toISOString().slice(0, 10)
    const project: Project = {
      id: newId('p'),
      number,
      code: number,
      name: input.name.trim(),
      clientOrgId: client.id,
      siteAddress: '',
      region: me.region,
      stage: 'engineering',
      startDate: today,
      installDate: today,
      substantialCompletion: today,
      pmId: me.id,
      sharePointUrl: '',
      color: '#141A55',
    }
    db.projects.push(project)
    db.projectMembers.push({ projectId: project.id, userId: me.id, role: 'pm' })
    return project
  })
}
