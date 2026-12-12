import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { weekStartOf } from '@/data/api'
import { read } from '@/data/store'
import { formatDate, shiftISO } from '@/lib/dates'
import { dayOffset } from '../layout'
import { renderApp } from '@/test/render'

describe('people board', () => {
  it('shows every scheduled engineer grouped by region', async () => {
    await renderApp('/schedule')
    expect(await screen.findByRole('region', { name: 'People board' })).toBeInTheDocument()
    const scheduled = new Set(read().assignments.map((a) => a.userId))
    expect(screen.getAllByTestId('schedule-row')).toHaveLength(scheduled.size)
    expect(screen.getByRole('region', { name: 'GCC India' })).toBeInTheDocument()
    expect(screen.getByText('Arjun Mehta')).toBeInTheDocument()
    expect(screen.getAllByText(/^Sprint \d+$/).length).toBeGreaterThan(20)
  })

  it('filters by region and search', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule')
    await screen.findByRole('region', { name: 'People board' })
    await user.selectOptions(screen.getByLabelText('Region'), 'GCC India')
    const rows = screen.getAllByTestId('schedule-row')
    expect(rows).toHaveLength(read().users.filter((u) => u.region === 'GCC India' && read().assignments.some((a) => a.userId === u.id)).length)
    await user.type(screen.getByLabelText('Search people'), 'kavya')
    expect(screen.getAllByTestId('schedule-row')).toHaveLength(1)
    await user.type(screen.getByLabelText('Search people'), 'zzz')
    expect(await screen.findByText('No engineers match these filters.')).toBeInTheDocument()
  })

  it('opens assignment details from a bar', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule')
    await screen.findByRole('region', { name: 'People board' })
    await user.type(screen.getByLabelText('Search people'), 'Jordan Pike')
    const row = screen.getByTestId('schedule-row')
    const bar = within(row).getAllByRole('button')[0]
    await user.click(bar)
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Percent complete')).toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: /Open project/ })).toHaveAttribute('href', expect.stringMatching(/^\/projects\//))
  })

  it('switches bar colors to work type', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule')
    await screen.findByRole('region', { name: 'People board' })
    await user.click(screen.getByRole('button', { name: 'By work type' }))
    expect(screen.getByRole('button', { name: 'By work type' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(screen.getByLabelText('Legend')).getByText('Commissioning')).toBeInTheDocument()
  })
})

describe('editing the people board', () => {
  const DAY = 16

  async function openFor(name: string, persona = 'u-dana-whitfield') {
    const user = userEvent.setup()
    await renderApp('/schedule', persona)
    await screen.findByRole('region', { name: 'People board' })
    await user.type(screen.getByLabelText('Search people'), name)
    return { user, row: screen.getByTestId('schedule-row') }
  }

  const barFor = (row: HTMLElement, a: { title: string; start: string; end: string }) =>
    within(row).getByRole('button', { name: `${a.title} for Jordan Pike, ${formatDate(a.start, 'MMM d')} to ${formatDate(a.end, 'MMM d')}` })

  const boardStart = () => weekStartOf([...read().sprints].sort((a, b) => a.start.localeCompare(b.start))[0].start)

  it('drags a bar to move it, then undoes the move', async () => {
    const { row } = await openFor('Jordan Pike')
    const jordan = read().users.find((u) => u.name === 'Jordan Pike')!
    const target = { ...read().assignments.find((a) => a.userId === jordan.id)! }
    const bar = barFor(row, target)
    fireEvent.pointerDown(bar, { clientX: 200, button: 0, pointerId: 1 })
    fireEvent.pointerMove(bar, { clientX: 200 + DAY * 7, pointerId: 1 })
    expect(within(row).getByRole('status')).toHaveTextContent(formatDate(shiftISO(target.start, 7), 'MMM d'))
    fireEvent.pointerUp(bar, { clientX: 200 + DAY * 7, pointerId: 1 })
    await waitFor(() => expect(read().assignments.find((a) => a.id === target.id)?.start).toBe(shiftISO(target.start, 7)))
    expect(read().activity.some((e) => e.entityId === target.id && e.action === 'moved')).toBe(true)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await userEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(read().assignments.find((a) => a.id === target.id)?.start).toBe(target.start))
  })

  it('drags an edge to resize', async () => {
    const { row } = await openFor('Jordan Pike')
    const jordan = read().users.find((u) => u.name === 'Jordan Pike')!
    const target = { ...read().assignments.find((a) => a.userId === jordan.id)! }
    const bar = barFor(row, target)
    const edge = bar.querySelector('[data-edge="end"]')!
    fireEvent.pointerDown(edge, { clientX: 300, button: 0, pointerId: 2 })
    fireEvent.pointerMove(bar, { clientX: 300 + DAY * 2, pointerId: 2 })
    fireEvent.pointerUp(bar, { clientX: 300 + DAY * 2, pointerId: 2 })
    await waitFor(() => expect(read().assignments.find((a) => a.id === target.id)?.end).toBe(shiftISO(target.end, 2)))
    expect(read().assignments.find((a) => a.id === target.id)?.start).toBe(target.start)
  })

  it('books someone from an empty day', async () => {
    const { user, row } = await openFor('Kavya')
    const kavya = read().users.find((u) => u.name.startsWith('Kavya'))!
    const last = [...read().sprints].sort((a, b) => a.start.localeCompare(b.start)).at(-1)!
    const day = shiftISO(weekStartOf(last.start), 2) // a Wednesday in the last sprint
    const friday = shiftISO(day, 2)
    const before = read().assignments.length
    fireEvent.click(within(row).getByTestId('schedule-track'), { clientX: dayOffset(boardStart(), day) * DAY + 2 })
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('New booking')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Start')).toHaveValue(day)
    expect(within(dialog).getByLabelText('End')).toHaveValue(friday)
    expect(within(dialog).getByLabelText('Person')).toHaveValue(kavya.id)
    await user.click(within(dialog).getByRole('button', { name: '50%' }))
    await user.click(within(dialog).getByRole('button', { name: /^Book/ }))
    await waitFor(() => expect(read().assignments.length).toBe(before + 1))
    expect(read().assignments.at(-1)).toMatchObject({ userId: kavya.id, start: day, end: friday, allocation: 50 })
    expect(await screen.findByText('History')).toBeInTheDocument()
  })

  it('warns inline when a booking over books the person', async () => {
    const { user } = await openFor('Jordan Pike')
    const jordan = read().users.find((u) => u.name === 'Jordan Pike')!
    const busy = read().assignments.find((a) => a.userId === jordan.id && a.allocation === 100 && a.end > shiftISO(a.start, 6))!
    await user.click(screen.getByRole('button', { name: 'New booking' }))
    const dialog = await screen.findByRole('dialog')
    await user.selectOptions(within(dialog).getByLabelText('Person'), jordan.id)
    fireEvent.change(within(dialog).getByLabelText('Start'), { target: { value: busy.start } })
    fireEvent.change(within(dialog).getByLabelText('End'), { target: { value: shiftISO(busy.start, 6) } })
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/Over booked/)
    expect(within(dialog).getByRole('button', { name: 'Book anyway' })).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: '25%' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/Over booked/)
  })

  it('edits and removes a booking from the side sheet', async () => {
    const { user, row } = await openFor('Jordan Pike')
    const jordan = read().users.find((u) => u.name === 'Jordan Pike')!
    const target = { ...read().assignments.find((a) => a.userId === jordan.id)! }
    await user.click(barFor(row, target))
    let dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: /Edit booking/ }))
    dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('switch'))
    await user.click(within(dialog).getByRole('button', { name: /Save changes/ }))
    await waitFor(() => expect(read().assignments.find((a) => a.id === target.id)?.onSite).toBe(!target.onSite))
    dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText(/On site: /)).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: /Remove/ }))
    await waitFor(() => expect(read().assignments.some((a) => a.id === target.id)).toBe(false))
    expect(read().notifications.some((n) => n.userId === jordan.id && n.event === 'assignment.removed')).toBe(true)
  })
})
