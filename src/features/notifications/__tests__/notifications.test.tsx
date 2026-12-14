import { selectOptionSync } from '@/test/selectOption'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { renderApp } from '@/test/render'

describe('notifications screens', () => {
  it('shows the bell with an unread count and the latest notices', async () => {
    await renderApp('/home', 'u-marcus-bell')
    const bell = await screen.findByRole('button', { name: /Notifications, \d+ unread/ })
    fireEvent.click(bell)
    expect(await screen.findByText('See all notifications')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Mark all read/ })).toBeInTheDocument()
  })

  it('groups notifications by day and filters unread', async () => {
    await renderApp('/notifications', 'u-marcus-bell')
    expect(await screen.findByRole('heading', { name: 'Your notifications' })).toBeInTheDocument()
    expect((await screen.findAllByRole('region')).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('tab', { name: /Unread/ }))
    fireEvent.click(screen.getAllByRole('button', { name: /Mark all read/ })[0])
    await waitFor(() => expect(screen.getByText('You are all caught up.')).toBeInTheDocument())
  })

  it('saves notification settings', async () => {
    await renderApp('/notifications', 'u-jordan-pike')
    fireEvent.click(await screen.findByRole('button', { name: /Settings/ }))
    const dialog = await screen.findByRole('dialog')
    const email = within(dialog).getByRole('radiogroup', { name: 'Email' })
    await waitFor(() => expect(within(email).getByRole('radio', { name: 'Instant' })).toHaveAttribute('aria-checked', 'true'))
    fireEvent.click(within(email).getByRole('radio', { name: 'Off' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save settings' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: /Settings/ }))
    const again = within(await screen.findByRole('dialog')).getByRole('radiogroup', { name: 'Email' })
    expect(within(again).getByRole('radio', { name: 'Off' })).toHaveAttribute('aria-checked', 'true')
  })
})

describe('email and Teams outbox', () => {
  it('lists sent messages and previews the selected one', async () => {
    await renderApp('/outbox', 'u-andy-egan')
    expect(await screen.findByRole('heading', { name: 'Email and Teams outbox' })).toBeInTheDocument()
    const list = await screen.findByRole('list', { name: 'Sent messages' })
    expect(within(list).getAllByRole('listitem').length).toBeGreaterThan(5)
    await selectOptionSync(screen.getByRole('combobox', { name: 'Event' }), 'issue.closed')
    await waitFor(() => expect(screen.getAllByText('Issue closed').length).toBeGreaterThan(0))
  })

  it('previews the weekly meeting digest with its agenda items', async () => {
    await renderApp('/outbox', 'u-andy-egan')
    await selectOptionSync(await screen.findByRole('combobox', { name: 'Event' }), 'meeting.digest')
    const list = await screen.findByRole('list', { name: 'Sent messages' })
    await waitFor(() => within(list).getAllByText(/weekly meeting:/))
    expect(screen.getAllByText('Weekly meeting digest').length).toBeGreaterThan(0)
    expect(screen.getAllByRole('link', { name: 'Open meeting view' }).length).toBeGreaterThan(0)
  })

  it('sends daily digests on demand', async () => {
    await renderApp('/outbox', 'u-andy-egan')
    fireEvent.click(await screen.findByRole('button', { name: /Send daily digests/ }))
    expect(await screen.findByText(/^Sent \d+ daily digest/)).toBeInTheDocument()
    expect((await screen.findAllByText('Daily digest')).length).toBeGreaterThan(0)
  })
})
