import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { pushRange, splitRanges, weekStartOf, workingDaysIn } from '@/data/api'
import { read } from '@/data/store'
import { formatDate, shiftISO } from '@/lib/dates'
import { renderApp } from '@/test/render'
import { DAY_PX, dayOffset } from '../layout'

const TIMELINE = 'Team schedule timeline'
const JORDAN = 'u-jordan-pike'

async function openFor(name: string, persona = 'u-dana-whitfield') {
  const user = userEvent.setup()
  await renderApp('/schedule', persona)
  await screen.findByRole('region', { name: TIMELINE })
  await user.type(screen.getByLabelText('Search people'), name)
  return { user, row: screen.getByTestId('schedule-row') }
}

const boardStart = () => weekStartOf([...read().sprints].sort((a, b) => a.start.localeCompare(b.start))[0].start)
const xOf = (day: string) => dayOffset(boardStart(), day) * DAY_PX + 2

const barFor = (row: HTMLElement, a: { title: string; start: string; end: string }) =>
  within(row).getByRole('button', { name: `${a.title} for Jordan Pike, ${formatDate(a.start, 'MMM d')} to ${formatDate(a.end, 'MMM d')}` })

/** A booking of Jordan's a week or more long, and a working day in its middle */
function longTask() {
  const a = { ...read().assignments.find((x) => x.userId === JORDAN && workingDaysIn(x) >= 5)! }
  return { a, mid: pushRange({ start: a.start, end: a.start }, 2).start }
}

// Full schedule renders: a cold CI shard can take over 5s on the first one, as other schedule tests allow
describe('schedule right click menu', { timeout: 15_000 }, () => {
  it('splits a task at the day clicked, and undo joins it again', async () => {
    const { user, row } = await openFor('Jordan Pike')
    const { a, mid } = longTask()
    fireEvent.contextMenu(barFor(row, a), { clientX: xOf(mid), clientY: 10 })
    const menu = await screen.findByRole('menu')
    await user.click(within(menu).getByRole('menuitem', { name: /Split here/ }))
    await waitFor(() => expect(read().assignments.find((x) => x.id === a.id)?.end).toBe(splitRanges(a, mid)!.first.end))
    const second = read().assignments.find((x) => x.userId === JORDAN && x.start === mid && x.end === a.end && x.title === a.title)
    expect(second).toBeDefined()

    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(read().assignments.find((x) => x.id === a.id)?.end).toBe(a.end))
    expect(read().assignments.some((x) => x.id === second!.id)).toBe(false)
  })

  it('inserts a task in the middle of another and pushes the rest out', async () => {
    const { user, row } = await openFor('Jordan Pike')
    const { a, mid } = longTask()
    fireEvent.contextMenu(barFor(row, a), { clientX: xOf(mid), clientY: 10 })
    await user.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: /Insert booking here/ }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Insert booking')).toBeInTheDocument()
    expect(within(dialog).getByRole('radio', { name: 'Push the rest' })).toHaveAttribute('aria-checked', 'true')
    expect(within(dialog).getByLabelText('Start')).toHaveValue(mid)
    expect(within(dialog).getByText(/splits at the new start/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: /^Insert/ }))

    await waitFor(() => expect(read().assignments.find((x) => x.id === a.id)?.end).toBe(splitRanges(a, mid)!.first.end))
    const inserted = read().assignments.find((x) => x.userId === JORDAN && x.start === mid && x.id !== a.id)!
    expect(inserted).toBeDefined()
    // The rest of the split task starts after the new one
    const rest = read().assignments.find((x) => x.userId === JORDAN && x.title === a.title && x.start > inserted.end && x.id !== a.id)
    expect(rest).toBeDefined()
  })

  it('copies, pastes and duplicates with the keyboard', async () => {
    const { row } = await openFor('Jordan Pike')
    const { a } = longTask()
    const bar = barFor(row, a)
    fireEvent.pointerMove(bar, { clientX: xOf(a.start) })
    fireEvent.keyDown(document.body, { key: 'c', ctrlKey: true })
    expect(await screen.findByText('Copied')).toBeInTheDocument()

    // Paste on an empty day in the last sprint
    const last = [...read().sprints].sort((x, y) => x.start.localeCompare(y.start)).at(-1)!
    const day = shiftISO(weekStartOf(last.start), 1)
    const track = within(row).getByTestId('schedule-track')
    const before = read().assignments.length
    fireEvent.pointerMove(track, { clientX: xOf(day) })
    fireEvent.keyDown(document.body, { key: 'v', ctrlKey: true })
    await waitFor(() => expect(read().assignments.length).toBe(before + 1))
    expect(read().assignments.at(-1)).toMatchObject({ userId: JORDAN, start: day, title: a.title, projectId: a.projectId, status: 'Planned', percentComplete: 0 })
    expect(workingDaysIn(read().assignments.at(-1)!)).toBe(workingDaysIn(a))

    fireEvent.pointerMove(bar, { clientX: xOf(a.start) })
    fireEvent.keyDown(document.body, { key: 'd', ctrlKey: true })
    await waitFor(() => expect(read().assignments.length).toBe(before + 2))
    const dup = read().assignments.at(-1)!
    expect(dup.start > a.end).toBe(true)
    expect(dup.title).toBe(a.title)
  })

  it('offers paste in the menu and in the new task sheet', async () => {
    const { user, row } = await openFor('Jordan Pike')
    const { a } = longTask()
    fireEvent.contextMenu(barFor(row, a), { clientX: xOf(a.start), clientY: 10 })
    await user.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: /Copy/ }))

    const last = [...read().sprints].sort((x, y) => x.start.localeCompare(y.start)).at(-1)!
    const day = shiftISO(weekStartOf(last.start), 2)
    fireEvent.contextMenu(within(row).getByTestId('schedule-track'), { clientX: xOf(day), clientY: 10 })
    const menu = await screen.findByRole('menu')
    expect(within(menu).getByRole('menuitem', { name: /Paste here/ })).toBeInTheDocument()
    await user.click(within(menu).getByRole('menuitem', { name: /New booking here/ }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: /Use copied booking/ }))
    expect(within(dialog).getByLabelText('Booking name')).toHaveValue(a.title)
    expect(within(dialog).getByLabelText('Start')).toHaveValue(day)
  })

  it('leaves the browser menu alone for people who do not manage the schedule', async () => {
    const { row } = await openFor('Jordan Pike', 'u-marcus-bell')
    const track = within(row).getByTestId('schedule-track')
    fireEvent.contextMenu(track, { clientX: 50, clientY: 10 })
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByRole('menu')).toBeNull()
  })
})
