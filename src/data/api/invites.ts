import { addDays } from 'date-fns'
import { latency, newId, read, write } from '../store'
import type { DemoDatabase, Id, PortalAudience, PortalInvite, PortalInviteStatus, ProjectRole, User } from '../types'
import { notify } from './notify'
import { externalProjectIds, isExternalUser, portalAudience, projectFor, requireClient, requireInternal } from './portal'
import { getCurrentUser, signInAs } from './session'
import { projectRefOf } from '@/lib/projectRef'

/**
 * Portal access for people outside Diversified.
 *
 * In the real product Div staff sign in with Microsoft (Supabase Azure provider,
 * locked to the onediversified.com tenant), so they never get an invite. Owners,
 * owner reps, GCs and contractors come in by invite only: a PM sends an invite
 * from the project, the person opens the link, proves the email with a one time
 * code, and lands in the portal scoped to that project. Returning guests sign in
 * with a fresh code to the same email. Resend sends the emails later; here they
 * land in the outbox.
 */

export const INVITE_DAYS = 14
const STAFF_DOMAIN = /@onediversified\.(com|example)$/i
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Div staff use Microsoft sign in. The demo seed uses .example for the same domain. */
export const isDiversifiedEmail = (email: string) => STAFF_DOMAIN.test(email.trim())

export const inviteLink = (token: string) => `/invite/${token}`

const normal = (email: string) => email.trim().toLowerCase()

function makeToken() {
  return `${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`
}

/** Six digits. The demo shows it on screen in place of reading the email. */
function makeCode() {
  return String(Math.floor(100000 + Math.random() * 900000))
}

/** An invite past its date reads as expired even before a job marks it. */
export function inviteStatus(invite: Pick<PortalInvite, 'status' | 'expiresAt'>, now = new Date().toISOString()): PortalInviteStatus {
  return invite.status === 'pending' && invite.expiresAt < now ? 'expired' : invite.status
}

/** The PM on the project, any project member with the PM role, or an admin may manage portal access. */
export function canManagePortalAccess(db: DemoDatabase, user: Pick<User, 'id' | 'appRole'>, projectId: Id): boolean {
  if (user.appRole === 'admin') return true
  const project = db.projects.find((p) => p.id === projectId)
  if (project?.pmId === user.id) return true
  return db.projectMembers.some((m) => m.projectId === projectId && m.userId === user.id && m.role === 'pm')
}

const roleFor = (audience: PortalAudience): ProjectRole => (audience === 'client' ? 'client' : 'contractor')

function emailOut(db: DemoDatabase, to: string, subject: string, body: string, link: string, event: 'portal.invited' | 'portal.inviteAccepted', at: string) {
  db.outbox.unshift({ id: newId('ob'), channel: 'email', to: [to], subject, body, link, event, createdAt: at })
}

function sendInviteEmail(db: DemoDatabase, invite: PortalInvite, inviter: User, at: string) {
  const projects = invite.projectIds.map((id) => db.projects.find((p) => p.id === id)?.name ?? '').filter(Boolean)
  const what = invite.audience === 'client' ? 'follow progress, answer questions and sign off' : 'see the schedule, your assigned items and the drawings'
  emailOut(
    db,
    invite.email,
    `${inviter.name} invited you to ${projects.join(', ')} on the Diversified portal`,
    `${invite.message ? `${invite.message}\n\n` : ''}Open the link to set up your access. You will get a one time code at this address, no password needed. Use it to ${what}. The link works for ${INVITE_DAYS} days.`,
    inviteLink(invite.token),
    'portal.invited',
    at,
  )
}

/** Find or make the org an invitee joins. Clients join the project's owner org; contractors their own firm. */
function orgFor(db: DemoDatabase, audience: PortalAudience, company: string, projectId: Id): Id {
  if (audience === 'client') return db.projects.find((p) => p.id === projectId)!.clientOrgId
  const name = company.trim()
  const existing = db.organizations.find((o) => o.kind === 'subcontractor' && o.name.toLowerCase() === name.toLowerCase())
  if (existing) return existing.id
  const id = `org-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')}`
  db.organizations.push({ id, name, kind: 'subcontractor' })
  return id
}

export interface InviteInput {
  projectId: Id
  email: string
  name: string
  company: string
  audience: PortalAudience
  message?: string
}

function validate(db: DemoDatabase, input: InviteInput) {
  const email = normal(input.email)
  if (!input.name.trim()) throw new Error('Add their name')
  if (!EMAIL.test(email)) throw new Error('Enter a valid email address')
  if (isDiversifiedEmail(email)) throw new Error('Diversified people sign in with Microsoft. Add them to the project team instead.')
  if (input.audience === 'contractor' && !input.company.trim()) throw new Error('Add the company they work for')
  const user = db.users.find((u) => normal(u.email) === email)
  if (user && externalProjectIds(db, user).has(input.projectId)) throw new Error(`${user.name} already has access to this project`)
  const open = db.portalInvites.find(
    (i) => normal(i.email) === email && i.projectIds.includes(input.projectId) && (i.status === 'pending' || i.status === 'requested') && inviteStatus(i) !== 'expired',
  )
  if (open) throw new Error(open.status === 'requested' ? 'Someone already asked for this person. Approve the request below.' : 'An invite is already out to this address. Resend it instead.')
  return { email, user }
}

/** A PM invites someone outside Div to a project. Queues the invite email to them. */
export async function inviteToPortal(input: InviteInput): Promise<PortalInvite> {
  await latency()
  return write((db) => {
    const me = requireInternal(db)
    if (!canManagePortalAccess(db, me, input.projectId)) throw new Error('Only the PM or an admin can invite people to the portal')
    const { email, user } = validate(db, input)
    const at = new Date().toISOString()
    const invite: PortalInvite = {
      id: newId('inv'),
      token: makeToken(),
      email,
      name: input.name.trim(),
      company: input.company.trim() || (db.organizations.find((o) => o.id === db.projects.find((p) => p.id === input.projectId)?.clientOrgId)?.name ?? ''),
      orgId: user?.orgId ?? null,
      audience: input.audience,
      projectIds: [input.projectId],
      message: input.message?.trim() ?? '',
      invitedById: me.id,
      requestedById: null,
      invitedAt: at,
      expiresAt: addDays(new Date(at), INVITE_DAYS).toISOString(),
      status: 'pending',
      code: null,
      acceptedAt: null,
      userId: null,
    }
    db.portalInvites.push(invite)
    audit(db, invite, me.id, null, 'pending', at)
    sendInviteEmail(db, invite, me, at)
    return { ...invite }
  })
}

function audit(db: DemoDatabase, invite: PortalInvite, actorId: Id, from: string | null, to: string, at: string) {
  invite.projectIds.forEach((projectId) =>
    db.activity.push({ id: newId('a'), entity: 'invite', entityId: invite.id, projectId, actorId, action: 'updated', field: 'portalAccess', oldValue: from, newValue: `${invite.email}: ${to}`, at }),
  )
}

/** A client asks for a colleague to get access. The PM approves it on the project's Client portal tab. */
export async function requestColleagueAccess(projectId: Id, input: { name: string; email: string; note?: string }): Promise<void> {
  await latency()
  write((db) => {
    const me = requireClient(db)
    const project = projectFor(db, me, projectId)
    const full: InviteInput = { projectId, name: input.name, email: input.email, company: '', audience: 'client', message: input.note }
    const { email } = validate(db, full)
    const at = new Date().toISOString()
    const invite: PortalInvite = {
      id: newId('inv'),
      token: makeToken(),
      email,
      name: input.name.trim(),
      company: db.organizations.find((o) => o.id === me.orgId)?.name ?? '',
      orgId: me.orgId,
      audience: 'client',
      projectIds: [projectId],
      message: input.note?.trim() ?? '',
      invitedById: project.pmId,
      requestedById: me.id,
      invitedAt: at,
      expiresAt: addDays(new Date(at), INVITE_DAYS).toISOString(),
      status: 'requested',
      code: null,
      acceptedAt: null,
      userId: null,
    }
    db.portalInvites.push(invite)
    audit(db, invite, me.id, null, 'requested', at)
    notify(db, {
      event: 'portal.inviteRequested',
      recipientIds: [project.pmId],
      actorId: me.id,
      title: `${me.name} asked to add ${invite.name} to the portal`,
      body: `${invite.email}${invite.message ? `. "${invite.message}"` : ''}`,
      link: `/projects/${projectRefOf(projectId)}/client`,
      projectId,
    })
  })
}

function manage(db: DemoDatabase, inviteId: Id) {
  const me = requireInternal(db)
  const invite = db.portalInvites.find((i) => i.id === inviteId)
  if (!invite) throw new Error('Invite not found')
  if (!invite.projectIds.every((p) => canManagePortalAccess(db, me, p))) throw new Error('Only the PM or an admin can change portal access')
  return { me, invite }
}

/** The PM approves a client's request: it becomes a real invite and the email goes out. */
export async function approveInviteRequest(inviteId: Id): Promise<void> {
  await latency()
  write((db) => {
    const { me, invite } = manage(db, inviteId)
    if (invite.status !== 'requested') throw new Error('This request was already handled')
    const at = new Date().toISOString()
    Object.assign(invite, { status: 'pending', invitedById: me.id, invitedAt: at, expiresAt: addDays(new Date(at), INVITE_DAYS).toISOString() })
    audit(db, invite, me.id, 'requested', 'pending', at)
    sendInviteEmail(db, invite, me, at)
  })
}

/** New link and new expiry. The old link stops working. */
export async function resendInvite(inviteId: Id): Promise<void> {
  await latency()
  write((db) => {
    const { me, invite } = manage(db, inviteId)
    const status = inviteStatus(invite)
    if (status !== 'pending' && status !== 'expired') throw new Error('Only an open invite can be sent again')
    const at = new Date().toISOString()
    Object.assign(invite, { status: 'pending', token: makeToken(), code: null, expiresAt: addDays(new Date(at), INVITE_DAYS).toISOString() })
    sendInviteEmail(db, invite, me, at)
  })
}

/** Cancel an open invite or decline a client's request. */
export async function revokeInvite(inviteId: Id): Promise<void> {
  await latency()
  write((db) => {
    const { me, invite } = manage(db, inviteId)
    if (invite.status !== 'pending' && invite.status !== 'requested') throw new Error('Only an open invite can be cancelled')
    const from = invite.status
    invite.status = 'revoked'
    audit(db, invite, me.id, from, 'revoked', new Date().toISOString())
  })
}

/** Take someone outside Div off a project. Their login stays for other projects. */
export async function removePortalAccess(projectId: Id, userId: Id): Promise<void> {
  await latency()
  write((db) => {
    const me = requireInternal(db)
    if (!canManagePortalAccess(db, me, projectId)) throw new Error('Only the PM or an admin can change portal access')
    const user = db.users.find((u) => u.id === userId)
    if (!user || !isExternalUser(user, db)) throw new Error('Only outside people are managed here')
    const before = db.projectMembers.length
    db.projectMembers = db.projectMembers.filter((m) => !(m.projectId === projectId && m.userId === userId && (m.role === 'client' || m.role === 'contractor')))
    if (db.projectMembers.length === before) throw new Error(`${user.name} does not have access to this project`)
    db.activity.push({ id: newId('a'), entity: 'invite', entityId: userId, projectId, actorId: me.id, action: 'updated', field: 'portalAccess', oldValue: `${user.email}: active`, newValue: `${user.email}: removed`, at: new Date().toISOString() })
  })
}

// ---------- Staff view of a project's portal access ----------

export interface AccessPerson {
  userId: Id
  name: string
  email: string
  title: string
  company: string
  audience: PortalAudience
  avatarColor: string
}

export interface AccessInvite {
  id: Id
  name: string
  email: string
  company: string
  audience: PortalAudience
  status: PortalInviteStatus
  invitedByName: string
  requestedByName: string | null
  invitedAt: string
  expiresAt: string
  acceptedAt: string | null
  message: string
  /** Demo only: lets the presenter open the link the email carries */
  link: string
}

export interface ProjectAccess {
  canManage: boolean
  /** Client people and contractors who can sign in to this project */
  people: AccessPerson[]
  invites: AccessInvite[]
  /** Div team: Microsoft sign in, no invite */
  staff: { userId: Id; name: string; role: ProjectRole; email: string; avatarColor: string }[]
}

export function buildProjectAccess(db: DemoDatabase, projectId: Id, me: User): ProjectAccess {
  const org = (id: Id) => db.organizations.find((o) => o.id === id)?.name ?? ''
  const nameOf = (id: Id | null) => (id ? (db.users.find((u) => u.id === id)?.name ?? '') : '')
  const members = db.projectMembers.filter((m) => m.projectId === projectId)
  const people = members
    .filter((m) => m.role === 'client' || m.role === 'contractor')
    .map((m) => db.users.find((u) => u.id === m.userId))
    .filter((u): u is User => !!u)
    .map((u) => ({ userId: u.id, name: u.name, email: u.email, title: u.title, company: org(u.orgId), audience: portalAudience(u, db) ?? 'client', avatarColor: u.avatarColor }))
    .sort((a, b) => a.audience.localeCompare(b.audience) || a.name.localeCompare(b.name))
  const rank: Record<PortalInviteStatus, number> = { requested: 0, pending: 1, expired: 2, accepted: 3, revoked: 4 }
  const invites = db.portalInvites
    .filter((i) => i.projectIds.includes(projectId))
    .map((i) => ({
      id: i.id,
      name: i.name,
      email: i.email,
      company: i.company,
      audience: i.audience,
      status: inviteStatus(i),
      invitedByName: nameOf(i.invitedById),
      requestedByName: i.requestedById ? nameOf(i.requestedById) : null,
      invitedAt: i.invitedAt,
      expiresAt: i.expiresAt,
      acceptedAt: i.acceptedAt,
      message: i.message,
      link: inviteLink(i.token),
    }))
    .sort((a, b) => rank[a.status] - rank[b.status] || b.invitedAt.localeCompare(a.invitedAt))
  const staff = members
    .filter((m) => m.role !== 'client' && m.role !== 'contractor')
    .map((m) => ({ m, u: db.users.find((u) => u.id === m.userId) }))
    .filter((x): x is { m: (typeof members)[number]; u: User } => !!x.u)
    .map(({ m, u }) => ({ userId: u.id, name: u.name, role: m.role, email: u.email, avatarColor: u.avatarColor }))
  return { canManage: canManagePortalAccess(db, me, projectId), people, invites, staff }
}

export async function getProjectAccess(projectId: Id): Promise<ProjectAccess> {
  await latency()
  const db = read()
  const me = requireInternal(db)
  return buildProjectAccess(db, projectId, me)
}

// ---------- The invitee's side: no sign in needed ----------

export interface InviteView {
  token: string
  status: PortalInviteStatus
  email: string
  name: string
  company: string
  audience: PortalAudience
  message: string
  inviterName: string
  inviterTitle: string
  projects: { id: Id; name: string; siteAddress: string }[]
  expiresAt: string
  /** A code has been sent and not used yet */
  codeSent: boolean
}

function byToken(db: DemoDatabase, token: string) {
  const invite = db.portalInvites.find((i) => i.token === token)
  if (!invite || invite.status === 'requested') throw new Error('This invite link is not valid')
  return invite
}

/** What the invite page shows. Anyone holding the link can see this much. */
export async function getInvite(token: string): Promise<InviteView> {
  await latency()
  const db = read()
  const i = byToken(db, token)
  const inviter = db.users.find((u) => u.id === i.invitedById)
  return {
    token: i.token,
    status: inviteStatus(i),
    email: i.email,
    name: i.name,
    company: i.company,
    audience: i.audience,
    message: i.message,
    inviterName: inviter?.name ?? 'Diversified',
    inviterTitle: inviter?.title ?? '',
    projects: i.projectIds.map((id) => db.projects.find((p) => p.id === id)).filter((p) => !!p).map((p) => ({ id: p.id, name: p.name, siteAddress: p.siteAddress })),
    expiresAt: i.expiresAt,
    codeSent: !!i.code,
  }
}

/**
 * Email a one time code to the invited address. Returns the code so the demo
 * can show it; the real version returns nothing and the code only goes by email.
 */
export async function sendInviteCode(token: string): Promise<{ demoCode: string }> {
  await latency()
  return write((db) => {
    const invite = byToken(db, token)
    if (inviteStatus(invite) !== 'pending') throw new Error('This invite is no longer open. Ask your project manager for a new one.')
    invite.code = makeCode()
    emailOut(db, invite.email, `Your Diversified portal code: ${invite.code}`, `Enter ${invite.code} to finish setting up your access. It works once.`, inviteLink(invite.token), 'portal.invited', new Date().toISOString())
    return { demoCode: invite.code }
  })
}

const AVATAR = ['#0762C8', '#3F7C99', '#5B4BD6', '#1F3A8A', '#4A5578']

/**
 * The invitee proves the email with the code and accepts. Makes their login (or
 * reuses the one they have), adds them to the project and signs them in.
 */
export async function acceptInvite(token: string, input: { code: string; name: string; title: string }): Promise<{ userId: Id; projectId: Id }> {
  await latency()
  const result = write((db) => {
    const invite = byToken(db, token)
    if (inviteStatus(invite) !== 'pending') throw new Error('This invite is no longer open. Ask your project manager for a new one.')
    if (!invite.code || input.code.trim() !== invite.code) throw new Error('That code does not match. Check the latest email or send a new code.')
    if (!input.name.trim()) throw new Error('Add your name')
    const at = new Date().toISOString()
    let user = db.users.find((u) => normal(u.email) === invite.email)
    if (!user) {
      const project = db.projects.find((p) => p.id === invite.projectIds[0])!
      user = {
        id: newId('u'),
        name: input.name.trim(),
        email: invite.email,
        title: input.title.trim() || (invite.audience === 'client' ? `${invite.company}` : `${invite.company}`),
        region: project.region,
        orgId: invite.orgId ?? orgFor(db, invite.audience, invite.company, project.id),
        appRole: 'member',
        holidaySet: 'US',
        skills: [],
        avatarColor: AVATAR[db.users.length % AVATAR.length],
      }
      db.users.push(user)
      db.notificationPrefs.push(
        { userId: user.id, channel: 'inApp', frequency: 'instant' },
        { userId: user.id, channel: 'email', frequency: 'instant' },
        { userId: user.id, channel: 'teams', frequency: 'off' },
      )
    }
    const role = roleFor(invite.audience)
    invite.projectIds.forEach((projectId) => {
      if (!db.projectMembers.some((m) => m.projectId === projectId && m.userId === user.id && m.role === role)) db.projectMembers.push({ projectId, userId: user.id, role })
    })
    Object.assign(invite, { status: 'accepted', acceptedAt: at, userId: user.id, code: null })
    audit(db, invite, user.id, 'pending', 'accepted', at)
    invite.projectIds.forEach((projectId) => {
      const project = db.projects.find((p) => p.id === projectId)
      notify(db, {
        event: 'portal.inviteAccepted',
        recipientIds: [invite.invitedById, project?.pmId ?? ''],
        actorId: user.id,
        title: `${user.name} joined ${project?.name ?? 'the project'} in the portal`,
        body: `${invite.company}, ${invite.audience === 'client' ? 'client' : 'contractor'} access`,
        link: `/projects/${projectRefOf(projectId)}/client`,
        projectId,
        at,
      })
    })
    return { userId: user.id, projectId: invite.projectIds[0] }
  })
  await signInAs(result.userId)
  return result
}

// ---------- Returning guests: email code sign in ----------

export type EmailSignInStart = { kind: 'microsoft' } | { kind: 'code'; demoCode: string } | { kind: 'unknown' }

/**
 * First step of the sign in screen. Div addresses go to Microsoft. A known
 * outside address gets a code. Anyone else is told to ask their PM for an invite.
 */
export async function startEmailSignIn(email: string): Promise<EmailSignInStart> {
  await latency()
  const address = normal(email)
  if (!EMAIL.test(address)) throw new Error('Enter a valid email address')
  if (isDiversifiedEmail(address)) return { kind: 'microsoft' }
  return write((db) => {
    const user = db.users.find((u) => normal(u.email) === address)
    if (!user || !isExternalUser(user, db) || externalProjectIds(db, user).size === 0) return { kind: 'unknown' as const }
    const code = makeCode()
    db.portalSignInCodes = db.portalSignInCodes.filter((c) => c.email !== address).concat({ email: address, code, at: new Date().toISOString() })
    emailOut(db, address, `Your Diversified portal code: ${code}`, `Enter ${code} to sign in. It works once.`, '/sign-in', 'portal.invited', new Date().toISOString())
    return { kind: 'code' as const, demoCode: code }
  })
}

export async function finishEmailSignIn(email: string, code: string): Promise<Id> {
  await latency()
  const address = normal(email)
  const userId = write((db) => {
    const pending = db.portalSignInCodes.find((c) => c.email === address)
    if (!pending || pending.code !== code.trim()) throw new Error('That code does not match. Check the latest email or send a new code.')
    db.portalSignInCodes = db.portalSignInCodes.filter((c) => c.email !== address)
    return db.users.find((u) => normal(u.email) === address)!.id
  })
  await signInAs(userId)
  return userId
}

/** For the portal header: who else from your side is on the project. */
export function signedInAudience(): PortalAudience | null {
  return portalAudience(getCurrentUser(), read())
}
