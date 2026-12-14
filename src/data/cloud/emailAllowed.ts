import { supabase } from './sync'

/**
 * Who may get issue emails at all (public.email_allowed). No row means no issue emails.
 * Admins read, add and remove any row; others see only their own (RLS). Not part of the
 * store sync: the admin area reads and writes it directly.
 */
export async function fetchEmailAllowed(): Promise<string[]> {
  const { data, error } = await supabase().from('email_allowed').select('user_id')
  if (error) throw new Error('Could not load who gets emails')
  return (data as { user_id: string }[]).map((r) => r.user_id)
}

export async function putEmailAllowed(userId: string, on: boolean): Promise<void> {
  const { error } = on
    ? await supabase().from('email_allowed').upsert({ user_id: userId }, { onConflict: 'user_id', ignoreDuplicates: true })
    : await supabase().from('email_allowed').delete().eq('user_id', userId)
  if (error) throw new Error('Could not change who gets emails. Only admins can.')
}
