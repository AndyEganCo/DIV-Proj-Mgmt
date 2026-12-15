import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { makeQueryClient, Providers } from '@/app/providers'
import type { OutsideProject, PortalAccessPerson } from '@/data/api'
import { callCloudFunction, callCloudRpc } from '@/data/cloud/sync'
import { render } from '@testing-library/react'
import { OUTSIDE_ROUTES } from '../outside/OutsideApp'
import { screensLoaded } from '@/app/router'

// Screens load as separate downloads: have them all before any test renders a route
await screensLoaded()

vi.mock('@/data/cloud/sync', async (orig) => ({
  ...(await orig<typeof import('@/data/cloud/sync')>()),
  callCloudRpc: vi.fn(),
  callCloudFunction: vi.fn(async () => ({
    userId: 'u-new',
    emailed: true,
    already: false,
  })),
}))

const PROJECT: OutsideProject = {
  project: {
    id: 'p-op',
    number: 'HOWATLAN-0099200',
    name: 'Grace sanctuary refresh',
    clientName: 'Grace Church',
    siteAddress: '1 Main St',
  },
  audience: 'client',
  team: [
    {
      name: 'Pat Moore',
      title: 'Project Manager',
      role: 'pm',
      email: 'pat.moore@onediversified.com',
      pm: true,
    },
  ],
  items: [
    {
      id: 'i-1',
      number: 'T-0001',
      title: 'Confirm FOH power circuit',
      description: 'The EC needs to confirm the circuit at FOH.',
      status: 'Waiting on Info',
      priority: 'High',
      dueDate: '2099-01-10',
      closedDate: null,
      location: 'FOH',
      updatedAt: '2026-12-14T10:00:00Z',
      updates: [
        {
          id: 'c-1',
          body: 'EC is checking the panel schedule.',
          authorName: 'Pat Moore',
          createdAt: '2026-12-14T10:00:00Z',
        },
      ],
    },
  ],
  messages: [
    {
      id: 'm-1',
      body: 'Can we move the walk through to Friday?',
      createdAt: '2026-12-14T09:00:00Z',
      authorName: 'Olive Owner',
      side: 'outside',
      company: 'Grace Church',
      mine: true,
    },
  ],
  people: [
    {
      name: 'Olive Owner',
      company: 'Grace Church',
      audience: 'client',
      me: true,
    },
  ],
}

const rpc = vi.mocked(callCloudRpc)

function renderOutside(path: string) {
  const router = createMemoryRouter(OUTSIDE_ROUTES, { initialEntries: [path] })
  return render(
    <Providers client={makeQueryClient()}>
      <RouterProvider router={router} />
    </Providers>,
  )
}

describe('portal for people outside Diversified (beta)', () => {
  beforeEach(() => {
    rpc.mockReset()
  })

  it('lists the projects shared with them', async () => {
    rpc.mockResolvedValue([
      {
        id: 'p-op',
        number: 'HOWATLAN-0099200',
        name: 'Grace sanctuary refresh',
        clientName: 'Grace Church',
        siteAddress: '1 Main St',
        audience: 'client',
        openItems: 1,
        lastMessageAt: null,
      },
    ])
    renderOutside('/portal')
    expect(await screen.findByRole('heading', { name: 'Grace sanctuary refresh' })).toBeInTheDocument()
    expect(screen.getByText('1 open item')).toBeInTheDocument()
    expect(rpc).toHaveBeenCalledWith('portal_projects')
  })

  it('shows a project: team, shared items with their shared updates, and messages', async () => {
    rpc.mockImplementation(async (name: string) => {
      if (name === 'portal_project') return PROJECT
      if (name === 'portal_send_message') return [...PROJECT.messages, { ...PROJECT.messages[0], id: 'm-2', body: 'Thanks' }]
      return []
    })
    const user = userEvent.setup()
    rpc.mockImplementation(async (name: string) => {
      if (name === 'portal_projects') return [{ id: 'p-op', number: 'HOWATLAN-0099200', name: 'Grace sanctuary refresh', clientName: null, siteAddress: null, audience: 'client', openItems: 1, lastMessageAt: null }]
      if (name === 'portal_project') return PROJECT
      if (name === 'portal_send_message') return [...PROJECT.messages, { ...PROJECT.messages[0], id: 'm-2', body: 'Thanks' }]
      return []
    })
    renderOutside('/portal/projects/HOWATLAN-0099200')
    expect(await screen.findByRole('heading', { name: 'Grace sanctuary refresh' })).toBeInTheDocument()
    expect(screen.getByText('Your project manager')).toBeInTheDocument()
    expect(rpc).toHaveBeenCalledWith('portal_project', { pid: 'p-op' })

    await user.click(screen.getByRole('tab', { name: /items/i }))
    await user.click(await screen.findByRole('button', { name: /Confirm FOH power circuit/ }))
    expect(screen.getByText('EC is checking the panel schedule.')).toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'Messages' }))
    const thread = await screen.findByRole('list', { name: 'Messages' })
    expect(within(thread).getByText('Can we move the walk through to Friday?')).toBeInTheDocument()
    await user.type(screen.getByRole('textbox', { name: 'Write a message' }), 'Thanks')
    await user.click(screen.getByRole('button', { name: /Send/ }))
    expect(rpc).toHaveBeenCalledWith('portal_send_message', {
      pid: 'p-op',
      body: 'Thanks',
    })
  })

  it('links each project by its D365 number', async () => {
    const SUMMARY = { id: 'p-op', number: 'HOWATLAN-0099200', name: 'Grace sanctuary refresh', clientName: 'Grace Church', siteAddress: '1 Main St', audience: 'client', openItems: 1, lastMessageAt: null }
    rpc.mockImplementation(async (name: string) => (name === 'portal_projects' ? [SUMMARY] : name === 'portal_project' ? PROJECT : []))
    renderOutside('/portal')
    expect(await screen.findByRole('link', { name: /Grace sanctuary refresh/ })).toHaveAttribute('href', '/portal/projects/HOWATLAN-0099200')
  })

  it('resolves a number only against their own projects, so a guess looks like any project not shared', async () => {
    rpc.mockImplementation(async (name: string) => {
      if (name === 'portal_projects') return [{ id: 'p-op', number: 'HOWATLAN-0099200', name: 'Grace', clientName: null, siteAddress: null, audience: 'client', openItems: 0, lastMessageAt: null }]
      if (name === 'portal_project') throw new Error('not shared with you')
      return []
    })
    renderOutside('/portal/projects/HOWATLAN-0012345')
    expect(await screen.findByRole('heading', { name: 'Project not found' })).toBeInTheDocument()
    expect(rpc).toHaveBeenCalledWith('portal_project', { pid: 'HOWATLAN-0012345' })
  })

  it('says so when a project is not shared', async () => {
    rpc.mockImplementation(async () => {
      throw new Error('not shared with you')
    })
    renderOutside('/portal/projects/p-other')
    expect(await screen.findByRole('heading', { name: 'Project not found' })).toBeInTheDocument()
  })
})

describe('Client portal tab for staff (beta)', () => {
  const PERSON: PortalAccessPerson = {
    userId: 'u-olive',
    name: 'Olive Owner',
    email: 'owner@example.com',
    company: 'Grace Church',
    audience: 'client',
    invitedBy: 'Marcus Bell',
    invitedAt: '2026-12-14T09:00:00Z',
    lastEmailAt: null,
    signedInAt: null,
    signInOff: false,
  }

  beforeEach(() => {
    rpc.mockReset()
    rpc.mockImplementation(async (name: string) => {
      if (name === 'portal_access') return [PERSON]
      if (name === 'portal_can_manage') return true
      if (name === 'portal_messages_for') return PROJECT.messages.map((m) => ({ ...m, mine: false }))
      return []
    })
    vi.mocked(callCloudFunction).mockClear()
  })

  it('lists who has access and invites someone new', async () => {
    const user = userEvent.setup()
    // The demo build routes /client to the demo tab; render the beta tab on its own route
    const { BetaClientPortalTab } = await import('../team/BetaClientPortalTab')
    const router = createMemoryRouter(
      [
        {
          path: '/projects/:projectId/client',
          element: <BetaClientPortalTab />,
        },
      ],
      { initialEntries: ['/projects/p-1042/client'] },
    )
    render(
      <Providers client={makeQueryClient()}>
        <RouterProvider router={router} />
      </Providers>,
    )
    expect(await screen.findByText('owner@example.com', { exact: false })).toBeInTheDocument()
    expect(screen.getByText('Invited')).toBeInTheDocument()
    expect(await screen.findByText('Can we move the walk through to Friday?')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Invite/ }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('radio', { name: 'Contractor' }))
    await user.type(within(dialog).getByLabelText('Name'), 'Sam Sparks')
    await user.type(within(dialog).getByLabelText('Email'), 'sam@ridgeline.example.com')
    await user.type(within(dialog).getByLabelText('Company'), 'Ridgeline Electric')
    await user.click(within(dialog).getByRole('button', { name: 'Give access' }))
    expect(callCloudFunction).toHaveBeenCalledWith(
      'portal-access',
      expect.objectContaining({
        action: 'invite',
        projectId: 'p-1042',
        email: 'sam@ridgeline.example.com',
        audience: 'contractor',
      }),
    )
  })

  it('will not invite a Diversified address', async () => {
    const user = userEvent.setup()
    const { BetaClientPortalTab } = await import('../team/BetaClientPortalTab')
    const router = createMemoryRouter(
      [
        {
          path: '/projects/:projectId/client',
          element: <BetaClientPortalTab />,
        },
      ],
      { initialEntries: ['/projects/p-1042/client'] },
    )
    render(
      <Providers client={makeQueryClient()}>
        <RouterProvider router={router} />
      </Providers>,
    )
    await user.click(await screen.findByRole('button', { name: /Invite/ }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Name'), 'Pat')
    await user.type(within(dialog).getByLabelText('Email'), 'pat@onediversified.com')
    await user.type(within(dialog).getByLabelText('Company'), 'Diversified')
    await user.click(within(dialog).getByRole('button', { name: 'Give access' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/project team/)
    expect(callCloudFunction).not.toHaveBeenCalled()
  })
})
