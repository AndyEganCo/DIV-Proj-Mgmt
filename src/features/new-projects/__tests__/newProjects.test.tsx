import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { read } from '@/data/store'
import { renderApp } from '@/test/render'

beforeEach(() => localStorage.clear())

describe('new projects page', () => {
  it('lists recent conversions with value, team gaps and the handoff checklist', async () => {
    await renderApp('/new-projects', 'u-dana-whitfield')
    const list = await screen.findByRole('list', { name: 'Recently converted projects' })
    const cards = within(list).getAllByRole('listitem', { name: /^P-\d+/ })
    expect(cards.map((c) => c.getAttribute('aria-label'))).toEqual([
      'P-1092 Cornerstone Church Student Center',
      'P-1094 Westlake Medical Center Conference Suite',
      'P-1095 Summit Sports Network Studio B',
      'P-1085 Metro Broadcast Center Control Room',
    ])
    const cornerstone = cards[0]
    expect(within(cornerstone).getByText('$486,250')).toBeInTheDocument()
    expect(within(cornerstone).getByText('Brooke Halvorsen')).toBeInTheDocument()
    expect(within(cornerstone).getByText('New')).toBeInTheDocument()
    expect(within(cornerstone).getAllByText('Unassigned')).toHaveLength(2)
    expect(within(cornerstone).getByText('0 of 4 done')).toBeInTheDocument()
    expect(within(cards[3]).queryByText('New')).not.toBeInTheDocument()
    expect(screen.getByText(/Synced from D365/)).toBeInTheDocument()
    expect(screen.getByText(/2 new since your last visit/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /New projects/ })).toBeInTheDocument()
  })

  it('assigns a DE and filters to projects with roles to fill', async () => {
    const user = userEvent.setup()
    await renderApp('/new-projects', 'u-erin-castillo')
    const card = await screen.findByRole('listitem', { name: /P-1092/ })
    const picker = await within(card).findByRole('combobox', { name: 'Assign DE' })
    await waitFor(() => expect(within(picker).getAllByRole('option').length).toBeGreaterThan(1))
    await user.selectOptions(picker, 'u-sam-rivera')
    await waitFor(() => expect(within(screen.getByRole('listitem', { name: /P-1092/ })).getAllByText('Unassigned')).toHaveLength(1))
    expect(read().projectMembers.some((m) => m.projectId === 'p-p-1092' && m.userId === 'u-sam-rivera' && m.role === 'de')).toBe(true)

    await user.click(screen.getByRole('button', { name: 'Roles to fill' }))
    await waitFor(() => expect(screen.queryByRole('listitem', { name: /P-1095/ })).not.toBeInTheDocument())
    expect(screen.getByRole('listitem', { name: /P-1092/ })).toBeInTheDocument()
  })

  it('syncs new conversions from D365', async () => {
    const user = userEvent.setup()
    await renderApp('/new-projects', 'u-marcus-bell')
    await screen.findByRole('list', { name: 'Recently converted projects' })
    // Marcus is not the PM on any seeded conversion, so he sees it read only
    expect(screen.queryByRole('combobox', { name: 'Assign DE' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Sync from D365' }))
    const card = await screen.findByRole('listitem', { name: /P-1099 New Hope Chapel/ })
    expect(within(card).getByText('$318,400')).toBeInTheDocument()
    expect(await within(card).findByRole('combobox', { name: 'Assign DE' })).toBeInTheDocument()
    expect(read().notifications.some((n) => n.userId === 'u-marcus-bell' && n.event === 'project.converted' && n.projectId === 'p-p-1099')).toBe(true)
  })
})
