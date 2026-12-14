import { supabase } from './sync'

/**
 * Profile photos in Supabase Storage: a private bucket, one folder per person. Storage policies
 * let a person write only their own folder (admins any) and let Diversified staff read them.
 * Photos are downloaded with the signed in person's token and shown as blob URLs, so no public
 * or signed link ever exists.
 */
const BUCKET = 'avatars'

export async function uploadAvatar(userId: string, photo: Blob): Promise<string> {
  const path = `${userId}/${Date.now().toString(36)}.jpg`
  const { error } = await supabase().storage.from(BUCKET).upload(path, photo, { contentType: 'image/jpeg', upsert: false })
  if (error) throw new Error(`Photo not saved: ${error.message}`)
  return path
}

export async function downloadAvatar(path: string): Promise<Blob> {
  const { data, error } = await supabase().storage.from(BUCKET).download(path)
  if (error || !data) throw new Error('Photo not found')
  return data
}

export async function removeAvatar(path: string): Promise<void> {
  await supabase().storage.from(BUCKET).remove([path])
}
