import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getCurrentUserId, newCloseout } from '@/data/api'
import { read, write } from '@/data/store'
import { renderApp } from '@/test/render'

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const P = 'p-p-1042'
const CLIENT = 'u-renee-ellison'
const CONTRACTOR = 'u-tasha-greene'
const sections = () => within(screen.getByRole('navigation', { name: 'Project sections' }))

describe('client portal hub screens', () => {
  it('answers an RFI from the decisions tab', async () => {
    const user = userEvent.setup()
    await renderApp(`/portal/projects/${P}?tab=decisions`, CLIENT)
    expect(await screen.findByRole('heading', { name: /Questions for the design team/ })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Agree with the suggestion' }))
    await user.click(screen.getByRole('button', { name: 'Send answer' }))
    await waitFor(() => expect(read().rfis.find((r) => r.projectId === P && r.seq === 6)!.status).toBe('Answered'))
  })

  it('shows the schedule, site photos, training and service tabs', async () => {
    await renderApp(`/portal/projects/${P}?tab=schedule`, CLIENT)
    expect(await screen.findByRole('heading', { name: 'Milestones' })).toBeInTheDocument()
    await renderApp(`/portal/projects/${P}?tab=site`, CLIENT)
    expect(await screen.findByRole('heading', { name: /Daily log/ })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /Open photo/ }).length).toBeGreaterThan(0)
    await renderApp(`/portal/projects/${P}?tab=training`, CLIENT)
    expect(await screen.findByRole('button', { name: 'Play Sunday morning startup' })).toBeInTheDocument()
    await renderApp(`/portal/projects/${P}?tab=service`, CLIENT)
    expect(await screen.findByRole('heading', { name: 'Report a problem' })).toBeInTheDocument()
  })

  it('reports a problem from the service tab', async () => {
    const user = userEvent.setup()
    await renderApp(`/portal/projects/${P}?tab=service`, CLIENT)
    await user.type(await screen.findByLabelText('What is not working?'), 'Cafe speakers are silent')
    await user.click(screen.getByRole('button', { name: 'Send to Diversified service' }))
    await waitFor(() => expect(read().serviceTickets.some((t) => t.title.startsWith('Cafe speakers are silent'))).toBe(true))
  })

  it('sends a message to the team', async () => {
    const user = userEvent.setup()
    await renderApp(`/portal/projects/${P}?tab=messages`, CLIENT)
    await user.type(await screen.findByLabelText('Write a message'), 'Is the lift booked for Monday?')
    await user.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByText('Is the lift booked for Monday?')).toBeInTheDocument()
  })

  it('gives an invited contractor a narrower portal', async () => {
    await renderApp(`/portal/projects/${P}`, CONTRACTOR)
    expect(await screen.findByRole('heading', { name: 'Grace Fellowship Worship Center' })).toBeInTheDocument()
    expect(sections().getByRole('button', { name: 'Your items' })).toBeInTheDocument()
    expect(sections().queryByRole('button', { name: /Decisions/ })).not.toBeInTheDocument()
    expect(sections().queryByRole('button', { name: 'Service' })).not.toBeInTheDocument()
    expect(screen.getByText('Contractor portal')).toBeInTheDocument()
  })
})

describe('closeout in the portal', () => {
  it('shows a final acceptance request as waiting, and the owner signs it', async () => {
    const user = userEvent.setup()
    await renderApp(`/portal/projects/${P}`, CLIENT)
    expect(await screen.findByRole('heading', { name: /Waiting on you/ })).toBeInTheDocument()
    // The PM asks for final acceptance (the store write refreshes every query)
    write((db) => {
      if (!db.closeouts.some((c) => c.projectId === P)) db.closeouts.push(newCloseout(P))
      Object.assign(db.closeouts.find((c) => c.projectId === P)!.finalAcceptance, { requestedFromId: CLIENT, requestedById: 'u-marcus-bell', requestedAt: new Date().toISOString() })
    })
    await user.click(sections().getByRole('button', { name: /Decisions/ }))
    expect(await screen.findByText('Final acceptance of the systems')).toBeInTheDocument()
    await user.click(sections().getByRole('button', { name: 'Closeout' }))
    await user.type(await screen.findByLabelText('Accept the installed systems'), 'Renee Ellison')
    await user.click(screen.getByRole('button', { name: 'Sign' }))
    await waitFor(() => expect(read().closeouts.find((c) => c.projectId === P)!.finalAcceptance.signedName).toBe('Renee Ellison'))
  })
})

describe('portal access for the team', () => {
  it('lets the PM approve a client request and invite a contractor', async () => {
    const user = userEvent.setup()
    await renderApp(`/projects/${P}/client`, 'u-marcus-bell')
    await user.click(await screen.findByRole('button', { name: 'Approve and invite' }))
    await waitFor(() => expect(read().portalInvites.find((i) => i.id === 'inv-p-1042-kayla')!.status).toBe('pending'))

    await user.click(screen.getByRole('button', { name: 'Invite' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('radio', { name: 'Contractor' }))
    await user.type(within(dialog).getByLabelText('Name'), 'Joe Ruiz')
    await user.type(within(dialog).getByLabelText('Email'), 'joe@acme.example')
    await user.type(within(dialog).getByLabelText('Company'), 'Acme Low Voltage')
    await user.click(within(dialog).getByRole('button', { name: 'Send invite' }))
    await waitFor(() => expect(read().portalInvites.some((i) => i.email === 'joe@acme.example' && i.audience === 'contractor')).toBe(true))
  })

  it('blocks inviting a Diversified address', async () => {
    const user = userEvent.setup()
    await renderApp(`/projects/${P}/client`, 'u-marcus-bell')
    await user.click(await screen.findByRole('button', { name: 'Invite' }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Name'), 'New Hire')
    await user.type(within(dialog).getByLabelText('Email'), 'new.hire@onediversified.com')
    expect(within(dialog).getByText(/sign in with Microsoft/)).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Send invite' })).toBeDisabled()
  })
})

describe('accepting an invite', () => {
  it('takes a new person from the email link into the portal', async () => {
    const user = userEvent.setup()
    await renderApp('/invite/demo-derek-p1042', null)
    expect(await screen.findByRole('heading', { name: /Marcus Bell invited you to Grace Fellowship Worship Center/ })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Email me a code' }))
    const code = read().portalInvites.find((i) => i.id === 'inv-p-1042-derek')!.code!
    await user.type(await screen.findByLabelText(/Code from the email/), code)
    await user.click(screen.getByRole('button', { name: 'Join the project' }))
    expect(await screen.findByRole('heading', { name: 'Grace Fellowship Worship Center' })).toBeInTheDocument()
    expect(read().users.find((u) => u.id === getCurrentUserId())!.email).toBe('dlam@gracefellowship.example')
  })

  it('says when an invite has expired', async () => {
    await renderApp('/invite/demo-carla-p1042', null)
    expect(await screen.findByRole('heading', { name: 'This invite has expired' })).toBeInTheDocument()
  })
})
