import { latency, newId, read, write } from '../store'
import { cloudConfigured, flushNow, issuePhotoUrl, removeIssuePhoto, uploadIssuePhoto } from '../cloud/sync'
import type { Attachment, Id } from '../types'
import { requireCurrentUser } from './session'

/** Photos are downscaled in the browser to about this size before upload. */
export const MAX_PHOTO_BYTES = 200 * 1024
/** Hard ceiling for one data URL, with headroom for base64 overhead. */
export const MAX_DATA_URL_LENGTH = Math.ceil((MAX_PHOTO_BYTES * 4) / 3) + 1024
/**
 * The demo database lives in localStorage, which most browsers cap near 5 MB of
 * UTF-16 text. Refuse new photos past this budget so nothing is silently lost.
 */
export const DEMO_STORAGE_BUDGET = 4_500_000

export interface NewAttachment {
  name: string
  /** data: URL produced by the browser downscaler */
  url: string
  kind?: Attachment['kind']
}

export class AttachmentError extends Error {}

export async function listAttachments(issueId: Id): Promise<Attachment[]> {
  await latency()
  const list = read()
    .attachments.filter((a) => a.issueId === issueId)
    .sort((a, b) => a.uploadedAt.localeCompare(b.uploadedAt))
  if (!cloudConfigured()) return list
  // Beta: each photo is downloaded with the person's session and shown from memory
  const shown = await Promise.all(
    list.map(async (a) => {
      if (!a.path) return null
      try {
        return { ...a, url: await issuePhotoUrl(a.path) }
      } catch {
        return null
      }
    }),
  )
  return shown.filter((a): a is Attachment => !!a)
}

/** Turns a data: URL from the downscaler into the JPEG bytes to upload. */
export function dataUrlToBlob(dataUrl: string): Blob {
  const m = /^data:(image\/jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl)
  if (!m) throw new AttachmentError('That photo could not be read. Try again.')
  const bin = atob(m[2])
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Blob([bytes], { type: m[1] })
}

/** Where a photo is stored on the beta. The server works out the same path and checks it. */
export const photoPath = (projectId: Id, issueId: Id, id: Id) => `${projectId}/${issueId}/${id}.jpg`

/**
 * Store a photo on an issue. In the demo the image is kept as a data URL in the
 * store; the Supabase version uploads to Storage and keeps the public path.
 */
export async function addAttachment(issueId: Id, input: NewAttachment): Promise<Attachment> {
  await latency()
  const me = requireCurrentUser()
  if (!input.url.startsWith('data:image/') && (input.kind ?? 'photo') === 'photo') throw new AttachmentError('That file is not an image.')
  if (input.url.length > MAX_DATA_URL_LENGTH) throw new AttachmentError('That photo is too large. Try again and it will be resized.')
  if (cloudConfigured()) return addCloudPhoto(issueId, input)
  const current = JSON.stringify(read()).length
  if (current + input.url.length > DEMO_STORAGE_BUDGET) throw new AttachmentError('Demo photo storage is full. Reset the demo data to free space.')

  return write((db) => {
    const issue = db.issues.find((i) => i.id === issueId)
    if (!issue) throw new AttachmentError('Issue not found')
    const nowIso = new Date().toISOString()
    const attachment: Attachment = {
      id: newId('at'),
      issueId,
      name: input.name.trim() || 'Photo',
      kind: input.kind ?? 'photo',
      url: input.url,
      uploadedById: me.id,
      uploadedAt: nowIso,
    }
    db.attachments.push(attachment)
    issue.updatedAt = nowIso
    db.activity.push({
      id: newId('a'),
      entity: 'issue',
      entityId: issueId,
      projectId: issue.projectId,
      actorId: me.id,
      action: 'attached',
      field: 'photo',
      oldValue: null,
      newValue: attachment.name,
      at: nowIso,
    })
    return attachment
  })
}

/**
 * Beta: uploads the JPEG to Storage, then saves the photo row. The server stamps the path,
 * uploader and time, and refuses a row whose photo is not uploaded.
 */
async function addCloudPhoto(issueId: Id, input: NewAttachment): Promise<Attachment> {
  const me = requireCurrentUser()
  const issue = read().issues.find((i) => i.id === issueId)
  if (!issue) throw new AttachmentError('Issue not found')
  const blob = dataUrlToBlob(input.url)
  // A new issue must reach the server before a photo can go on it
  await flushNow()
  const id = newId('at')
  const path = photoPath(issue.projectId, issueId, id)
  await uploadIssuePhoto(path, blob)
  return write((db) => {
    const nowIso = new Date().toISOString()
    const attachment: Attachment = {
      id,
      issueId,
      name: input.name.trim().slice(0, 120) || 'Photo',
      kind: 'photo',
      url: '',
      path,
      uploadedById: me.id,
      uploadedAt: nowIso,
    }
    db.attachments.push(attachment)
    db.activity.push({
      id: newId('a'),
      entity: 'issue',
      entityId: issueId,
      projectId: issue.projectId,
      actorId: me.id,
      action: 'attached',
      field: 'photo',
      oldValue: null,
      newValue: attachment.name,
      at: nowIso,
    })
    return attachment
  })
}

/** Uploader, owner PM or an admin may remove a photo. */
export function canRemoveAttachment(userId: Id, attachment: Attachment): boolean {
  const db = read()
  if (attachment.uploadedById === userId) return true
  if (db.users.find((u) => u.id === userId)?.appRole === 'admin') return true
  return db.issues.find((i) => i.id === attachment.issueId)?.ownerPmId === userId
}

export async function removeAttachment(id: Id): Promise<void> {
  await latency()
  const me = requireCurrentUser()
  const found = read().attachments.find((a) => a.id === id)
  if (!found) return
  if (!canRemoveAttachment(me.id, found)) throw new AttachmentError('Only the uploader or the PM can remove this photo.')
  if (cloudConfigured() && found.path) await removeIssuePhoto(found.path)
  write((db) => {
    db.attachments = db.attachments.filter((a) => a.id !== id)
    const issue = db.issues.find((i) => i.id === found.issueId)
    db.activity.push({
      id: newId('a'),
      entity: 'issue',
      entityId: found.issueId,
      projectId: issue?.projectId ?? null,
      actorId: me.id,
      action: 'removed',
      field: 'photo',
      oldValue: found.name,
      newValue: null,
      at: new Date().toISOString(),
    })
  })
}
