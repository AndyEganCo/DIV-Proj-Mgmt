// Gives and takes away client portal access for people outside Diversified (clients and invited
// contractors), and sends the invite email.
//
// Who may call it: active Diversified staff who can edit the project (the project team, admins and
// leads). The function asks the database with the caller's own token (public.portal_can_manage),
// so row level security rules decide, not this code. The service role key stays on the server.
//
// A staff member pressing Invite is the approval (Andy, Dec 15: no list to keep per client). The
// invite email goes only to the address that staff member typed, never to anyone else, and each
// staff member may invite at most INVITES_PER_DAY new people a day and resend an invite at most
// once every RESEND_GAP_MINUTES. The invite email has no sign in link or code: the person opens
// the hub and asks for a one time code for their own address.
//
// Deployed with verify_jwt off: the gateway check would block the browser's CORS preflight, and
// the function verifies the token itself with the Auth server before doing anything.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { portalInviteEmail } from './emails/portal.ts'

const ALLOWED_ORIGINS = new Set([
  'https://beta.divprojecthub.com',
  // Old address, kept until it redirects to the new domain (Dec 15 move)
  'https://beta.divprojmgmt.com',
  'http://localhost:5173',
])
const FROM = Deno.env.get('EMAIL_FROM') ?? 'Diversified Project Hub <hub@mail.divprojecthub.com>'
// About a hundred years: no sign in once someone has no portal access left
const NO_SIGN_IN = '876000h'
const AUDIENCES = new Set(['client', 'contractor'])

function cors(origin: string | null): Record<string, string> {
  return origin && ALLOWED_ORIGINS.has(origin)
    ? {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        Vary: 'Origin',
      }
    : { Vary: 'Origin' }
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '')
function isStaffEmail(email: string): boolean {
  const domain = (email.split('@').pop() ?? '').toLowerCase()
  return domain === 'onediversified.com' || domain.endsWith('.onediversified.com')
}
const INVITES_PER_DAY = 25
const RESEND_GAP_MINUTES = 10

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin')
  const headers = { ...cors(origin), 'Content-Type': 'application/json' }
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers })
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) })
  if (req.method !== 'POST') return reply(405, { error: 'Method not allowed' })
  if (origin && !ALLOWED_ORIGINS.has(origin)) return reply(403, { error: 'Not allowed from this site' })

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!token) return reply(401, { error: 'Sign in first' })
  const url = Deno.env.get('SUPABASE_URL')!
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: caller, error: callerError } = await admin.auth.getUser(token)
  if (callerError || !caller.user) return reply(401, { error: 'Sign in first' })
  const callerId = caller.user.id

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return reply(400, { error: 'Bad request' })
  }
  const action = String(body.action ?? '')
  const projectId = text(body.projectId, 64)
  if (!projectId) return reply(400, { error: 'Pick a project' })

  // The database decides who manages access, as the caller (RLS and private.can_edit)
  const asCaller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  })
  const { data: canManage, error: manageError } = await asCaller.rpc('portal_can_manage', { pid: projectId })
  if (manageError || canManage !== true)
    return reply(403, {
      error: 'Only the project team and leads can give portal access',
    })

  const { data: project } = await admin.from('projects').select('id, number, data').eq('id', projectId).maybeSingle()
  if (!project) return reply(404, { error: 'That project does not exist' })
  const projectLabel = [project.number, project.data?.name].filter(Boolean).join(' ')
  const { data: me } = await admin.from('profiles').select('data').eq('id', callerId).single()
  const inviter = text(me?.data?.name, 120) || 'Your Diversified team'

  async function sendInvite(email: string, audience: 'client' | 'contractor', note: string): Promise<boolean> {
    const key = Deno.env.get('RESEND_API_KEY')
    if (!key) return false
    const e = portalInviteEmail({
      inviter,
      projectLabel,
      audience,
      email,
      note: note || null,
    })
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: FROM,
        to: [email],
        subject: e.subject,
        html: e.html,
        text: e.text,
        tags: [{ name: 'kind', value: 'portal_invite' }],
      }),
    })
    return res.ok
  }

  async function membership(userId: string) {
    const { data } = await admin.from('portal_members').select('id, audience, data').eq('project_id', projectId).eq('user_id', userId).maybeSingle()
    return data
  }

  if (action === 'invite') {
    const email = text(body.email, 254).toLowerCase()
    const name = text(body.name, 120)
    const company = text(body.company, 120)
    const note = text(body.note, 1000)
    const audience = String(body.audience ?? '')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply(400, { error: 'Enter a full email address' })
    if (isStaffEmail(email))
      return reply(400, {
        error: 'Diversified people join the project team, not the portal',
      })
    if (!AUDIENCES.has(audience)) return reply(400, { error: 'Pick client or contractor' })
    if (!name) return reply(400, { error: 'Enter their name' })
    if (!company) return reply(400, { error: 'Enter their company' })
    // At most INVITES_PER_DAY new people a day per staff member, so a stolen session cannot mail
    // a long list of addresses
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    const { count: recent } = await admin
      .from('portal_members')
      .select('id', { count: 'exact', head: true })
      .eq('created_by', callerId)
      .gte('created_at', since)
    if ((recent ?? 0) >= INVITES_PER_DAY)
      return reply(429, {
        error: `You have invited ${INVITES_PER_DAY} people today. Try again tomorrow, or ask an admin.`,
      })

    let userId: string
    const { data: existing } = await admin.from('profiles').select('id, app_role, data').eq('email', email).maybeSingle()
    if (existing) {
      if (existing.app_role === 'admin')
        return reply(400, {
          error: 'Diversified people join the project team, not the portal',
        })
      if (existing.data?.deactivated === true)
        return reply(403, {
          error: 'An admin turned this person off. Ask an admin to turn them back on.',
        })
      userId = existing.id
      // They may have had their last access taken away (and sign in turned off) before
      const { error } = await admin.auth.admin.updateUserById(userId, {
        ban_duration: 'none',
      })
      if (error) return reply(500, { error: 'Could not turn their sign in on' })
    } else {
      const { data: created, error } = await admin.auth.admin.createUser({
        email,
        email_confirm: true,
      })
      if (error || !created.user) return reply(500, { error: 'Could not add this person' })
      userId = created.user.id
      const { data: profile } = await admin.from('profiles').select('data').eq('id', userId).single()
      const data = {
        ...(profile?.data ?? {}),
        name,
        title: company,
        orgId: null,
        outside: true,
      }
      const { error: saveError } = await admin.from('profiles').update({ data }).eq('id', userId)
      if (saveError) return reply(500, { error: 'Added, but could not save their name' })
    }

    const had = await membership(userId)
    const row = {
      id: `${projectId}|${userId}`,
      project_id: projectId,
      user_id: userId,
      audience,
      data: { ...(had?.data ?? {}), company, changedBy: callerId },
      ...(had ? {} : { created_by: callerId }),
    }
    const { error: saveError } = await admin.from('portal_members').upsert(row, { onConflict: 'id' })
    if (saveError) return reply(500, { error: 'Could not give access' })

    const emailed = await sendInvite(email, audience as 'client' | 'contractor', note)
    if (emailed)
      await admin
        .from('portal_members')
        .update({
          data: { ...row.data, lastEmailAt: new Date().toISOString() },
        })
        .eq('id', row.id)
    return reply(200, { userId, emailed, already: !!had })
  }

  if (action === 'resend') {
    const userId = text(body.userId, 64)
    const had = await membership(userId)
    if (!had) return reply(404, { error: 'This person has no access to the project' })
    const { data: person } = await admin.from('profiles').select('email').eq('id', userId).single()
    const email = String(person?.email ?? '')
    if (!email) return reply(404, { error: 'This person has no email address' })
    const last = Date.parse(String(had.data?.lastEmailAt ?? ''))
    if (Number.isFinite(last) && Date.now() - last < RESEND_GAP_MINUTES * 60 * 1000)
      return reply(429, {
        error: `The invite went out a few minutes ago. You can send it again after ${RESEND_GAP_MINUTES} minutes.`,
      })
    const emailed = await sendInvite(email, had.audience, '')
    if (!emailed)
      return reply(502, {
        error: 'The email did not go out. Try again in a minute.',
      })
    await admin
      .from('portal_members')
      .update({
        data: {
          ...had.data,
          lastEmailAt: new Date().toISOString(),
          changedBy: callerId,
        },
      })
      .eq('id', had.id)
    return reply(200, { emailed })
  }

  if (action === 'remove') {
    const userId = text(body.userId, 64)
    const had = await membership(userId)
    if (!had) return reply(200, { removed: false })
    // The audit log names who removed it
    await admin
      .from('portal_members')
      .update({ data: { ...had.data, changedBy: callerId } })
      .eq('id', had.id)
    const { error } = await admin.from('portal_members').delete().eq('id', had.id)
    if (error) return reply(500, { error: 'Could not take access away' })
    // No access left anywhere: turn their sign in off too
    const { count } = await admin.from('portal_members').select('id', { count: 'exact', head: true }).eq('user_id', userId)
    let signInOff = false
    if (!count) {
      const { data: person } = await admin.from('profiles').select('email, app_role').eq('id', userId).single()
      if (person && person.app_role !== 'admin' && !isStaffEmail(String(person.email ?? ''))) {
        await admin.auth.admin.updateUserById(userId, {
          ban_duration: NO_SIGN_IN,
        })
        signInOff = true
      }
    }
    return reply(200, { removed: true, signInOff })
  }

  return reply(400, { error: 'Unknown action' })
})
