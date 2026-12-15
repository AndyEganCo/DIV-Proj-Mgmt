// Files vendor emails that Diversified staff forward to projects@divprojecthub.com under the
// project named in the subject (HOWATLAN-0020648).
//
// Resend receives the mail (MX on divprojecthub.com, and on the old divprojmgmt.com while it winds down) and posts an email.received webhook here.
// Deployed with verify_jwt off because Resend has no Supabase token; the Svix signature on every
// request is checked instead, with the webhook's signing secret, and requests older than five
// minutes are refused so a captured request cannot be replayed.
//
// Only active Diversified staff can file email: the From address must be a profile with an
// @onediversified.com address that is not deactivated, and Resend must report DMARC pass for it
// (so a forged From is refused). Anything else is dropped and nothing is stored.
//
// An email with a project number we know goes under that project (public.project_emails, read by
// anyone who can see the project). One with no number, or a number we do not know, goes to the
// admin inbox (project_id null, admins only) to file by hand. Attachments go to the private
// Storage bucket project-emails under the email's id. Tracking and PO numbers found in the text
// are stored with the email; the app offers them as one click suggestions. Nothing changes a PO
// until a person clicks.
//
// Secrets (Supabase > Edge Functions > Secrets):
//   RESEND_INBOUND_SECRET   the receiving webhook's signing secret (whsec_...)
//   RESEND_INBOUND_API_KEY  a Resend API key that can read received emails
//   INBOUND_ADDRESS         optional, comma separated, default projects@divprojecthub.com,projects@divprojmgmt.com
import { createClient } from 'npm:@supabase/supabase-js@2'
import { bareAddress, htmlToText, poNumbersIn, projectNumberIn, safeFileName, surePoNumbers, trackingNumbersIn, vendorIn } from './extract.ts'

const API = 'https://api.resend.com'
const MAX_BODY = 1_000_000
const MAX_TEXT = 100_000
const MAX_ATTACHMENTS = 20
const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024
const TOLERANCE_S = 5 * 60

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

function bytesToB64(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s)
}

function sameString(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/** Svix signature check, as Resend signs webhooks. */
async function verify(secret: string, headers: Headers, body: string): Promise<boolean> {
  const id = headers.get('svix-id') ?? ''
  const ts = headers.get('svix-timestamp') ?? ''
  const sigs = headers.get('svix-signature') ?? ''
  if (!id || !/^\d{1,12}$/.test(ts) || !sigs) return false
  if (Math.abs(Date.now() / 1000 - Number(ts)) > TOLERANCE_S) return false
  const key = await crypto.subtle.importKey('raw', b64ToBytes(secret.replace(/^whsec_/, '')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${ts}.${body}`)))
  const expected = bytesToB64(mac)
  return sigs.split(' ').some((s) => {
    const [version, sig] = s.split(',')
    return version === 'v1' && !!sig && sameString(sig, expected)
  })
}

async function resend<T>(path: string, key: string): Promise<T> {
  const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${key}` } })
  if (!res.ok) throw new Error(`Resend ${path} answered ${res.status}`)
  return (await res.json()) as T
}

interface ReceivedEmail {
  id: string
  from: string
  to: string[]
  subject: string | null
  text: string | null
  html: string | null
  created_at: string
  headers?: Record<string, string>
  authentication?: { spf?: string; dkim?: string; dmarc?: string }
}

interface AttachmentInfo {
  id: string
  filename: string | null
  size: number
  content_type: string | null
  content_disposition: string | null
  download_url: string
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' })
  const secret = Deno.env.get('RESEND_INBOUND_SECRET')
  const apiKey = Deno.env.get('RESEND_INBOUND_API_KEY')
  if (!secret || !apiKey) return json(503, { error: 'Inbound email is not set up' })
  // INBOUND_ADDRESS may list several addresses, comma separated. The old address keeps working
  // during the move to divprojecthub.com.
  const inboxes = (Deno.env.get('INBOUND_ADDRESS') ?? 'projects@divprojecthub.com,projects@divprojmgmt.com')
    .toLowerCase()
    .split(',')
    .map((a) => a.trim())
    .filter(Boolean)

  const body = await req.text()
  if (body.length > MAX_BODY) return json(413, { error: 'Too large' })
  if (!(await verify(secret, req.headers, body))) return json(401, { error: 'Not allowed' })

  let event: { type?: string; data?: { email_id?: string; to?: string[] } }
  try {
    event = JSON.parse(body)
  } catch {
    return json(400, { error: 'Bad request' })
  }
  // Signed by Resend but not for us: answer 200 so it is not retried
  if (event.type !== 'email.received' || typeof event.data?.email_id !== 'string') return json(200, { skipped: 'not an email' })
  const emailId = event.data.email_id
  if (!/^[A-Za-z0-9-]{1,100}$/.test(emailId)) return json(400, { error: 'Bad request' })

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  // Resend retries a webhook it thinks failed: file each email once
  const { data: seen } = await db.from('project_emails').select('id').eq('provider_id', emailId).maybeSingle()
  if (seen) return json(200, { skipped: 'already filed' })

  let email: ReceivedEmail
  try {
    email = await resend<ReceivedEmail>(`/emails/receiving/${emailId}`, apiKey)
  } catch (e) {
    console.error(String(e))
    return json(502, { error: 'Could not read the email' })
  }

  const to = (email.to ?? []).map(bareAddress)
  if (!inboxes.some((a) => to.includes(a))) return json(200, { skipped: 'not for the projects inbox' })

  // Only active Diversified staff, and only when DMARC says the From address is real
  const from = bareAddress(email.from ?? '')
  if (!from.endsWith('@onediversified.com')) return json(200, { skipped: 'sender is not Diversified staff' })
  if (email.authentication?.dmarc !== 'pass') return json(200, { skipped: 'sender failed DMARC' })
  const { data: sender } = await db.from('profiles').select('id, email, data').ilike('email', from).maybeSingle()
  if (!sender || sender.data?.deactivated === true || String(sender.email).toLowerCase() !== from) return json(200, { skipped: 'sender is not an active hub user' })

  const subject = (email.subject ?? '').slice(0, 500)
  const text = (email.text?.trim() ? email.text : email.html ? htmlToText(email.html) : '').slice(0, MAX_TEXT)
  const ref = projectNumberIn(subject)
  let projectId: string | null = null
  if (ref) {
    const { data: project } = await db.from('projects').select('id').eq('number', ref).maybeSingle()
    projectId = project?.id ?? null
  }
  const found = { tracking: trackingNumbersIn(`${subject}\n${text}`), poNumbers: poNumbersIn(`${subject}\n${text}`) }

  const { data: row, error } = await db
    .from('project_emails')
    .insert({
      provider_id: emailId,
      project_id: projectId,
      project_ref: ref,
      sender_id: sender.id,
      from_address: from,
      from_name: (sender.data?.name as string | undefined) ?? from,
      subject,
      body_text: text,
      received_at: email.created_at ?? new Date().toISOString(),
      found,
    })
    .select('id')
    .single()
  if (error || !row) {
    // A retry racing the first delivery hits the unique provider_id: that one already filed it
    if (error?.code === '23505') return json(200, { skipped: 'already filed' })
    console.error(error?.message)
    return json(500, { error: 'Could not file the email' })
  }

  // Attachments: copied into private Storage, signature logos and other tiny inline images skipped
  const saved: { name: string; path: string; size: number; type: string }[] = []
  try {
    const list = await resend<{ data: AttachmentInfo[] }>(`/emails/receiving/${emailId}/attachments`, apiKey)
    for (const a of (list.data ?? []).slice(0, MAX_ATTACHMENTS)) {
      if (a.size > MAX_ATTACHMENT_BYTES) continue
      if (a.content_disposition === 'inline' && (a.content_type ?? '').startsWith('image/') && a.size < 50_000) continue
      // The same signature logo turns up once per message in a forwarded chain: keep one
      if ((a.content_type ?? '').startsWith('image/') && saved.some((x) => x.size === a.size && x.type === a.content_type)) continue
      const res = await fetch(a.download_url)
      if (!res.ok) continue
      const bytes = new Uint8Array(await res.arrayBuffer())
      if (bytes.byteLength > MAX_ATTACHMENT_BYTES) continue
      const name = a.filename || 'attachment'
      const path = `${row.id}/${saved.length + 1}-${safeFileName(name)}`
      const type = a.content_type || 'application/octet-stream'
      const up = await db.storage.from('project-emails').upload(path, bytes, { contentType: type, upsert: false })
      if (up.error) {
        console.error(up.error.message)
        continue
      }
      saved.push({ name: name.slice(0, 200), path, size: bytes.byteLength, type })
    }
  } catch (e) {
    console.error(String(e))
  }
  if (saved.length) await db.from('project_emails').update({ attachments: saved }).eq('id', row.id)

  // Add the PO (written as PO-0012345) and the tracking numbers to the project, as the person who
  // forwarded it, when they can change the project. The database function checks that.
  let auto: unknown = null
  if (projectId) {
    const { data: added, error: autoError } = await db.rpc('email_auto_file', {
      p_email: row.id,
      p_po_numbers: surePoNumbers(`${subject}\n${text}`),
      p_vendor: vendorIn(text),
    })
    if (autoError) console.error(autoError.message)
    auto = added
  }

  return json(200, { filed: projectId ? 'project' : 'admin inbox', attachments: saved.length, auto })
})
