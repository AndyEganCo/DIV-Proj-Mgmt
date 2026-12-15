import { isBeta } from '@/lib/edition'
import { cloudConfigured, getCloudState } from '../cloud/sync'
import { BETA_OWNER_ID } from '../seed'
import { read } from '../store'
import type { Id, User } from '../types'

/**
 * Demo sign in. Real Microsoft sign in (Supabase Azure provider) replaces this
 * later; keep the same functions.
 */
const KEY = 'dph.session'
const listeners = new Set<() => void>()

/** Called whenever the signed in person changes, so the app chrome can follow. */
export function subscribeSession(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * Who is signed in.
 * - Beta with Supabase: the person signed in with their email link, once their data has loaded.
 * - Beta without Supabase (local development): the owner, on data kept in this browser only.
 * - Demo: the persona picked on the sign in screen.
 */
export function getCurrentUserId(): Id | null {
  if (cloudConfigured()) {
    const s = getCloudState()
    return s.status === 'ready' ? s.userId : null
  }
  return localStorage.getItem(KEY) ?? (isBeta() ? BETA_OWNER_ID : null)
}

export function getCurrentUser(): User | null {
  const id = getCurrentUserId()
  return id ? (read().users.find((u) => u.id === id) ?? null) : null
}

export function requireCurrentUser(): User {
  const u = getCurrentUser()
  if (!u) throw new Error('Not signed in')
  return u
}

export function isAdmin(user: User | null = getCurrentUser()): boolean {
  return user?.appRole === 'admin'
}

/** Throws unless the signed in person is an admin. Every admin write calls this. */
export function requireAdmin(): User {
  const u = requireCurrentUser()
  if (!isAdmin(u)) throw new Error('Only admins can change this')
  return u
}

export async function signInAs(userId: Id) {
  localStorage.setItem(KEY, userId)
  listeners.forEach((l) => l())
}

export async function signOut() {
  localStorage.removeItem(KEY)
  listeners.forEach((l) => l())
}

/** Personas offered on the demo sign in screen, in order. */
export const DEMO_PERSONAS: { userId: Id; blurb: string; client?: boolean }[] = [
  { userId: 'u-marcus-bell', blurb: 'Project Manager. Owns tasks, runs meetings.' },
  { userId: 'u-jordan-pike', blurb: 'Lead Design Engineer. Answers design questions, revises drawings.' },
  { userId: 'u-wes-harlan', blurb: 'Install Lead. Logs tasks from the field, receives gear.' },
  { userId: 'u-dana-whitfield', blurb: 'Director of Engineering. Books engineers, sees everything.' },
  { userId: 'u-andy-egan', blurb: 'Admin. Lists, users and settings.' },
  { userId: 'u-renee-ellison', blurb: 'Owner rep at Grace Fellowship. Sees only what the team shares, and signs off.', client: true },
  { userId: 'u-tasha-greene', blurb: 'Invited contractor, Ridgeline Electric. Sees the schedule, the drawings and her own items.', client: true },
]
