// Sends the queued issue emails (private.email_jobs) through Resend.
//
// The database wakes this function with pg_net right after an issue change queues an email,
// and every five minutes to retry. It carries a random token from Supabase Vault in the
// x-worker-token header. The function does nothing with the request except hand that token to
// email_jobs_claim, which checks it: a caller without the token gets nothing and sends nothing.
// Deployed with verify_jwt off for that reason (the database has no user token to send).
//
// Secrets (Supabase > Edge Functions > Secrets): RESEND_API_KEY, a Resend key with sending
// access to the mail.divprojecthub.com domain only. EMAIL_FROM is optional.
// The emails/ folder is a copy of src/emails, written by npm run emails:build.
//
// Digest mode: once an hour pg_cron (private.digest_hourly) wakes this function with
// {"digest": true} when someone's morning digest is due. digest_claim hands out each due person's
// unread notifications, and checks the same allowlist and settings as every issue email.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { projectIdInPath, renderDigest, withProjectNumbers, type DigestJob } from './emails/digest.ts'
import { renderEmailJob, withProjectNumber, type EmailJob, type ProjectNumbers } from './emails/jobs.ts'

const FROM = Deno.env.get('EMAIL_FROM') ?? 'Diversified Project Hub <hub@mail.divprojecthub.com>'
const RESEND_URL = 'https://api.resend.com/emails'
// Resend allows a few requests a second; stay under it
const GAP_MS = 600

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' })
  const token = req.headers.get('x-worker-token') ?? ''
  if (token.length < 32 || token.length > 200) return json(401, { error: 'Not allowed' })

  const resendKey = Deno.env.get('RESEND_API_KEY')
  // Without the key, leave everything queued: it goes out once the key is set
  if (!resendKey) return json(503, { error: 'RESEND_API_KEY is not set' })

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const body = await req.json().catch(() => ({}))
  if (body && body.digest === true) return sendDigests(db, token, resendKey)

  const { data: jobs, error } = await db.rpc('email_jobs_claim', { worker_token: token, max_jobs: 20 })
  if (error) return json(error.code === '42501' ? 401 : 500, { error: error.code === '42501' ? 'Not allowed' : 'Could not read the queue' })

  const results: { id: number; ok: boolean; providerId?: string; error?: string }[] = []
  const claimed = (jobs ?? []) as EmailJob[]
  const numbers = await projectNumbers(db, claimed.map((j) => j?.issue?.projectId))
  for (const [n, job] of claimed.entries()) {
    if (n > 0) await sleep(GAP_MS)
    const email = renderEmailJob(withProjectNumber(job, numbers))
    if (!email) {
      results.push({ id: job.id, ok: false, error: 'could not build the email' })
      continue
    }
    try {
      const res = await fetch(RESEND_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
          // A retry of the same job never sends a second copy
          'Idempotency-Key': `issue-email-${job.id}`,
        },
        body: JSON.stringify({ from: FROM, to: [email.to], subject: email.subject, html: email.html, text: email.text, tags: [{ name: 'kind', value: job.kind }] }),
      })
      const body = await res.json().catch(() => ({}))
      results.push(res.ok ? { id: job.id, ok: true, providerId: String(body.id ?? '') } : { id: job.id, ok: false, error: `Resend ${res.status}: ${String(body.message ?? '').slice(0, 300)}` })
    } catch (e) {
      results.push({ id: job.id, ok: false, error: `network: ${String(e).slice(0, 300)}` })
    }
  }
  if (results.length) {
    const { error: doneError } = await db.rpc('email_jobs_done', { worker_token: token, results })
    if (doneError) return json(500, { error: 'Sent, but could not record it' })
  }
  return json(200, { sent: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length })
})

async function sendDigests(db: SupabaseClient, token: string, resendKey: string): Promise<Response> {
  const { data: digests, error } = await db.rpc('digest_claim', { worker_token: token, max_digests: 20 })
  if (error) return json(error.code === '42501' ? 401 : 500, { error: error.code === '42501' ? 'Not allowed' : 'Could not read the digests' })

  const results: { id: number; ok: boolean; providerId?: string; error?: string }[] = []
  const claimed = (digests ?? []) as DigestJob[]
  const numbers = await projectNumbers(db, claimed.flatMap((d) => (d?.items ?? []).map((i) => projectIdInPath(i.link))))
  for (const [n, digest] of claimed.entries()) {
    if (n > 0) await sleep(GAP_MS)
    const email = renderDigest(withProjectNumbers(digest, numbers))
    if (!email) {
      results.push({ id: digest.id, ok: false, error: 'could not build the email' })
      continue
    }
    try {
      const res = await fetch(RESEND_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': `digest-${digest.id}`,
        },
        body: JSON.stringify({ from: FROM, to: [email.to], subject: email.subject, html: email.html, text: email.text, tags: [{ name: 'kind', value: 'digest' }] }),
      })
      const body = await res.json().catch(() => ({}))
      results.push(res.ok ? { id: digest.id, ok: true, providerId: String(body.id ?? '') } : { id: digest.id, ok: false, error: `Resend ${res.status}` })
    } catch (e) {
      results.push({ id: digest.id, ok: false, error: `network: ${String(e).slice(0, 300)}` })
    }
  }
  if (results.length) {
    const { error: doneError } = await db.rpc('digest_done', { worker_token: token, results })
    if (doneError) return json(500, { error: 'Sent, but could not record it' })
  }
  return json(200, { digests: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length })
}

/**
 * D365 numbers for the projects in this batch, so links read /projects/HOWATLAN-0017325.
 * A failed lookup only means the links keep the id, which the app redirects.
 */
async function projectNumbers(db: SupabaseClient, ids: (string | null | undefined)[]): Promise<ProjectNumbers> {
  const unique = [...new Set(ids.filter((x): x is string => !!x))]
  if (!unique.length) return {}
  const { data, error } = await db.from('projects').select('id, number').in('id', unique)
  if (error || !data) return {}
  return Object.fromEntries((data as { id: string; number: string | null }[]).filter((r) => r.number).map((r) => [r.id, r.number as string]))
}
