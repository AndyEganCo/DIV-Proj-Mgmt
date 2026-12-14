import { selectOption } from '@/test/selectOption'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { read, write } from '@/data/store'
import { shiftISO, todayISO } from '@/lib/dates'
import { renderApp } from '@/test/render'

describe('requests page', () => {
  it('shows seeded pending requests to Dana with approve and decline', async () => {
    await renderApp('/schedule/requests', 'u-dana-whitfield')
    expect(await screen.findByRole('heading', { name: 'Team schedule' })).toBeInTheDocument()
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

  it('edits a request while approving: starts from suggested dates, changes them and the allocation', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule/requests', 'u-dana-whitfield')
    const code = read().projects.find((p) => p.id === 'p-p-1057')!.code
    const card = await screen.findByRole('article', { name: `${code} Change Order request` })
    expect(within(card).getByText('No date')).toBeInTheDocument()
    await user.click(within(card).getByRole('button', { name: /Approve and book/ }))
    const dialog = await screen.findByRole('dialog')
    // No due date: suggested to start next Monday
    expect((within(dialog).getByLabelText('Start') as HTMLInputElement).value).not.toBe('')
    await user.clear(within(dialog).getByLabelText('Start'))
    await user.clear(within(dialog).getByLabelText('End'))
    const sprint = read()
      .sprints.filter((s) => s.start > new Date().toISOString().slice(0, 10))
      .sort((a, b) => a.start.localeCompare(b.start))[0]
    await user.type(within(dialog).getByLabelText('Start'), sprint.start)
    await user.type(within(dialog).getByLabelText('End'), sprint.end)
    await selectOption(user, within(dialog).getByLabelText('Allocation'), '100')
    expect(within(dialog).getByText(/Dates set to .*Allocation 50% to 100%/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: /Show everyone/ }))
    const options = await within(dialog).findAllByRole('radio')
    await user.click(options[0])
    await user.click(within(dialog).getByRole('button', { name: /^Book / }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const done = read().assignmentRequests.find((r) => r.id === 'ar-6')!
    expect(done).toMatchObject({ status: 'Approved', start: sprint.start, end: sprint.end, allocation: 100 })
    expect(read().assignments.find((a) => a.id === done.assignmentId)).toMatchObject({ start: sprint.start, end: sprint.end, allocation: 100 })
  })

  it('a PM asks with a due date and days needed, not start and end', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule/requests', 'u-marcus-bell')
    await screen.findAllByTestId('request-card')
    await user.click(screen.getByRole('button', { name: /New request/ }))
    const dialog = await screen.findByRole('dialog')
    await selectOption(user, within(dialog).getByLabelText('Project'), 'p-p-1071')
    expect(within(dialog).queryByLabelText('Start')).not.toBeInTheDocument()
    expect(within(dialog).queryByLabelText('End')).not.toBeInTheDocument()
    const due = shiftISO(todayISO(), 30)
    await user.type(within(dialog).getByLabelText('Due by'), due)
    await user.clear(within(dialog).getByLabelText('Expected days needed'))
    await user.type(within(dialog).getByLabelText('Expected days needed'), '8')
    expect(within(dialog).getByText(/^8 working days at 100%, done by/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Send request' }))
    await waitFor(() =>
      expect(read().assignmentRequests.find((r) => r.projectId === 'p-p-1071' && r.daysNeeded === 8)).toMatchObject({
        start: null,
        end: null,
        dueBy: due,
        daysNeeded: 8,
      }),
    )
  })

  it('a PM sends a new request and sees it under mine', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule/requests', 'u-marcus-bell')
    await screen.findAllByTestId('request-card')
    expect(screen.queryByRole('button', { name: /Approve and book/ })).not.toBeInTheDocument()
    const mine = screen.getAllByTestId('request-card').length
    await user.click(screen.getByRole('button', { name: /New request/ }))
    const dialog = await screen.findByRole('dialog')
    await selectOption(user, within(dialog).getByLabelText('Project'), 'p-p-1071')
    await selectOption(user, within(dialog).getByLabelText('Work type'), 'Programming')
    await user.type(within(dialog).getByLabelText('Note for the director'), 'Q-SYS UCI for the lobby')
    await user.click(within(dialog).getByRole('button', { name: 'Send request' }))
    await waitFor(() => expect(screen.getAllByTestId('request-card')).toHaveLength(mine + 1))
    expect(screen.getByText('Q-SYS UCI for the lobby')).toBeInTheDocument()
  })
})

describe('move requests', () => {
  it('lets the team lead move a booking as asked from the Moves view', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule/requests?tab=moves', 'u-jordan-pike')
    await screen.findByText(/No move requests/)
    const sam = read().users.find((u) => u.name === 'Sam Rivera')!
    const task = { ...read().assignments.find((a) => a.userId === sam.id && a.start > todayISO())! }
    const start = shiftISO(task.start, 7)
    const end = shiftISO(task.end, 7)
    write((db) => {
      db.moveRequests.push({
        id: 'mr-1',
        assignmentId: task.id,
        userId: sam.id,
        requestedById: sam.id,
        fromStart: task.start,
        fromEnd: task.end,
        start,
        end,
        note: 'Site walk moved',
        status: 'Pending',
        createdAt: new Date().toISOString(),
      })
    })
    const card = await screen.findByTestId('move-request')
    expect(within(card).getByText('Site walk moved')).toBeInTheDocument()
    await user.click(within(card).getByRole('button', { name: /Move it/ }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Move booking' }))
    await waitFor(() => expect(read().assignments.find((a) => a.id === task.id)?.start).toBe(shiftISO(task.start, 7)))
    expect(read().moveRequests[0].status).toBe('Approved')
  })

  it('every schedule tab shares one header: same title, same tabs', async () => {
    for (const [path, tab] of [
      ['/schedule', 'Schedule'],
      ['/schedule/teams', 'Project teams'],
      ['/schedule/capacity', 'Capacity'],
      ['/schedule/requests', 'Requests'],
    ]) {
      const { unmount } = await renderApp(path, 'u-dana-whitfield')
      expect(await screen.findByRole('heading', { level: 1, name: 'Team schedule' })).toBeInTheDocument()
      const tabs = screen.getByRole('navigation', { name: 'Schedule views' })
      expect(within(tabs).getByRole('link', { name: new RegExp(`^${tab}`) })).toHaveAttribute('aria-current', 'page')
      unmount()
    }
  })
})
