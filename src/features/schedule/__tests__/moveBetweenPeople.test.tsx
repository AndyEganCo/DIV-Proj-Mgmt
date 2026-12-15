import { selectOption } from '@/test/selectOption'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { read } from '@/data/store'
import { formatDate, shiftISO, todayISO } from '@/lib/dates'
import { DAY_PX, freeLane, packLanes } from '../layout'
import { renderApp } from '@/test/render'

const TIMELINE = 'Team schedule timeline'

/** jsdom has no layout: say which row's track is under the pointer */
function pointAt(track: HTMLElement | null) {
  document.elementsFromPoint = () => (track ? [track] : [])
}

const trackOf = (userId: string) => document.querySelector<HTMLElement>(`[data-drop-user="${userId}"]`)!

const barOf = (a: { title: string; start: string; end: string }, name: string) =>
  screen.getByRole('button', { name: `${a.title} for ${name}, ${formatDate(a.start, 'MMM d')} to ${formatDate(a.end, 'MMM d')}` })

describe('moving a booking to another person', () => {
  afterEach(() => {
    // @ts-expect-error jsdom has none of its own
    delete document.elementsFromPoint
  })

  const jordanTask = () => ({ ...read().assignments.find((a) => a.userId === 'u-jordan-pike' && a.end < todayISO())! })

  it('drags a bar onto another person with a preview, then undoes it', async () => {
    await renderApp('/schedule', 'u-dana-whitfield')
    await screen.findByRole('region', { name: TIMELINE })
    const task = jordanTask()
    const other = read().users.find((u) => u.id !== 'u-jordan-pike' && document.querySelector(`[data-drop-user="${u.id}"]`))!
    const bar = barOf(task, 'Jordan Pike')

    fireEvent.pointerDown(bar, { clientX: 200, clientY: 200, button: 0, pointerId: 1 })
    pointAt(trackOf(other.id))
    fireEvent.pointerMove(bar, { clientX: 200 + DAY_PX * 2, clientY: 260, pointerId: 1 })

    const target = trackOf(other.id)
    expect(within(target).getByTestId('drop-preview')).toHaveTextContent(task.title)
    expect(within(target).getByRole('status')).toHaveTextContent(`To ${other.name.split(' ')[0]}, ${formatDate(shiftISO(task.start, 2), 'MMM d')}`)

    fireEvent.pointerUp(bar, { clientX: 200 + DAY_PX * 2, clientY: 260, pointerId: 1 })
    await waitFor(() => expect(read().assignments.find((a) => a.id === task.id)).toMatchObject({ userId: other.id, start: shiftISO(task.start, 2) }))
    expect(read().activity.some((e) => e.entityId === task.id && e.field === 'userId')).toBe(true)
    expect(screen.queryByTestId('drop-preview')).not.toBeInTheDocument()

    await userEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(read().assignments.find((a) => a.id === task.id)).toMatchObject({ userId: 'u-jordan-pike', start: task.start, end: task.end }))
    // Renders the whole team schedule twice (drop, then undo): over the 5 second default on a busy CI runner
  }, 20_000)

  it('moving up and down over its own row only changes dates', async () => {
    await renderApp('/schedule', 'u-dana-whitfield')
    await screen.findByRole('region', { name: TIMELINE })
    const task = jordanTask()
    const bar = barOf(task, 'Jordan Pike')
    fireEvent.pointerDown(bar, { clientX: 200, clientY: 200, button: 0, pointerId: 2 })
    pointAt(trackOf('u-jordan-pike'))
    fireEvent.pointerMove(bar, { clientX: 200 + DAY_PX * 7, clientY: 204, pointerId: 2 })
    fireEvent.pointerUp(bar, { clientX: 200 + DAY_PX * 7, clientY: 204, pointerId: 2 })
    await waitFor(() => expect(read().assignments.find((a) => a.id === task.id)).toMatchObject({ userId: 'u-jordan-pike', start: shiftISO(task.start, 7) }))
  })

  it('a team lead cannot drop work on someone outside their team', async () => {
    const db = read()
    const team = db.teams.find((t) => t.leadId && db.assignments.some((a) => a.userId === t.leadId && a.end < todayISO()))!
    const lead = db.users.find((u) => u.id === team.leadId)!
    const task = { ...db.assignments.find((a) => a.userId === lead.id && a.end < todayISO())! }
    const user = userEvent.setup()
    await renderApp('/schedule', lead.id)
    await screen.findByRole('region', { name: TIMELINE })
    // Widen the view so people outside the team are on screen
    await user.click(screen.getByRole('button', { name: 'Filters' }))
    await selectOption(user, await screen.findByLabelText('Show'), 'everyone')
    await user.keyboard('{Escape}')
    const outsider = read().users.find((u) => u.teamId && u.teamId !== team.id && document.querySelector(`[data-drop-user="${u.id}"]`))
    expect(outsider).toBeTruthy()
    if (!outsider) return
    const bar = barOf(task, lead.name)
    fireEvent.pointerDown(bar, { clientX: 200, clientY: 200, button: 0, pointerId: 3 })
    pointAt(trackOf(outsider.id))
    fireEvent.pointerMove(bar, { clientX: 200, clientY: 300, pointerId: 3 })
    expect(within(trackOf(outsider.id)).getByRole('status')).toHaveTextContent(`You can't move work to ${outsider.name}`)
    fireEvent.pointerUp(bar, { clientX: 200, clientY: 300, pointerId: 3 })
    await new Promise((r) => setTimeout(r, 50))
    expect(read().assignments.find((a) => a.id === task.id)?.userId).toBe(lead.id)
  })
})

describe('freeLane', () => {
  it('puts a carried bar in the first lane with room, else the top', () => {
    const items = [
      { id: 'a', start: '2026-12-07', end: '2026-12-11' },
      { id: 'b', start: '2026-12-09', end: '2026-12-15' },
    ]
    const { lanes } = packLanes(items)
    expect(freeLane(items, lanes, { start: '2026-12-08', end: '2026-12-08' })).toBe(1)
    expect(freeLane(items, lanes, { start: '2026-12-16', end: '2026-12-18' })).toBe(0)
    expect(freeLane(items, lanes, { start: '2026-12-10', end: '2026-12-10' })).toBe(0)
  })
})
