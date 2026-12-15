import { invitePortalPerson, portalAccessStatus, portalInviteProblem, removePortalPerson, sendOutsideMessage } from '../api'
import { callCloudFunction, callCloudRpc } from '../cloud/sync'

vi.mock('../cloud/sync', async (orig) => ({
  ...(await orig<typeof import('../cloud/sync')>()),
  callCloudRpc: vi.fn(async () => []),
  callCloudFunction: vi.fn(async () => ({
    userId: 'u-new',
    emailed: true,
    already: false,
  })),
}))

const good = {
  email: ' Owner@Example.com ',
  name: ' Olive Owner ',
  company: 'Grace Church',
  audience: 'client' as const,
}

describe('client portal on the beta', () => {
  beforeEach(() => {
    vi.mocked(callCloudRpc).mockClear()
    vi.mocked(callCloudFunction).mockClear()
  })

  it('checks an invite before it reaches the server', () => {
    expect(portalInviteProblem(good)).toBeNull()
    expect(portalInviteProblem({ ...good, email: 'owner' })).toBe('Enter a full email address')
    expect(portalInviteProblem({ ...good, email: 'pat@onediversified.com' })).toMatch(/project team/)
    expect(portalInviteProblem({ ...good, email: 'pat@us.onediversified.com' })).toMatch(/project team/)
    expect(portalInviteProblem({ ...good, name: ' ' })).toBe('Enter their name')
    expect(portalInviteProblem({ ...good, company: '' })).toBe('Enter their company')
  })

  it('sends a clean invite to the portal-access function', async () => {
    await invitePortalPerson({
      ...good,
      projectId: 'p-1',
      note: ' See you Friday ',
    })
    expect(callCloudFunction).toHaveBeenCalledWith('portal-access', {
      action: 'invite',
      projectId: 'p-1',
      email: 'owner@example.com',
      name: 'Olive Owner',
      company: 'Grace Church',
      audience: 'client',
      note: 'See you Friday',
    })
  })

  it('never sends a Diversified address to the portal', async () => {
    await expect(
      invitePortalPerson({
        ...good,
        projectId: 'p-1',
        email: 'pat@onediversified.com',
      }),
    ).rejects.toThrow(/project team/)
    expect(callCloudFunction).not.toHaveBeenCalled()
  })

  it('removes access through the function', async () => {
    await removePortalPerson('p-1', 'u-9')
    expect(callCloudFunction).toHaveBeenCalledWith('portal-access', {
      action: 'remove',
      projectId: 'p-1',
      userId: 'u-9',
    })
  })

  it('trims a message and refuses an empty or huge one', async () => {
    await sendOutsideMessage('p-1', '  Friday works  ')
    expect(callCloudRpc).toHaveBeenCalledWith('portal_send_message', {
      pid: 'p-1',
      body: 'Friday works',
    })
    await expect(sendOutsideMessage('p-1', '   ')).rejects.toThrow(/Write a message/)
    await expect(sendOutsideMessage('p-1', 'x'.repeat(4001))).rejects.toThrow(/4000/)
  })

  it('reads access status from sign in', () => {
    expect(portalAccessStatus({ signedInAt: null, signInOff: false })).toBe('invited')
    expect(
      portalAccessStatus({
        signedInAt: '2026-12-14T10:00:00Z',
        signInOff: false,
      }),
    ).toBe('joined')
    expect(
      portalAccessStatus({
        signedInAt: '2026-12-14T10:00:00Z',
        signInOff: true,
      }),
    ).toBe('off')
  })
})
