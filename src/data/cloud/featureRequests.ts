import type { FeatureComment, FeatureRequest, FeatureRequestStatus } from '../types'
import { supabase } from './sync'

/**
 * The feature requests board on the beta (public.feature_requests, feature_request_votes,
 * feature_request_comments). Not part of the store sync: the board reads and writes here.
 * Row level security lets only active Diversified staff in; each person reads only their own
 * votes, and the server keeps score, counts and status stamps.
 */

interface RequestRow {
  id: number
  author_id: string | null
  title: string
  body: string
  status: FeatureRequestStatus
  status_note: string | null
  status_by: string | null
  status_at: string | null
  ups: number
  downs: number
  score: number
  comment_count: number
  created_at: string
  updated_at: string
}

interface CommentRow {
  id: number
  request_id: number
  author_id: string | null
  body: string
  created_at: string
}

const COLUMNS = 'id, author_id, title, body, status, status_note, status_by, status_at, ups, downs, score, comment_count, created_at, updated_at'

export function rowToFeatureRequest(r: RequestRow): FeatureRequest {
  return {
    id: String(r.id),
    authorId: r.author_id,
    title: r.title,
    body: r.body,
    status: r.status,
    statusNote: r.status_note,
    statusBy: r.status_by,
    statusAt: r.status_at,
    ups: r.ups,
    downs: r.downs,
    score: r.score,
    commentCount: r.comment_count,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

const rowToComment = (r: CommentRow): FeatureComment => ({
  id: String(r.id),
  requestId: String(r.request_id),
  authorId: r.author_id,
  body: r.body,
  createdAt: r.created_at,
})

function fail(message: string): never {
  throw new Error(message)
}

/** Every request (newest 500) and the signed in person's own votes. */
export async function fetchCloudFeatureRequests(): Promise<{ requests: FeatureRequest[]; myVotes: Record<string, 1 | -1> }> {
  const [requests, votes] = await Promise.all([
    supabase().from('feature_requests').select(COLUMNS).order('created_at', { ascending: false }).limit(500),
    supabase().from('feature_request_votes').select('request_id, value'),
  ])
  if (requests.error || votes.error) fail('Could not load feature requests')
  const myVotes: Record<string, 1 | -1> = {}
  for (const v of votes.data as { request_id: number; value: 1 | -1 }[]) myVotes[String(v.request_id)] = v.value
  return { requests: (requests.data as RequestRow[]).map(rowToFeatureRequest), myVotes }
}

export async function fetchCloudFeatureComments(requestId: string): Promise<FeatureComment[]> {
  const { data, error } = await supabase()
    .from('feature_request_comments')
    .select('id, request_id, author_id, body, created_at')
    .eq('request_id', Number(requestId))
    .order('created_at', { ascending: true })
  if (error) fail('Could not load comments')
  return (data as CommentRow[]).map(rowToComment)
}

export async function insertCloudFeatureRequest(input: { title: string; body: string }): Promise<FeatureRequest> {
  const { data, error } = await supabase().from('feature_requests').insert(input).select(COLUMNS).single()
  if (error) fail('Could not post that request')
  return rowToFeatureRequest(data as RequestRow)
}

export async function updateCloudFeatureRequest(
  id: string,
  patch: Partial<{ title: string; body: string; status: FeatureRequestStatus; status_note: string | null }>,
): Promise<void> {
  const { data, error } = await supabase().from('feature_requests').update(patch).eq('id', Number(id)).select('id')
  if (error || !data?.length) fail('Could not save that change')
}

export async function deleteCloudFeatureRequest(id: string): Promise<void> {
  const { error } = await supabase().from('feature_requests').delete().eq('id', Number(id))
  if (error) fail('Could not delete that request')
}

/** 1 up, -1 down, 0 takes the vote back. Change an existing vote first, else add one (grants allow no upsert). */
export async function setCloudFeatureVote(requestId: string, value: 1 | -1 | 0): Promise<void> {
  const rid = Number(requestId)
  const votes = () => supabase().from('feature_request_votes')
  if (value === 0) {
    const { error } = await votes().delete().eq('request_id', rid)
    if (error) fail('Could not take back your vote')
    return
  }
  const changed = await votes().update({ value }).eq('request_id', rid).select('request_id')
  if (changed.error) fail('Could not save your vote')
  if (changed.data?.length) return
  const { error } = await votes().insert({ request_id: rid, value })
  if (error) fail('Could not save your vote')
}

export async function insertCloudFeatureComment(requestId: string, body: string): Promise<void> {
  const { error } = await supabase().from('feature_request_comments').insert({ request_id: Number(requestId), body })
  if (error) fail('Could not post that comment')
}

export async function deleteCloudFeatureComment(id: string): Promise<void> {
  const { error } = await supabase().from('feature_request_comments').delete().eq('id', Number(id))
  if (error) fail('Could not delete that comment')
}
