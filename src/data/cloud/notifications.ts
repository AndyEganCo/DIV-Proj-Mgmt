import type { Notification, NotificationEvent } from '../types'
import { supabase } from './sync'
import { issuesPathToTasks } from '@/lib/taskPaths'

/**
 * A person's notifications on the beta (public.notifications). Server triggers add them; row level
 * security lets each person read only their own and change only read_at. Not part of the store
 * sync: the bell and the notifications page read them straight from here.
 */

export interface NotificationRow {
  id: number
  kind: string
  title: string
  body: string
  detail: string | null
  context: string | null
  link: string
  project_id: string | null
  read_at: string | null
  created_at: string
}

/** Server kinds to the app's event names, which pick the icon and label. */
export const KIND_EVENT: Record<string, NotificationEvent> = {
  created: 'issue.created',
  assigned: 'issue.assigned',
  mentioned: 'issue.mentioned',
  replied: 'issue.replied',
  commented: 'issue.commented',
  status: 'issue.changed',
  closed: 'issue.closed',
  booked: 'assignment.booked',
  booking_changed: 'assignment.changed',
  booking_removed: 'assignment.removed',
  request_approved: 'request.approved',
  request_declined: 'request.declined',
  move_approved: 'request.approved',
  move_declined: 'request.declined',
  checklist_problem: 'checklist.failed',
  checklist_signed: 'checklist.signedOff',
  portal_message: 'portal.message',
  status_report: 'statusReport.published',
  feature_status: 'feature.status',
  feature_comment: 'feature.commented',
  minutes: 'minutes.published',
  rfi_sent: 'rfi.sent',
  rfi_answered: 'rfi.answered',
  rfi_closed: 'rfi.closed',
}

export function rowToNotification(r: NotificationRow, userId: string): Notification {
  return {
    id: String(r.id),
    userId,
    event: KIND_EVENT[r.kind] ?? 'issue.changed',
    title: r.title,
    body: r.body,
    detail: r.detail ?? undefined,
    context: r.context ?? undefined,
    // Notices from before the rename to Tasks link to /issues/
    link: issuesPathToTasks(r.link),
    projectId: r.project_id,
    read: !!r.read_at,
    createdAt: r.created_at,
  }
}

const COLUMNS = 'id, kind, title, body, detail, context, link, project_id, read_at, created_at'

/** The newest 200, newest first. */
export async function fetchCloudNotifications(userId: string): Promise<Notification[]> {
  const { data, error } = await supabase().from('notifications').select(COLUMNS).order('created_at', { ascending: false }).limit(200)
  if (error) throw new Error('Could not load your notifications')
  return (data as NotificationRow[]).map((r) => rowToNotification(r, userId))
}

export async function markCloudNotificationsRead(filter: { id?: string; issueId?: string } = {}): Promise<void> {
  let q = supabase().from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null)
  if (filter.id) q = q.eq('id', Number(filter.id))
  if (filter.issueId) q = q.eq('issue_id', filter.issueId)
  const { error } = await q
  if (error) throw new Error('Could not mark that read')
}
