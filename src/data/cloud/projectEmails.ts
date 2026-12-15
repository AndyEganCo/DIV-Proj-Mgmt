import { cloudConfigured, supabase } from './sync'

/**
 * Vendor emails forwarded to projects@divprojecthub.com (public.project_emails). Only the Edge
 * Function inbound-email writes them; row level security decides who reads them. Not part of the
 * store sync: the Shipping tab and the admin inbox read them straight from here.
 */

export interface ProjectEmailRow {
  id: string
  project_id: string | null
  project_ref: string | null
  sender_id: string | null
  from_address: string
  from_name: string
  subject: string
  body_text: string
  received_at: string
  found: { tracking?: { number: string; carrier: string }[]; poNumbers?: string[] }
  attachments: { name: string; path: string; size: number; type: string }[]
  status: 'new' | 'done' | 'dismissed'
  handled_by: string | null
  handled_at: string | null
}

/** Forwarded emails live only in Supabase: none in the demo or a local beta without it. */
export const projectEmailsAvailable = () => cloudConfigured()

const COLUMNS = 'id, project_id, project_ref, sender_id, from_address, from_name, subject, body_text, received_at, found, attachments, status, handled_by, handled_at'

export async function fetchProjectEmails(projectId: string): Promise<ProjectEmailRow[]> {
  const { data, error } = await supabase().from('project_emails').select(COLUMNS).eq('project_id', projectId).order('received_at', { ascending: false }).limit(200)
  if (error) throw new Error(error.message)
  return (data ?? []) as ProjectEmailRow[]
}

/** The admin inbox: emails with no project. Row level security shows it to admins only. */
export async function fetchInboxEmails(): Promise<ProjectEmailRow[]> {
  const { data, error } = await supabase().from('project_emails').select(COLUMNS).is('project_id', null).order('received_at', { ascending: false }).limit(200)
  if (error) throw new Error(error.message)
  return (data ?? []) as ProjectEmailRow[]
}

export async function updateProjectEmail(id: string, patch: { status?: ProjectEmailRow['status']; project_id?: string }): Promise<void> {
  const { error } = await supabase().from('project_emails').update(patch).eq('id', id)
  if (error) throw new Error(error.message)
}

/** A short lived link to one attachment. Storage policies check the reader can see the email. */
export async function projectEmailFileUrl(path: string): Promise<string> {
  const { data, error } = await supabase().storage.from('project-emails').createSignedUrl(path, 300)
  if (error || !data) throw new Error(error?.message ?? 'Could not open the file')
  return data.signedUrl
}
