import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { read } from '@/data/store'
import { renderApp } from '@/test/render'

describe('requests page', () => {
  it('shows seeded pending requests to Dana with approve and decline', async () => {
    await renderApp('/schedule/requests', 'u-dana-whitfield')
    expect(await screen.findByRole('heading', { name: 'Booking requests' })).toBeInTheDocument()
    const cards = await screen.findAllByTestId('request-card')
    const pending = read().assignmentRequests.filter((r) => r.status === 'Pending')
    expect(cards).toHaveLength(pending.length)
    expect(within(cards[0]).getByRole('button', { name: /Approve and book/ })).toBeInTheDocument()
    expect(screen.getByText(`${pending.length} requests wait on you. Approve by picking who to book.`)).toBeInTheDocument()
    expect(within(screen.getByRole('link', { name: /Requests/ })).getByLabelText(`${pending.length} pending`)).toBeInTheDocument()
  })

  it('approving books a person and moves the request to decided', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule/requests', 'u-dana-whitfield')
    const card = (await screen.findAllByTestId('request-card'))[0]
    await user.click(within(card).getByRole('button', { name: /Approve and book/ }))
    const dialog = await screen.findByRole('dialog')
    const options = await within(dialog).findAllByRole('radio')
    await user.click(options[0])
    const name = within(options[0]).getAllByText(/\w+ \w+/)[0].textContent!
    await user.click(within(dialog).getByRole('button', { name: `Book ${name.split(' ')[0]}` }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const booked = read().assignmentRequests.find((r) => r.status === 'Approved' && r.decidedById === 'u-dana-whitfield' && r.id !== 'ar-4')
    expect(booked?.assignedUserId).toBe(read().users.find((u) => u.name === name)!.id)
    expect(read().assignments.some((a) => a.id === booked?.assignmentId)).toBe(true)
  })

  it('a PM sends a new request and sees it under mine', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule/requests', 'u-marcus-bell')
    await screen.findAllByTestId('request-card')
    expect(screen.queryByRole('button', { name: /Approve and book/ })).not.toBeInTheDocument()
    const mine = screen.getAllByTestId('request-card').length
    await user.click(screen.getByRole('button', { name: /New request/ }))
    const dialog = await screen.findByRole('dialog')
    await user.selectOptions(within(dialog).getByLabelText('Project'), 'p-p-1071')
    await user.selectOptions(within(dialog).getByLabelText('Work type'), 'Programming')
    await user.type(within(dialog).getByLabelText('Note for the director'), 'Q-SYS UCI for the lobby')
    await user.click(within(dialog).getByRole('button', { name: 'Send request' }))
    await waitFor(() => expect(screen.getAllByTestId('request-card')).toHaveLength(mine + 1))
    expect(screen.getByText('Q-SYS UCI for the lobby')).toBeInTheDocument()
  })
})
