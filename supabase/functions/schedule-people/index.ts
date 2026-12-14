// Adds Diversified people to the team schedule, and turns their sign in on or off.
//
// Only an admin may call it: the caller's own token is checked, then their profile's app_role.
// People added here get an Auth account that cannot sign in (banned) until an admin turns sign
// in on, so nobody gets an email and nobody gets access by being put on the schedule.
// The service role key stays on the server; the browser only sends its own session token.
// Deployed with verify_jwt off: the gateway check would block the browser's CORS preflight, and
// the function verifies the token itself with the Auth server before doing anything.
import { createClient } from 'npm:@supabase/supabase-js@2'

const ALLOWED_ORIGINS = new Set(['https://beta.divprojmgmt.com', 'http://localhost:5173'])
const STAFF_DOMAIN = '@onediversified.com'
// About a hundred years: "no sign in" until an admin turns it on
const NO_SIGN_IN = '876000h'
const HOLIDAY_SETS = new Set(['US', 'IN'])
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
  const { data: me } = await admin.from('profiles').select('app_role').eq('id', caller.user.id).single()
  if (me?.app_role !== 'admin') return reply(403, { error: 'Only an admin can do this' })

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return reply(400, { error: 'Bad request' })
  }

  if (body.action === 'add') {
    const email = text(body.email, 254).toLowerCase()
    const name = text(body.name, 120)
    const title = text(body.title, 120)
    const teamId = text(body.teamId, 64) || null
    const holidaySet = HOLIDAY_SETS.has(String(body.holidaySet)) ? String(body.holidaySet) : 'US'
    const region = REGIONS.has(String(body.region)) ? String(body.region) : holidaySet === 'IN' ? 'GCC India' : 'Faith & Performance'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !email.endsWith(STAFF_DOMAIN)) return reply(400, { error: `Use a ${STAFF_DOMAIN} email` })
    if (!name) return reply(400, { error: 'Enter a name' })
    if (teamId) {
      const { data: team } = await admin.from('teams').select('id').eq('id', teamId).maybeSingle()
      if (!team) return reply(400, { error: 'That team does not exist' })
    }
    const { data: created, error } = await admin.auth.admin.createUser({ email, email_confirm: true, ban_duration: NO_SIGN_IN })
    if (error || !created.user) {
      const taken = /already|exists|registered/i.test(error?.message ?? '')
      return reply(taken ? 409 : 500, { error: taken ? 'That person is already on the schedule' : 'Could not add that person' })
    }
    const id = created.user.id
    // The auth trigger made the profile; fill in what the admin entered
    const { data: profile } = await admin.from('profiles').select('data').eq('id', id).single()
    const data = { ...(profile?.data ?? {}), name, title, teamId, holidaySet, region, signInOff: true }
    const { error: saveError } = await admin.from('profiles').update({ data }).eq('id', id)
    if (saveError) return reply(500, { error: 'Added, but could not save their details' })
    return reply(200, { id, email, data })
  }

  if (body.action === 'signIn') {
    const userId = text(body.userId, 64)
    const on = body.on === true
    if (!/^[0-9a-f-]{36}$/i.test(userId)) return reply(400, { error: 'Bad request' })
    if (userId === caller.user.id) return reply(400, { error: 'You cannot change your own sign in' })
    const { data: profile } = await admin.from('profiles').select('email, data').eq('id', userId).single()
    if (!profile) return reply(404, { error: 'Person not found' })
    if (on && !String(profile.email).endsWith(STAFF_DOMAIN)) return reply(400, { error: `Only ${STAFF_DOMAIN} people can sign in this way` })
    const { error } = await admin.auth.admin.updateUserById(userId, { ban_duration: on ? 'none' : NO_SIGN_IN })
    if (error) return reply(500, { error: 'Could not change sign in' })
    // A banned account cannot refresh its session, so turning sign in off locks them out within
    // the access token's lifetime (one hour at most)
    const data = { ...(profile.data ?? {}), signInOff: !on }
    await admin.from('profiles').update({ data }).eq('id', userId)
    return reply(200, { id: userId, data })
  }

  return reply(400, { error: 'Unknown action' })
})
