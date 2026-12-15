// Adds Diversified people to the team schedule, turns their sign in on or off, and deactivates
// people who leave.
//
// Only an admin may call it: the caller's own token is checked, then their profile's app_role.
// People added here get an Auth account that cannot sign in (banned) until an admin turns sign
// in on, so nobody gets an email and nobody gets access by being put on the schedule.
// The service role key stays on the server; the browser only sends its own session token.
// Deployed with verify_jwt off: the gateway check would block the browser's CORS preflight, and
// the function verifies the token itself with the Auth server before doing anything.
import { createClient } from 'npm:@supabase/supabase-js@2'

const ALLOWED_ORIGINS = new Set([
  'https://beta.divprojecthub.com',
  // Old address, kept until it redirects to the new domain (Dec 15 move)
  'https://beta.divprojmgmt.com',
  'http://localhost:5173',
])
const STAFF_DOMAIN = '@onediversified.com'
// About a hundred years: "no sign in" until an admin turns it on
const NO_SIGN_IN = '876000h'
const HOLIDAY_SETS = new Set(['US', 'IN'])
const MAX_BATCH = 200
const REGIONS = new Set(['Faith & Performance', 'Media & Entertainment', 'Corporate', 'GCC India'])

function cors(origin: string | null): Record<string, string> {
  return origin && ALLOWED_ORIGINS.has(origin)
    ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin' }
    : { Vary: 'Origin' }
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin')
  const headers = { ...cors(origin), 'Content-Type': 'application/json' }
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers })
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) })
  if (req.method !== 'POST') return reply(405, { error: 'Method not allowed' })
  if (origin && !ALLOWED_ORIGINS.has(origin)) return reply(403, { error: 'Not allowed from this site' })

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!token) return reply(401, { error: 'Sign in first' })
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: caller, error: callerError } = await admin.auth.getUser(token)
  if (callerError || !caller.user) return reply(401, { error: 'Sign in first' })
  const { data: me } = await admin.from('profiles').select('app_role, data').eq('id', caller.user.id).single()
  if (me?.app_role !== 'admin' || me?.data?.deactivated === true) return reply(403, { error: 'Only an admin can do this' })

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return reply(400, { error: 'Bad request' })
  }

  // Adds one person with sign in off. Returns their id, or a plain reason they were not added.
  async function addPerson(input: Record<string, unknown>): Promise<{ id: string } | { error: string; status: number }> {
    const email = text(input.email, 254).toLowerCase()
    const name = text(input.name, 120)
    const title = text(input.title, 120)
    const phone = text(input.phone, 40)
    const teamId = text(input.teamId, 64) || null
    const holidaySet = HOLIDAY_SETS.has(String(input.holidaySet)) ? String(input.holidaySet) : 'US'
    const region = REGIONS.has(String(input.region)) ? String(input.region) : holidaySet === 'IN' ? 'GCC India' : 'Faith & Performance'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !email.endsWith(STAFF_DOMAIN)) return { error: `Use a ${STAFF_DOMAIN} email`, status: 400 }
    if (!name) return { error: 'Enter a name', status: 400 }
    if (teamId) {
      const { data: team } = await admin.from('teams').select('id').eq('id', teamId).maybeSingle()
      if (!team) return { error: 'That team does not exist', status: 400 }
    }
    const { data: created, error } = await admin.auth.admin.createUser({ email, email_confirm: true, ban_duration: NO_SIGN_IN })
    if (error || !created.user) {
      const taken = /already|exists|registered/i.test(error?.message ?? '')
      return taken ? { error: 'Already on the schedule', status: 409 } : { error: 'Could not add this person', status: 500 }
    }
    const id = created.user.id
    // The auth trigger made the profile; fill in what the admin entered
    const { data: profile } = await admin.from('profiles').select('data').eq('id', id).single()
    const data = { ...(profile?.data ?? {}), name, title, teamId, holidaySet, region, signInOff: true, ...(phone ? { phone } : {}) }
    const { error: saveError } = await admin.from('profiles').update({ data }).eq('id', id)
    if (saveError) return { error: 'Added, but could not save their details', status: 500 }
    return { id }
  }

  if (body.action === 'add') {
    const r = await addPerson(body)
    return 'id' in r ? reply(200, { id: r.id }) : reply(r.status, { error: r.error })
  }

  if (body.action === 'addMany') {
    const people = Array.isArray(body.people) ? body.people : null
    if (!people || !people.length) return reply(400, { error: 'No people to add' })
    if (people.length > MAX_BATCH) return reply(400, { error: `Add at most ${MAX_BATCH} people at a time` })
    const results: { email: string; id?: string; error?: string }[] = []
    // One at a time: Auth rate limits bursts, and a failure on one row must not stop the rest
    for (const p of people) {
      const input = (p && typeof p === 'object' ? p : {}) as Record<string, unknown>
      const email = text(input.email, 254).toLowerCase()
      const r = await addPerson(input)
      results.push('id' in r ? { email, id: r.id } : { email, error: r.error })
    }
    return reply(200, { results })
  }

  if (body.action === 'signIn') {
    const userId = text(body.userId, 64)
    const on = body.on === true
    if (!/^[0-9a-f-]{36}$/i.test(userId)) return reply(400, { error: 'Bad request' })
    if (userId === caller.user.id) return reply(400, { error: 'You cannot change your own sign in' })
    const { data: profile } = await admin.from('profiles').select('email, data').eq('id', userId).single()
    if (!profile) return reply(404, { error: 'Person not found' })
    if (on && !String(profile.email).endsWith(STAFF_DOMAIN)) return reply(400, { error: `Only ${STAFF_DOMAIN} people can sign in this way` })
    if (on && profile.data?.deactivated === true) return reply(400, { error: 'Reactivate them first' })
    const { error } = await admin.auth.admin.updateUserById(userId, { ban_duration: on ? 'none' : NO_SIGN_IN })
    if (error) return reply(500, { error: 'Could not change sign in' })
    // A banned account cannot refresh its session, so turning sign in off locks them out within
    // the access token's lifetime (one hour at most)
    // changedBy names the admin in the audit log, since this write runs as the service role
    const data = { ...(profile.data ?? {}), signInOff: !on, changedBy: caller.user.id }
    await admin.from('profiles').update({ data }).eq('id', userId)
    return reply(200, { id: userId, data })
  }

  // Someone quit or was let go. Deactivating bans their account (no sign in, no refresh), takes
  // them off the email allowlist and drops admin; the database then refuses them everything
  // (private.is_active). Their history stays. Reactivating clears the flag only: sign in and
  // emails stay off until an admin turns them on again.
  if (body.action === 'deactivate') {
    const userId = text(body.userId, 64)
    const off = body.deactivated === true
    if (!/^[0-9a-f-]{36}$/i.test(userId)) return reply(400, { error: 'Bad request' })
    if (userId === caller.user.id) return reply(400, { error: 'You cannot deactivate yourself' })
    const { data: profile } = await admin.from('profiles').select('data, app_role').eq('id', userId).single()
    if (!profile) return reply(404, { error: 'Person not found' })
    if (off) {
      const { error } = await admin.auth.admin.updateUserById(userId, { ban_duration: NO_SIGN_IN })
      if (error) return reply(500, { error: 'Could not stop their sign in' })
      await admin.from('email_allowed').delete().eq('user_id', userId)
    }
    const data = { ...(profile.data ?? {}), deactivated: off, changedBy: caller.user.id, ...(off ? { signInOff: true, deactivatedAt: new Date().toISOString() } : {}) }
    if (!off) delete (data as Record<string, unknown>).deactivatedAt
    const { error: saveError } = await admin
      .from('profiles')
      .update({ data, ...(off ? { app_role: 'member' } : {}) })
      .eq('id', userId)
    if (saveError) return reply(500, { error: 'Could not save' })
    return reply(200, { id: userId, data })
  }

  // People with no email yet (from a schedule import). Their account has no email and sign in
  // off, so nothing can be sent to them. The database functions run only for the service role.
  if (body.action === 'addNoEmail') {
    const people = Array.isArray(body.people) ? body.people : null
    if (!people || !people.length) return reply(400, { error: 'No people to add' })
    if (people.length > MAX_BATCH) return reply(400, { error: `Add at most ${MAX_BATCH} people at a time` })
    const results: { name: string; id?: string; error?: string }[] = []
    for (const p of people) {
      const input = (p && typeof p === 'object' ? p : {}) as Record<string, unknown>
      const name = text(input.name, 120)
      if (!name) {
        results.push({ name, error: 'Enter a name' })
        continue
      }
      const holidaySet = HOLIDAY_SETS.has(String(input.holidaySet)) ? String(input.holidaySet) : 'US'
      const { data: id, error } = await admin.rpc('add_person_without_email', { p_name: name })
      if (error || typeof id !== 'string') {
        results.push({ name, error: 'Could not add this person' })
        continue
      }
      const { data: profile } = await admin.from('profiles').select('data').eq('id', id).single()
      const region = holidaySet === 'IN' ? 'GCC India' : 'Faith & Performance'
      await admin.from('profiles').update({ data: { ...(profile?.data ?? {}), name, holidaySet, region, signInOff: true } }).eq('id', id)
      results.push({ name, id })
    }
    return reply(200, { results })
  }

  // Gives a person who has no email their Diversified email. Sign in stays off and no email is sent.
  if (body.action === 'setEmail') {
    const userId = text(body.userId, 64)
    const email = text(body.email, 254).toLowerCase()
    if (!/^[0-9a-f-]{36}$/i.test(userId)) return reply(400, { error: 'Bad request' })
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !email.endsWith(STAFF_DOMAIN)) return reply(400, { error: `Use a ${STAFF_DOMAIN} email` })
    const { error } = await admin.rpc('set_person_email', { p_id: userId, p_email: email })
    if (error) {
      const m = error.message ?? ''
      const reason = /already has an email/.test(m) ? 'This person already has an email' : /already has that email/.test(m) ? 'Someone already has that email' : 'Could not save the email'
      return reply(400, { error: reason })
    }
    return reply(200, { id: userId, email })
  }

  return reply(400, { error: 'Unknown action' })
})
