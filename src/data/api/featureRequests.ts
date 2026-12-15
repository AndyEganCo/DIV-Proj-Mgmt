import { latency, newId, read, write } from '../store'
import { cloudConfigured } from '../cloud/sync'
import {
  deleteCloudFeatureComment,
  deleteCloudFeatureRequest,
  fetchCloudFeatureComments,
  fetchCloudFeatureRequests,
  insertCloudFeatureComment,
  insertCloudFeatureRequest,
  setCloudFeatureVote,
  updateCloudFeatureRequest,
} from '../cloud/featureRequests'
import type { FeatureComment, FeatureRequest, FeatureRequestStatus, Id } from '../types'
import { notify } from './notify'
import { isAdmin, requireAdmin, requireCurrentUser } from './session'

/**
 * Feature requests board: staff post ideas for Project Hub and vote them up or down, one vote
 * each. Admins set a status. On the beta it reads and writes Supabase directly (outside the
 * store sync), so its hooks refresh their own queries after each change.
 */

export type FeatureVoteValue = 1 | -1 | 0
export type FeatureSort = 'top' | 'new'

export interface FeatureRequestView extends FeatureRequest {
  /** The signed in person's vote: 1 up, -1 down, 0 none */
  myVote: FeatureVoteValue
}

export const FEATURE_STATUSES: { value: FeatureRequestStatus; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'planned', label: 'Planned' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'done', label: 'Done' },
  { value: 'declined', label: 'Declined' },
]

export const featureStatusLabel = (s: FeatureRequestStatus) => FEATURE_STATUSES.find((x) => x.value === s)?.label ?? s

export const TITLE_MIN = 3
export const TITLE_MAX = 140
export const BODY_MAX = 4000
export const COMMENT_MAX = 2000

/** Reddit style: clicking your current vote again takes it back, the other arrow switches it. */
export function nextVote(current: FeatureVoteValue, clicked: 1 | -1): FeatureVoteValue {
  return current === clicked ? 0 : clicked
}

/** Top: highest score first, newer first on a tie. New: newest first. */
export function sortFeatureRequests<T extends FeatureRequest>(list: T[], sort: FeatureSort): T[] {
  const byNew = (a: T, b: T) => b.createdAt.localeCompare(a.createdAt)
  return [...list].sort(sort === 'new' ? byNew : (a, b) => b.score - a.score || byNew(a, b))
}

/** What a vote change does to the counts, for an instant screen update before the server answers. */
export function applyVote<T extends FeatureRequest & { myVote: FeatureVoteValue }>(r: T, value: FeatureVoteValue): T {
  const ups = r.ups - (r.myVote === 1 ? 1 : 0) + (value === 1 ? 1 : 0)
  const downs = r.downs - (r.myVote === -1 ? 1 : 0) + (value === -1 ? 1 : 0)
  return { ...r, ups, downs, score: ups - downs, myVote: value }
}

/** The author edits and deletes their own request; admins can do anything. */
export function canEditFeatureRequest(r: Pick<FeatureRequest, 'authorId'>): boolean {
  const me = requireCurrentUser()
  return r.authorId === me.id || isAdmin(me)
}

function cleanTitle(title: string) {
  const t = title.trim().replace(/\s+/g, ' ')
  if (t.length < TITLE_MIN) throw new Error(`Give it a title of at least ${TITLE_MIN} characters`)
  if (t.length > TITLE_MAX) throw new Error(`Keep the title under ${TITLE_MAX} characters`)
  return t
}

function cleanBody(body: string) {
  const b = body.trim()
  if (b.length > BODY_MAX) throw new Error(`Keep the details under ${BODY_MAX} characters`)
  return b
}

// ---------------------------------------------------------------- reads
export async function listFeatureRequests(): Promise<FeatureRequestView[]> {
  await latency()
  const me = requireCurrentUser()
  if (cloudConfigured()) {
    const { requests, myVotes } = await fetchCloudFeatureRequests()
    return requests.map((r) => ({ ...r, myVote: myVotes[r.id] ?? 0 }))
  }
  const db = read()
  return db.featureRequests.map((r) => ({ ...r, myVote: db.featureVotes.find((v) => v.requestId === r.id && v.userId === me.id)?.value ?? 0 }))
}

export async function listFeatureComments(requestId: Id): Promise<FeatureComment[]> {
  await latency()
  requireCurrentUser()
  if (cloudConfigured()) return fetchCloudFeatureComments(requestId)
  return read()
    .featureComments.filter((c) => c.requestId === requestId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

// ---------------------------------------------------------------- local helpers
function recount(db: ReturnType<typeof read>, requestId: Id) {
  const r = db.featureRequests.find((x) => x.id === requestId)
  if (!r) return
  const votes = db.featureVotes.filter((v) => v.requestId === requestId)
  r.ups = votes.filter((v) => v.value === 1).length
  r.downs = votes.filter((v) => v.value === -1).length
  r.score = r.ups - r.downs
  r.commentCount = db.featureComments.filter((c) => c.requestId === requestId).length
}

function findLocal(id: Id) {
  const r = read().featureRequests.find((x) => x.id === id)
  if (!r) throw new Error('That request is gone')
  return r
}

// ---------------------------------------------------------------- writes
export async function createFeatureRequest(input: { title: string; body: string }): Promise<Id> {
  await latency()
  const me = requireCurrentUser()
  const title = cleanTitle(input.title)
  const body = cleanBody(input.body)
  if (cloudConfigured()) return (await insertCloudFeatureRequest({ title, body })).id
  return write((db) => {
    const now = new Date().toISOString()
    const id = newId('fr')
    db.featureRequests.unshift({
      id,
      authorId: me.id,
      title,
      body,
      status: 'open',
      statusNote: null,
      statusBy: null,
      statusAt: null,
      ups: 0,
      downs: 0,
      score: 0,
      commentCount: 0,
      createdAt: now,
      updatedAt: now,
    })
    // The author upvotes their own request
    db.featureVotes.push({ requestId: id, userId: me.id, value: 1 })
    recount(db, id)
    return id
  })
}

export async function updateFeatureRequest(id: Id, input: { title: string; body: string }): Promise<void> {
  await latency()
  const title = cleanTitle(input.title)
  const body = cleanBody(input.body)
  if (cloudConfigured()) return updateCloudFeatureRequest(id, { title, body })
  if (!canEditFeatureRequest(findLocal(id))) throw new Error('Only the author or an admin can edit this')
  write((db) => {
    const r = db.featureRequests.find((x) => x.id === id)!
    r.title = title
    r.body = body
    r.updatedAt = new Date().toISOString()
  })
}

export async function setFeatureRequestStatus(id: Id, status: FeatureRequestStatus, note: string): Promise<void> {
  await latency()
  const me = requireAdmin()
  const statusNote = note.trim() ? note.trim().slice(0, 500) : null
  if (cloudConfigured()) return updateCloudFeatureRequest(id, { status, status_note: statusNote })
  findLocal(id)
  write((db) => {
    const r = db.featureRequests.find((x) => x.id === id)!
    const changed = r.status !== status
    r.status = status
    r.statusNote = statusNote
    r.statusBy = me.id
    r.statusAt = new Date().toISOString()
    if (!changed) return
    const link = `/feature-requests/${id}`
    if (r.authorId)
      notify(db, { event: 'feature.status', recipientIds: [r.authorId], actorId: me.id, title: `Your feature request is now ${featureStatusLabel(status)}`, body: r.title, link, projectId: null })
    const voters = db.featureVotes.filter((v) => v.requestId === id && v.value === 1 && v.userId !== r.authorId).map((v) => v.userId)
    notify(db, { event: 'feature.status', recipientIds: voters, actorId: me.id, title: `A request you voted for is now ${featureStatusLabel(status)}`, body: r.title, link, projectId: null })
  })
}

export async function deleteFeatureRequest(id: Id): Promise<void> {
  await latency()
  if (cloudConfigured()) return deleteCloudFeatureRequest(id)
  if (!canEditFeatureRequest(findLocal(id))) throw new Error('Only the author or an admin can delete this')
  write((db) => {
    db.featureRequests = db.featureRequests.filter((x) => x.id !== id)
    db.featureVotes = db.featureVotes.filter((v) => v.requestId !== id)
    db.featureComments = db.featureComments.filter((c) => c.requestId !== id)
  })
}

/** 1 up, -1 down, 0 takes the vote back. One vote per person per request. */
export async function voteFeatureRequest(id: Id, value: FeatureVoteValue): Promise<void> {
  await latency()
  const me = requireCurrentUser()
  if (cloudConfigured()) return setCloudFeatureVote(id, value)
  findLocal(id)
  write((db) => {
    db.featureVotes = db.featureVotes.filter((v) => !(v.requestId === id && v.userId === me.id))
    if (value !== 0) db.featureVotes.push({ requestId: id, userId: me.id, value })
    recount(db, id)
  })
}

export async function addFeatureComment(requestId: Id, body: string): Promise<void> {
  await latency()
  const me = requireCurrentUser()
  const text = body.trim()
  if (!text) throw new Error('Write a comment first')
  if (text.length > COMMENT_MAX) throw new Error(`Keep comments under ${COMMENT_MAX} characters`)
  if (cloudConfigured()) return insertCloudFeatureComment(requestId, text)
  findLocal(requestId)
  write((db) => {
    db.featureComments.push({ id: newId('frc'), requestId, authorId: me.id, body: text, createdAt: new Date().toISOString() })
    recount(db, requestId)
    const r = db.featureRequests.find((x) => x.id === requestId)!
    if (r.authorId)
      notify(db, {
        event: 'feature.commented',
        recipientIds: [r.authorId],
        actorId: me.id,
        title: `${me.name} commented on your feature request`,
        body: r.title,
        link: `/feature-requests/${requestId}`,
        projectId: null,
      })
  })
}

export async function deleteFeatureComment(id: Id): Promise<void> {
  await latency()
  const me = requireCurrentUser()
  if (cloudConfigured()) return deleteCloudFeatureComment(id)
  const c = read().featureComments.find((x) => x.id === id)
  if (!c) return
  if (c.authorId !== me.id && !isAdmin(me)) throw new Error('Only the author or an admin can delete this')
  write((db) => {
    db.featureComments = db.featureComments.filter((x) => x.id !== id)
    recount(db, c.requestId)
  })
}
