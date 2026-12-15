import { downscaleImage } from '@/lib/images'
import { downloadAvatar, removeAvatar, uploadAvatar } from '../cloud/avatars'
import { cloudConfigured } from '../cloud/sync'
import { latency, read, write } from '../store'
import type { Id, Region, User } from '../types'
import { dataUrlToBlob } from './attachments'
import { getCurrentUser, isAdmin, requireCurrentUser } from './session'

/**
 * Profiles. Everyone edits their own name, phone, photo and holiday calendar. Title and region
 * are admin only: a title with director or VP in it gives scheduling rights, so nobody sets
 * their own. The server enforces the same split (private.profile_guard).
 */
export interface ProfileView {
  user: User
  teamName: string | null
  isSelf: boolean
  /** Can change name, phone, photo and holiday calendar */
  canEdit: boolean
  /** Can also change title and region */
  canEditAdminFields: boolean
}

export async function getProfile(id: Id): Promise<ProfileView | null> {
  await latency()
  const db = read()
  const user = db.users.find((u) => u.id === id)
  if (!user) return null
  const me = getCurrentUser()
  const isSelf = me?.id === id
  const admin = isAdmin(me)
  return {
    user: { ...user },
    teamName: user.teamId ? (db.teams.find((t) => t.id === user.teamId)?.name ?? null) : null,
    isSelf,
    canEdit: isSelf || admin,
    canEditAdminFields: admin,
  }
}

export interface ProfilePatch {
  name?: string
  phone?: string
  holidaySet?: User['holidaySet']
  title?: string
  region?: Region
  location?: string
}

function requireCanEdit(id: Id, patch: ProfilePatch = {}) {
  const me = requireCurrentUser()
  const admin = isAdmin(me)
  if (me.id !== id && !admin) throw new Error('You can only change your own profile')
  if (!admin && (patch.title !== undefined || patch.region !== undefined || patch.location !== undefined)) throw new Error('Ask an admin to change your title')
}

export async function updateProfile(id: Id, patch: ProfilePatch): Promise<User> {
  await latency()
  requireCanEdit(id, patch)
  const name = patch.name?.trim()
  if (patch.name !== undefined && !name) throw new Error('Enter a name')
  if (name && name.length > 120) throw new Error('Keep the name under 120 characters')
  const phone = patch.phone?.trim()
  if (phone && phone.length > 40) throw new Error('Keep the phone number under 40 characters')
  if (patch.holidaySet && !['US', 'IN'].includes(patch.holidaySet)) throw new Error('Pick a holiday calendar')
  return write((db) => {
    const u = db.users.find((x) => x.id === id)
    if (!u) throw new Error('Person not found')
    if (name !== undefined) u.name = name
    if (phone !== undefined) {
      if (phone) u.phone = phone
      else delete u.phone
    }
    if (patch.holidaySet) u.holidaySet = patch.holidaySet
    if (patch.title !== undefined) u.title = patch.title.trim().slice(0, 120)
    if (patch.region) u.region = patch.region
    if (patch.location !== undefined) {
      const location = patch.location.trim().slice(0, 80)
      if (location) u.location = location
      else delete u.location
    }
    return { ...u }
  })
}

/** Square crop is done by CSS; the file is resized to at most 512px and about 150 KB. */
export async function setProfilePhoto(id: Id, file: Blob): Promise<User> {
  await latency()
  requireCanEdit(id)
  if (!file.type.startsWith('image/')) throw new Error('Choose an image file')
  if (file.size > 25 * 1024 * 1024) throw new Error('That photo is over 25 MB')
  const cloud = cloudConfigured()
  const dataUrl = await downscaleImage(file, cloud ? { maxEdge: 512, maxBytes: 150 * 1024 } : { maxEdge: 256, maxBytes: 40 * 1024 })
  const old = read().users.find((u) => u.id === id)?.photoPath ?? null
  let path = dataUrl
  if (cloud) {
    // Not fetch(dataUrl): the site's CSP (connect-src) blocks data: URLs, which broke uploads
    const blob = dataUrlToBlob(dataUrl)
    path = await uploadAvatar(id, blob)
  }
  const user = write((db) => {
    const u = db.users.find((x) => x.id === id)
    if (!u) throw new Error('Person not found')
    u.photoPath = path
    return { ...u }
  })
  if (cloud && old && !old.startsWith('data:')) void removeAvatar(old).catch(() => undefined)
  return user
}

export async function removeProfilePhoto(id: Id): Promise<User> {
  await latency()
  requireCanEdit(id)
  const old = read().users.find((u) => u.id === id)?.photoPath ?? null
  const user = write((db) => {
    const u = db.users.find((x) => x.id === id)
    if (!u) throw new Error('Person not found')
    u.photoPath = null
    return { ...u }
  })
  if (cloudConfigured() && old && !old.startsWith('data:')) void removeAvatar(old).catch(() => undefined)
  return user
}

// ---------- showing photos

/**
 * Photos in Storage need the signed in person's token, so they are downloaded once and shown
 * as blob URLs. photoSrc is synchronous for avatars: it answers from the cache and starts a
 * download when needed; subscribePhotos tells avatars when one arrives.
 */
const cache = new Map<string, string | null>()
const listeners = new Set<() => void>()

export function subscribePhotos(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function photoSrc(path: string | null | undefined): string | null {
  if (!path) return null
  if (path.startsWith('data:image/')) return path
  if (!cloudConfigured()) return null
  if (cache.has(path)) return cache.get(path) ?? null
  cache.set(path, null)
  downloadAvatar(path)
    .then((blob) => {
      cache.set(path, URL.createObjectURL(blob))
      listeners.forEach((l) => l())
    })
    .catch(() => undefined)
  return null
}
