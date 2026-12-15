import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { read } from '@/data/store'
import { renderApp } from '@/test/render'

describe('admin page', () => {
  it('keeps non admins out and hides the nav item', async () => {
    await renderApp('/admin', 'u-marcus-bell')
    expect(await screen.findByText('My open issues')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /admin/i })).not.toBeInTheDocument()
  })

  it('shows the lists tab to admins and renames a value', async () => {
    await renderApp('/admin', 'u-andy-egan')
    expect(await screen.findByRole('heading', { name: /admin settings/i })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /admin/i })).toBeInTheDocument()
    expect(await screen.findByText('Activity areas')).toBeInTheDocument()
    const first = read().lookups.find((l) => l.list === 'reason')!.value
    fireEvent.click(await screen.findByRole('button', { name: `Rename ${first}` }))
    const input = screen.getByRole('textbox', { name: `Rename ${first}` })
    fireEvent.change(input, { target: { value: 'Renamed reason' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Renamed reason')).toBeInTheDocument()
  })

  it('shows people and outside contacts', async () => {
    await renderApp('/admin?tab=people', 'u-andy-egan')
    expect(await screen.findByText('Synced from Entra ID')).toBeInTheDocument()
    expect(await screen.findByText('Jordan Pike')).toBeInTheDocument()
    expect(await screen.findByText('Carla Mendes')).toBeInTheDocument()
  })

  it('shows a project team with roles', async () => {
    await renderApp('/admin?tab=projects', 'u-andy-egan')
    expect(await screen.findByText('Synced from D365')).toBeInTheDocument()
    const roles = await screen.findAllByRole('combobox', { name: /^Role for / })
    expect(roles.some((r) => (r as HTMLInputElement).value === 'pm' || r.getAttribute('data-value') === 'pm' || r.textContent === 'PM')).toBe(true)
    expect(screen.getByRole('button', { name: /add to team/i })).toBeDisabled()
  })
})

describe('admin reminders tab', () => {
  it('shows the rules and history, and a rerun sends nothing twice', async () => {
    await renderApp('/admin?tab=reminders', 'u-andy-egan', { dailyJob: true })
    expect(await screen.findByText('Reminders and digests')).toBeInTheDocument()
    expect(screen.getByText('Past due escalation')).toBeInTheDocument()
    expect(screen.getByText('Weekly meeting digest')).toBeInTheDocument()
    const history = await screen.findByRole('list', { name: 'Run history' })
    // Seeded yesterday, then the app ran today's job on load
    await waitFor(() => expect(within(history).getAllByRole('listitem')).toHaveLength(2), { timeout: 3000 })
    fireEvent.click(screen.getByRole('button', { name: /run daily job now/i }))
    expect(await screen.findByText('Nothing new to send')).toBeInTheDocument()
    await waitFor(() => expect(within(history).getByText('Run by Andy Egan')).toBeInTheDocument())
  })
})
