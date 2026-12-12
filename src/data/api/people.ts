import { latency, newId, read, write } from '../store'
import type { Contact, Id, ProjectMember, ProjectRole, Region, User } from '../types'
import { requireAdmin } from './session'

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

export async function addProjectMember(projectId: Id, userId: Id, role: ProjectRole): Promise<ProjectMember> {
  await latency()
  requireAdmin()
  return write((db) => {
    if (!db.projects.some((p) => p.id === projectId)) throw new Error('Project not found')
    if (!db.users.some((u) => u.id === userId)) throw new Error('Person not found')
    if (db.projectMembers.some((m) => m.projectId === projectId && m.userId === userId)) throw new Error('Already on this team')
    const member: ProjectMember = { projectId, userId, role }
    db.projectMembers.push(member)
    return member
  })
}

export async function setProjectMemberRole(projectId: Id, userId: Id, role: ProjectRole): Promise<void> {
  await latency()
  requireAdmin()
  write((db) => {
    const member = db.projectMembers.find((m) => m.projectId === projectId && m.userId === userId)
    if (!member) throw new Error('Not on this team')
    member.role = role
  })
}

export async function removeProjectMember(projectId: Id, userId: Id): Promise<void> {
  await latency()
  requireAdmin()
  write((db) => {
    if (db.projects.find((p) => p.id === projectId)?.pmId === userId) throw new Error('Change the project PM before removing them')
    db.projectMembers = db.projectMembers.filter((m) => !(m.projectId === projectId && m.userId === userId))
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
