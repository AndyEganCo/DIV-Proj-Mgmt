import {
  acceptInvite,
  approveInviteRequest,
  finishEmailSignIn,
  getCurrentUserId,
  getInvite,
  getProjectAccess,
  inviteStatus,
  inviteToPortal,
  isDiversifiedEmail,
  listPortalProjects,
  removePortalAccess,
  requestColleagueAccess,
  resendInvite,
  revokeInvite,
  sendInviteCode,
  signInAs,
  startEmailSignIn,
} from '../api'
import { read, resetDemo } from '../store'

const P = 'p-p-1042'
const PM = 'u-marcus-bell'
const CLIENT = 'u-renee-ellison'
const invite = (key: string) => read().portalInvites.find((i) => i.id === `inv-p-1042-${key}`)!

describe('portal invites', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs(PM)
  })

  it('tells Diversified addresses apart', () => {
    expect(isDiversifiedEmail('marcus.bell@onediversified.com')).toBe(true)
    expect(isDiversifiedEmail('Someone@OneDiversified.example')).toBe(true)
    expect(isDiversifiedEmail('dlam@gracefellowship.example')).toBe(false)
  })

  it('refuses to invite Diversified staff, they sign in with Microsoft', async () => {
    await expect(inviteToPortal({ projectId: P, email: 'new.hire@onediversified.com', name: 'New Hire', company: '', audience: 'client' })).rejects.toThrow(/Microsoft/)
  })

  it('only lets the PM or an admin invite', async () => {
    await signInAs('u-wes-harlan')
    await expect(inviteToPortal({ projectId: P, email: 'a@b.example', name: 'A B', company: '', audience: 'client' })).rejects.toThrow(/PM or an admin/)
  })

  it('refuses a duplicate open invite and someone who already has access', async () => {
    await expect(inviteToPortal({ projectId: P, email: 'dlam@gracefellowship.example', name: 'Derek Lam', company: '', audience: 'client' })).rejects.toThrow(/already out/)
    await expect(inviteToPortal({ projectId: P, email: 'renee.ellison@gracefellowship.example', name: 'Renee', company: '', audience: 'client' })).rejects.toThrow(/already has access/)
  })

  it('sends an invite email and walks a contractor all the way in', async () => {
    const before = read().outbox.length
    const inv = await inviteToPortal({ projectId: P, email: 'Joe@AcmeLowVoltage.example', name: 'Joe Ruiz', company: 'Acme Low Voltage', audience: 'contractor', message: 'For the cable schedule' })
    expect(read().outbox.length).toBe(before + 1)
    expect(read().outbox[0]).toMatchObject({ to: ['joe@acmelowvoltage.example'], link: `/invite/${inv.token}` })
    expect(read().activity.some((a) => a.entity === 'invite' && a.entityId === inv.id)).toBe(true)

    const view = await getInvite(inv.token)
    expect(view).toMatchObject({ status: 'pending', audience: 'contractor', inviterName: 'Marcus Bell', codeSent: false })

    const { demoCode } = await sendInviteCode(inv.token)
    await expect(acceptInvite(inv.token, { code: '000000', name: 'Joe Ruiz', title: 'Foreman' })).rejects.toThrow(/does not match/)
    const { userId, projectId } = await acceptInvite(inv.token, { code: demoCode, name: 'Joe Ruiz', title: 'Foreman' })
    expect(projectId).toBe(P)
    expect(getCurrentUserId()).toBe(userId)
    const db = read()
    const user = db.users.find((u) => u.id === userId)!
    expect(db.organizations.find((o) => o.id === user.orgId)).toMatchObject({ name: 'Acme Low Voltage', kind: 'subcontractor' })
    expect(db.projectMembers).toContainEqual({ projectId: P, userId, role: 'contractor' })
    expect(db.portalInvites.find((i) => i.id === inv.id)!.status).toBe('accepted')
    expect(db.notifications.some((n) => n.userId === PM && n.event === 'portal.inviteAccepted')).toBe(true)
    expect((await listPortalProjects()).map((p) => p.audience)).toEqual(['contractor'])
    // The link works once
    await expect(sendInviteCode(inv.token)).rejects.toThrow(/no longer open/)
  })

  it('marks an invite past its date as expired, and a resend reopens it with a new link', async () => {
    const carla = invite('carla')
    expect(inviteStatus(carla)).toBe('expired')
    const oldToken = carla.token
    await resendInvite(carla.id)
    expect(inviteStatus(invite('carla'))).toBe('pending')
    expect(invite('carla').token).not.toBe(oldToken)
    await expect(getInvite(oldToken)).rejects.toThrow(/not valid/)
  })

  it('lets a client ask for a colleague, and the PM approve it', async () => {
    await signInAs(CLIENT)
    await requestColleagueAccess(P, { name: 'Pat Moss', email: 'pmoss@gracefellowship.example', note: 'Our worship pastor' })
    const req = read().portalInvites.find((i) => i.email === 'pmoss@gracefellowship.example')!
    expect(req).toMatchObject({ status: 'requested', requestedById: CLIENT, audience: 'client' })
    expect(read().notifications.some((n) => n.userId === PM && n.event === 'portal.inviteRequested')).toBe(true)
    // A request is not a working link yet
    await expect(getInvite(req.token)).rejects.toThrow(/not valid/)

    await signInAs(PM)
    await approveInviteRequest(req.id)
    expect(read().portalInvites.find((i) => i.id === req.id)!.status).toBe('pending')
    expect(read().outbox[0].to).toEqual(['pmoss@gracefellowship.example'])
  })

  it('cancels invites and removes access', async () => {
    await revokeInvite(invite('derek').id)
    expect(invite('derek').status).toBe('revoked')
    await removePortalAccess(P, 'u-tasha-greene')
    const access = await getProjectAccess(P)
    expect(access.people.map((p) => p.name)).toEqual(['Renee Ellison'])
    expect(access.staff.every((s) => s.role !== 'client' && s.role !== 'contractor')).toBe(true)
  })

  it('signs a returning guest in with an email code, and sends Div people to Microsoft', async () => {
    expect(await startEmailSignIn('marcus.bell@onediversified.example')).toEqual({ kind: 'microsoft' })
    expect(await startEmailSignIn('stranger@nowhere.example')).toEqual({ kind: 'unknown' })
    const start = await startEmailSignIn('Renee.Ellison@gracefellowship.example')
    if (start.kind !== 'code') throw new Error('expected a code')
    await expect(finishEmailSignIn('renee.ellison@gracefellowship.example', '111111')).rejects.toThrow(/does not match/)
    await finishEmailSignIn('renee.ellison@gracefellowship.example', start.demoCode)
    expect(getCurrentUserId()).toBe(CLIENT)
  })
})
