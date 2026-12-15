import { latency, newId, read, write } from '../store'
import type { Contact, DemoDatabase, Id, Project, ProjectMember, ProjectRole, Region, User } from '../types'
import { canEditProjectIn } from './projects'
import { getCurrentUser, isAdmin, requireAdmin } from './session'

export async function listUsers(): Promise<User[]> {
  await latency()
  return [...read().users].sort((a, b) => a.name.localeCompare(b.name))
}

export async function listContacts(): Promise<Contact[]> {
  await latency()
  return [...read().contacts].sort((a, b) => a.name.localeCompare(b.name))
}

export async function listProjectMembers(projectId: Id): Promise<(ProjectMember & { user: User })[]> {
  await latency()
  const db = read()
  return db.projectMembers
    .filter((m) => m.projectId === projectId)
    .map((m) => ({ ...m, user: db.users.find((u) => u.id === m.userId)! }))
    // People who left stay in history, not on the team
    .filter((m) => m.user && !m.user.deactivated)
}

/** Sync lookups for rendering names inside already loaded data. */
export function userName(id: Id | null | undefined): string {
  if (!id) return ''
  const db = read()
  return db.users.find((u) => u.id === id)?.name ?? db.contacts.find((c) => c.id === id)?.name ?? 'Unknown'
}

// ---------- Admin: people, contacts and project teams ----------

export const REGIONS: Region[] = ['Faith & Performance', 'Media & Entertainment', 'Corporate', 'GCC India']

export const PROJECT_ROLES: { role: ProjectRole; label: string }[] = [
  { role: 'pm', label: 'PM' },
  { role: 'pc', label: 'PC' },
  { role: 'de', label: 'DE' },
  { role: 'lead', label: 'Lead' },
  { role: 'installer', label: 'Installer' },
  { role: 'programmer', label: 'Programmer' },
  { role: 'viewer', label: 'Viewer' },
  { role: 'client', label: 'Client' },
]

export type UserPatch = Partial<Pick<User, 'title' | 'region' | 'appRole'>>

export async function updateUser(id: Id, patch: UserPatch): Promise<User> {
  await latency()
  requireAdmin()
  return write((db) => {
    const user = db.users.find((u) => u.id === id)
    if (!user) throw new Error('Person not found')
    if (patch.appRole === 'member' && user.appRole === 'admin' && db.users.filter((u) => u.appRole === 'admin').length === 1)
      throw new Error('Keep at least one admin')
    if (patch.title !== undefined) {
      const title = patch.title.trim()
      if (!title) throw new Error('Enter a title')
      user.title = title
    }
    if (patch.region) user.region = patch.region
    if (patch.appRole) user.appRole = patch.appRole
    return user
  })
}

export type ContactInput = Omit<Contact, 'id' | 'needsReview'>

function cleanContact(input: ContactInput): ContactInput {
  const c = {
    name: input.name.trim(),
    email: input.email.trim().toLowerCase(),
    company: input.company.trim(),
    role: input.role.trim(),
  }
  if (!c.name) throw new Error('Enter a name')
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email)) throw new Error('Enter a valid email')
  return c
}

export async function createContact(input: ContactInput): Promise<Contact> {
  await latency()
  requireAdmin()
  const c = cleanContact(input)
  return write((db) => {
    if (db.contacts.some((x) => x.email === c.email)) throw new Error(`${c.email} is already a contact`)
    const contact: Contact = { id: newId('c'), ...c }
    db.contacts.push(contact)
    return contact
  })
}

export async function updateContact(id: Id, input: ContactInput): Promise<Contact> {
  await latency()
  requireAdmin()
  const c = cleanContact(input)
  return write((db) => {
    const contact = db.contacts.find((x) => x.id === id)
    if (!contact) throw new Error('Contact not found')
    if (db.contacts.some((x) => x.id !== id && x.email === c.email)) throw new Error(`${c.email} is already a contact`)
    Object.assign(contact, c)
    // An admin saving the contact counts as reviewing it
    delete contact.needsReview
    return contact
  })
}

const sameName = (a: string | null | undefined, b: string | null | undefined) =>
  !!a && !!b && a.trim().replace(/\s+/g, ' ').toLowerCase() === b.trim().replace(/\s+/g, ' ').toLowerCase()

/**
 * The role a person most likely has on a project: PM when D365 names them the project manager,
 * otherwise read from their title. Admins can still pick another role.
 */
export function suggestProjectRole(user: Pick<User, 'name' | 'title'>, project?: Pick<Project, 'd365'> | null): ProjectRole {
  if (sameName(project?.d365?.projectManager, user.name)) return 'pm'
  const t = (user.title ?? '').toLowerCase()
  if (/project manager|program manager|\bpm\b/.test(t)) return 'pm'
  if (/programmer/.test(t)) return 'programmer'
  if (/install/.test(t) && /lead|super|foreman/.test(t)) return 'lead'
  if (/install|technician|\btech\b/.test(t)) return 'installer'
  if (/engineer|\bde\b|design/.test(t)) return 'de'
  return 'viewer'
}

/**
 * When the project's PM is removed from the team or given another role, the PM moves to
 * another team member with the PM role, or is left empty.
 */
function syncProjectPm(db: DemoDatabase, projectId: Id, changedUserId: Id) {
  const project = db.projects.find((p) => p.id === projectId)
  if (!project || project.pmId !== changedUserId) return
  const pms = db.projectMembers.filter((m) => m.projectId === projectId && m.role === 'pm')
  if (!pms.some((m) => m.userId === changedUserId)) project.pmId = pms[0]?.userId ?? ''
}

/** Roles only an admin may give: outside people come in through the portal invite on the beta. */
const OUTSIDE_ROLES: ProjectRole[] = ['client', 'contractor']

/**
 * Active Diversified staff: a Div email (the demo uses onediversified.example), or a roster
 * person with no email yet. On the beta every profile has orgId org-div, so the email decides.
 */
export const isDivStaff = (u: Pick<User, 'deactivated' | 'orgId' | 'appRole' | 'email'>) =>
  !u.deactivated && u.orgId === 'org-div' && (u.appRole === 'admin' || !u.email || /@onediversified\.(com|example)$/i.test(u.email))

/**
 * Who manages a project's team (Andy, Dec 15): admins, and anyone who can edit the project
 * (its team and leads), from the project page. Non admins add Diversified staff only, with staff
 * roles. Mirrors private.can_manage_team in supabase/migrations/*_project_team_rules.sql.
 */
export function canManageTeamIn(db: Pick<DemoDatabase, 'projectMembers' | 'teams' | 'projects' | 'users'>, user: User | null, projectId: Id): boolean {
  if (!user) return false
  if (isAdmin(user)) return true
  return isDivStaff(user) && canEditProjectIn(db, user, projectId)
}

/** True when the signed in person can change this project's team */
export async function canManageTeam(projectId: Id): Promise<boolean> {
  await latency()
  return canManageTeamIn(read(), getCurrentUser(), projectId)
}

function requireTeamManager(db: DemoDatabase, projectId: Id): User {
  const me = getCurrentUser()
  if (!me || !canManageTeamIn(db, me, projectId)) throw new Error('Only the project team and leads change this team')
  return me
}

function checkRole(me: User, role: ProjectRole) {
  if (!isAdmin(me) && OUTSIDE_ROLES.includes(role)) throw new Error('Invite clients and contractors from the Client portal tab')
}

export async function addProjectMember(projectId: Id, userId: Id, role: ProjectRole): Promise<ProjectMember> {
  await latency()
  return write((db) => {
    const me = requireTeamManager(db, projectId)
    checkRole(me, role)
    const project = db.projects.find((p) => p.id === projectId)
    if (!project) throw new Error('Project not found')
    const person = db.users.find((u) => u.id === userId)
    if (!person) throw new Error('Person not found')
    if (!isAdmin(me) && !isDivStaff(person)) throw new Error('Only Diversified staff can be added here')
    if (db.projectMembers.some((m) => m.projectId === projectId && m.userId === userId)) throw new Error('Already on this team')
    const member: ProjectMember = { projectId, userId, role }
    db.projectMembers.push(member)
    // The project row is admin only on the beta: the PM shown follows the team role there
    if (isAdmin(me) && role === 'pm' && !project.pmId) project.pmId = userId
    return member
  })
}

export async function setProjectMemberRole(projectId: Id, userId: Id, role: ProjectRole): Promise<void> {
  await latency()
  write((db) => {
    const me = requireTeamManager(db, projectId)
    checkRole(me, role)
    const member = db.projectMembers.find((m) => m.projectId === projectId && m.userId === userId)
    if (!member) throw new Error('Not on this team')
    member.role = role
    // Only a DE can be the engineer of record
    if (role !== 'de') delete member.eor
    if (!isAdmin(me)) return
    const project = db.projects.find((p) => p.id === projectId)
    if (project && role === 'pm') project.pmId = userId
    syncProjectPm(db, projectId, userId)
  })
}

/** Marks one DE as the engineer of record, or nobody (userId null). One EOR per project. */
export async function setProjectEor(projectId: Id, userId: Id | null): Promise<void> {
  await latency()
  write((db) => {
    requireTeamManager(db, projectId)
    const team = db.projectMembers.filter((m) => m.projectId === projectId)
    const next = userId ? team.find((m) => m.userId === userId) : undefined
    if (userId && !next) throw new Error('Not on this team')
    if (next && next.role !== 'de') throw new Error('Only a DE can be the engineer of record')
    for (const m of team) if (m.eor && m !== next) delete m.eor
    if (next) next.eor = true
  })
}

export async function removeProjectMember(projectId: Id, userId: Id): Promise<void> {
  await latency()
  write((db) => {
    const me = requireTeamManager(db, projectId)
    db.projectMembers = db.projectMembers.filter((m) => !(m.projectId === projectId && m.userId === userId))
    if (isAdmin(me)) syncProjectPm(db, projectId, userId)
  })
}

/** Mock of the Entra ID directory sync. Reads the demo users and reports a fresh sync. */
export async function syncUsersFromEntra(): Promise<{ count: number; at: string }> {
  await latency(import.meta.env.MODE === 'test' ? 0 : 700)
  requireAdmin()
  return { count: read().users.length, at: new Date().toISOString() }
}

/** Mock of the D365 project team sync for one project. */
export async function syncTeamFromD365(projectId: Id): Promise<{ count: number; at: string }> {
  await latency(import.meta.env.MODE === 'test' ? 0 : 700)
  requireAdmin()
  return { count: read().projectMembers.filter((m) => m.projectId === projectId).length, at: new Date().toISOString() }
}
