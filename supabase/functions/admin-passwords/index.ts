// Lets an admin set a Diversified person's password, while sign in emails are blocked by mail
// filters. Only an admin may call it: the caller's token is checked with the Auth server, then
// their profile's app_role. It never turns sign in on: a person with sign in off stays locked
// out. Your own password is changed in the app (Change password), not here.
// The service role key stays on the server; the browser only sends its own session token.
// Deployed with verify_jwt off for the same reason as schedule-people: the gateway check blocks
// the CORS preflight, and this function verifies the token itself before doing anything.
import { createClient } from 'npm:@supabase/supabase-js@2'

const ALLOWED_ORIGINS = new Set([
  'https://beta.divprojecthub.com',
  // Old address, kept until it redirects to the new domain (Dec 15 move)
  'https://beta.divprojmgmt.com',
  'http://localhost:5173',
])
const STAFF_DOMAIN = '@onediversified.com'
const COMMON = ['password', 'welcome', 'diversified', 'qwerty', '123456', 'letmein', 'projecthub', 'changeme']

function cors(origin: string | null): Record<string, string> {
  return origin && ALLOWED_ORIGINS.has(origin)
    ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin' }
    : { Vary: 'Origin' }
}

/** Same rules as src/lib/password.ts */
function passwordProblem(password: string, email: string): string | null {
  if (password.length < 12) return 'Use at least 12 characters.'
  if (new TextEncoder().encode(password).length > 72) return 'Use at most 72 characters.'
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password) || !/[^A-Za-z0-9\s]/.test(password))
    return 'Use lowercase and uppercase letters, a number and a symbol such as ! or #.'
  const lower = password.toLowerCase()
  const local = email.split('@')[0]?.toLowerCase() ?? ''
  if (local.length >= 3 && lower.includes(local)) return 'Leave their email name out of the password.'
  if (COMMON.some((w) => lower.includes(w))) return 'Avoid common words such as password or diversified.'
  return null
}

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

  if (body.action === 'setPassword') {
    const userId = typeof body.userId === 'string' ? body.userId : ''
    const password = typeof body.password === 'string' ? body.password : ''
    if (!/^[0-9a-f-]{36}$/i.test(userId)) return reply(400, { error: 'Bad request' })
    if (userId === caller.user.id) return reply(400, { error: 'Change your own password from your account menu' })
    const { data: profile } = await admin.from('profiles').select('email').eq('id', userId).single()
    if (!profile) return reply(404, { error: 'Person not found' })
    const email = String(profile.email)
    if (!email.endsWith(STAFF_DOMAIN)) return reply(400, { error: `Only ${STAFF_DOMAIN} people get a password here` })
    const problem = passwordProblem(password, email)
    if (problem) return reply(400, { error: problem })
    const { error } = await admin.auth.admin.updateUserById(userId, { password })
    if (error) {
      const weak = /weak|pwned|leaked|password/i.test(error.message)
      return reply(weak ? 400 : 500, { error: weak ? 'That password is too easy to guess or has shown up in a data breach. Pick another.' : 'Could not set the password' })
    }
    return reply(200, { id: userId })
  }

  return reply(400, { error: 'Unknown action' })
})
