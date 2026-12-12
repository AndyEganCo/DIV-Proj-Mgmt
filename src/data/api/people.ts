import { latency, read } from '../store'
import type { Contact, Id, ProjectMember, User } from '../types'

export async function listUsers(): Promise<User[]> {
  await latency()
  return [...read().users].sort((a, b) => a.name.localeCompare(b.name))
}

export async function listContacts(): Promise<Contact[]> {
  await latency()
  return [...read().contacts]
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
