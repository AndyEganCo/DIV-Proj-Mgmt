import { latency, newId, read, write } from '../store'
import type { DemoDatabase, Id, User, ViewRole, ViewScope, ViewScopeRule } from '../types'
import { requireAdmin, requireCurrentUser } from './session'

/**
 * View scope: how much of the team schedule and the project list someone sees
 * when they open it.
 * A director sees every team, a DE their own team, a PM the people on their
 * projects. Admins set a default per role and can override it per person.
 * "Can see everyone" lets a person widen the view from the schedule.
 */

export const VIEW_SCOPE_LABEL: Record<ViewScope, string> = {
  everyone: 'Everyone',
  myTeams: 'Teams they lead',
  myTeam: 'Their team',
  myProjects: 'People on their projects',
  justMe: 'Just them',
}

/** The same scopes as the person sees them on the schedule */
export const VIEW_SCOPE_MINE: Record<ViewScope, string> = {
  everyone: 'Everyone',
  myTeams: 'Teams I lead',
  myTeam: 'My team',
  myProjects: 'My projects',
  justMe: 'Just me',
}

export const VIEW_ROLE_LABEL: Record<ViewRole, { label: string; who: string }> = {
  leader: { label: 'Directors and admins', who: 'Director in the title, or an app admin' },
  teamLead: { label: 'Team leads', who: 'Leads an engineering team' },
  engineer: { label: 'Engineers', who: 'On an engineering team' },
  pm: { label: 'Project managers', who: 'PM on a project, or Project Manager in the title' },
  field: { label: 'Field and everyone else', who: 'Install leads, installers and anyone not above' },
}

export const DEFAULT_VIEW_SCOPES: ViewScopeRule[] = [
  { id: 'vs-leader', role: 'leader', userId: null, scope: 'everyone', canSeeAll: true },
  { id: 'vs-teamLead', role: 'teamLead', userId: null, scope: 'myTeams', canSeeAll: true },
  { id: 'vs-engineer', role: 'engineer', userId: null, scope: 'myTeam', canSeeAll: true },
  { id: 'vs-pm', role: 'pm', userId: null, scope: 'myProjects', canSeeAll: true },
  { id: 'vs-field', role: 'field', userId: null, scope: 'myProjects', canSeeAll: false },
]

type ScopeDb = Pick<DemoDatabase, 'users' | 'teams' | 'projects' | 'projectMembers' | 'assignments' | 'viewScopes'>

export function viewRoleOf(user: User, db: Pick<DemoDatabase, 'teams' | 'projects'>): ViewRole {
  if (user.appRole === 'admin' || /director|vice president|\bvp\b/i.test(user.title)) return 'leader'
  if (db.teams.some((t) => t.leadId === user.id)) return 'teamLead'
  if (user.teamId) return 'engineer'
  if (/project manager/i.test(user.title) || db.projects.some((p) => p.pmId === user.id)) return 'pm'
  return 'field'
}

export interface ResolvedScope {
  role: ViewRole
  scope: ViewScope
  canSeeAll: boolean
  /** Where the setting came from */
  source: 'person' | 'role' | 'default'
}

export function resolveViewScope(db: ScopeDb, user: User): ResolvedScope {
  const role = viewRoleOf(user, db)
  const person = db.viewScopes.find((r) => r.userId === user.id)
  if (person) return { role, scope: person.scope, canSeeAll: person.canSeeAll, source: 'person' }
  const byRole = db.viewScopes.find((r) => r.role === role && !r.userId) ?? DEFAULT_VIEW_SCOPES.find((r) => r.role === role)!
  return { role, scope: byRole.scope, canSeeAll: byRole.canSeeAll, source: db.viewScopes.includes(byRole) ? 'role' : 'default' }
}

/** Projects someone runs or is on */
function projectsOf(db: ScopeDb, user: User): Set<Id> {
  const ids = new Set(db.projects.filter((p) => p.pmId === user.id).map((p) => p.id))
  for (const m of db.projectMembers) if (m.userId === user.id) ids.add(m.projectId)
  return ids
}

/**
 * Who a scope shows, as user ids, or null for everyone. The person themselves
 * is always in it. Falls back to a wider scope when the narrow one is empty,
 * for example "Teams I lead" for someone who leads no team.
 */
export function peopleInScope(db: ScopeDb, user: User, scope: ViewScope): Set<Id> | null {
  const ids = new Set<Id>([user.id])
  switch (scope) {
    case 'everyone':
      return null
    case 'justMe':
      return ids
    case 'myTeams': {
      const led = db.teams.filter((t) => t.leadId === user.id).map((t) => t.id)
      if (!led.length) return peopleInScope(db, user, 'myTeam')
      for (const u of db.users) if (u.teamId && led.includes(u.teamId)) ids.add(u.id)
      return ids
    }
    case 'myTeam': {
      if (!user.teamId) return peopleInScope(db, user, 'myProjects')
      for (const u of db.users) if (u.teamId === user.teamId) ids.add(u.id)
      return ids
    }
    case 'myProjects': {
      const projects = projectsOf(db, user)
      for (const a of db.assignments) if (a.projectId && projects.has(a.projectId)) ids.add(a.userId)
      for (const m of db.projectMembers) if (projects.has(m.projectId)) ids.add(m.userId)
      return ids
    }
  }
}

/**
 * Which projects a scope shows, or null for all. A PM's projects are the ones
 * they run or are on. A team scope shows every project the team works on.
 */
export function projectsInScope(db: ScopeDb, user: User, scope: ViewScope): Set<Id> | null {
  if (scope === 'everyone') return null
  const ids = projectsOf(db, user)
  if (scope === 'myProjects') return ids
  const people = peopleInScope(db, user, scope)
  if (!people) return null
  for (const a of db.assignments) if (a.projectId && people.has(a.userId)) ids.add(a.projectId)
  for (const m of db.projectMembers) if (people.has(m.userId)) ids.add(m.projectId)
  return ids
}

/** The scopes a person can pick on the schedule: their default, just them, and everyone if allowed */
export function scopeChoices(r: Pick<ResolvedScope, 'scope' | 'canSeeAll'>): ViewScope[] {
  const out = new Set<ViewScope>([r.scope, 'justMe'])
  if (r.canSeeAll) out.add('everyone')
  return VIEW_SCOPE_ORDER.filter((s) => out.has(s))
}
const VIEW_SCOPE_ORDER: ViewScope[] = ['justMe', 'myTeam', 'myTeams', 'myProjects', 'everyone']

export interface MyViewScope extends ResolvedScope {
  choices: ViewScope[]
  /** user ids for each choice, null meaning everyone */
  people: Partial<Record<ViewScope, Id[] | null>>
  /** project ids for each choice, null meaning every project */
  projects: Partial<Record<ViewScope, Id[] | null>>
}

export async function getMyViewScope(): Promise<MyViewScope> {
  await latency()
  const db = read()
  const me = requireCurrentUser()
  const resolved = resolveViewScope(db, me)
  const choices = scopeChoices(resolved)
  const people: MyViewScope['people'] = {}
  const projects: MyViewScope['projects'] = {}
  for (const c of choices) {
    const set = peopleInScope(db, me, c)
    people[c] = set ? [...set] : null
    const jobs = projectsInScope(db, me, c)
    projects[c] = jobs ? [...jobs] : null
  }
  return { ...resolved, choices, people, projects }
}

// ---------- Admin ----------

export interface ViewScopeSettings {
  roles: (ViewScopeRule & { role: ViewRole })[]
  people: (ViewScopeRule & { userId: Id })[]
  /** How many people each role default covers today */
  roleCounts: Record<ViewRole, number>
}

export async function getViewScopeSettings(): Promise<ViewScopeSettings> {
  await latency()
  const db = read()
  const roleCounts = { leader: 0, teamLead: 0, engineer: 0, pm: 0, field: 0 } as Record<ViewRole, number>
  for (const u of db.users) if (u.orgId === 'org-div') roleCounts[viewRoleOf(u, db)]++
  const roles = DEFAULT_VIEW_SCOPES.map((d) => ({ ...(db.viewScopes.find((r) => r.role === d.role && !r.userId) ?? d) })) as ViewScopeSettings['roles']
  const people = db.viewScopes.filter((r): r is ViewScopeRule & { userId: Id } => !!r.userId).map((r) => ({ ...r }))
  return { roles, people, roleCounts }
}

function audit(db: DemoDatabase, actorId: Id, entityId: string, field: string, oldValue: string | null, newValue: string | null) {
  db.activity.push({
    id: newId('act'),
    entity: 'viewScope',
    entityId,
    projectId: null,
    actorId,
    action: 'updated',
    field,
    oldValue,
    newValue,
    at: new Date().toISOString(),
  })
}

const describe = (r: Pick<ViewScopeRule, 'scope' | 'canSeeAll'> | null) =>
  r ? `${VIEW_SCOPE_LABEL[r.scope]}${r.canSeeAll ? ', can see everyone' : ''}` : null

/** Set the default view for a role */
export async function setRoleViewScope(role: ViewRole, scope: ViewScope, canSeeAll: boolean) {
  await latency()
  const me = requireAdmin()
  write((db) => {
    let rule = db.viewScopes.find((r) => r.role === role && !r.userId)
    const before = rule ? describe(rule) : null
    if (!rule) {
      rule = { id: `vs-${role}`, role, userId: null, scope, canSeeAll }
      db.viewScopes.push(rule)
    }
    rule.scope = scope
    rule.canSeeAll = canSeeAll
    rule.updatedById = me.id
    rule.updatedAt = new Date().toISOString()
    audit(db, me.id, rule.id, `${VIEW_ROLE_LABEL[role].label} view`, before, describe(rule))
  })
}

/** Override one person's view. Pass null to go back to their role default. */
export async function setPersonViewScope(userId: Id, setting: { scope: ViewScope; canSeeAll: boolean } | null) {
  await latency()
  const me = requireAdmin()
  write((db) => {
    const user = db.users.find((u) => u.id === userId)
    if (!user) throw new Error('That person is not in the directory')
    const at = db.viewScopes.findIndex((r) => r.userId === userId)
    const before = at >= 0 ? describe(db.viewScopes[at]) : null
    if (!setting) {
      if (at >= 0) db.viewScopes.splice(at, 1)
      audit(db, me.id, `vs-user-${userId}`, `${user.name} view`, before, 'Role default')
      return
    }
    const rule = at >= 0 ? db.viewScopes[at] : { id: `vs-user-${userId}`, role: null, userId, scope: setting.scope, canSeeAll: setting.canSeeAll }
    if (at < 0) db.viewScopes.push(rule)
    rule.scope = setting.scope
    rule.canSeeAll = setting.canSeeAll
    rule.updatedById = me.id
    rule.updatedAt = new Date().toISOString()
    audit(db, me.id, rule.id, `${user.name} view`, before, describe(rule))
  })
}
