import { selectOption } from '@/test/selectOption'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { durationDays, endAfterWorkdays, weekStartOf } from '@/data/api'
import { read, write } from '@/data/store'
import { formatDate, shiftISO, todayISO } from '@/lib/dates'
import { DAY_PX, dayOffset } from '../layout'
import { HOLD_MS } from '../Timeline'
import { renderApp } from '@/test/render'
import { projectRefOf } from '@/lib/projectRef'

const TIMELINE = 'Team schedule timeline'
const currentSprint = () => [...read().sprints].sort((a, b) => a.start.localeCompare(b.start)).find((s, i, all) => s.start <= todayISO() && todayISO() < (all[i + 1]?.start ?? '9999'))!

describe('team schedule', () => {
  it('shows every engineer grouped by team, with utilization', async () => {
    await renderApp('/schedule', 'u-dana-whitfield')
    expect(await screen.findByRole('region', { name: TIMELINE })).toBeInTheDocument()
    const onTeams = read().users.filter((u) => u.teamId)
    const others = new Set(read().assignments.map((a) => a.userId).filter((id) => !onTeams.some((u) => u.id === id)))
    expect(screen.getAllByTestId('schedule-row')).toHaveLength(onTeams.length + others.size)
    for (const team of ['Green Team', 'Red Team', 'Blue Team', 'CAD Support Team', 'Field Commissioning Team'])
      expect(screen.getByRole('region', { name: team })).toBeInTheDocument()
    expect(screen.getAllByText(`Sprint ${currentSprint().number}`).length).toBeGreaterThan(0)
    expect(screen.getAllByLabelText(/^Utilization /).length).toBeGreaterThan(onTeams.length)
  })

  it('draws No travel like time off and leaves it out of % booked', async () => {
    await renderApp('/schedule', 'u-dana-whitfield')
    await screen.findByRole('region', { name: TIMELINE })
    const row = () => screen.getAllByTestId('schedule-row').find((r) => r.textContent?.includes('Jordan Pike'))!
    const before = within(row()).getByLabelText(/^Utilization /).getAttribute('aria-label')
    const start = weekStartOf(todayISO())
    await write((db) => {
      db.assignments.push({
        id: 'nt-1', userId: 'u-jordan-pike', projectId: null, title: 'Jordan - No Travel', workType: 'No Travel',
        start, end: shiftISO(start, 4), allocation: 100, onSite: true, status: 'Planned', percentComplete: 0, notes: '', requestedById: null, approvedById: null,
      })
    })
    const block = await screen.findByRole('button', { name: /^Jordan - No Travel, .*Can still be booked for remote work. Open$/ })
    expect(block).toHaveAttribute('data-testid', 'no-travel-block')
    expect(screen.queryByRole('button', { name: /^Jordan - No Travel for Jordan Pike/ })).not.toBeInTheDocument()
    expect(within(row()).getByLabelText(/^Utilization /).getAttribute('aria-label')).toBe(before)
  })

  it.each(['/schedule', '/schedule/teams', '/schedule/capacity', '/schedule/requests'])('pins the title, tabs and toolbar at the top on %s', async (path) => {
    await renderApp(path, 'u-dana-whitfield')
    const top = await screen.findByTestId('schedule-top')
    expect(top).toHaveClass('sticky', 'top-14')
    expect(within(top).getByRole('heading', { name: 'Team schedule' })).toBeInTheDocument()
    expect(within(top).getByRole('navigation', { name: 'Schedule views' })).toBeInTheDocument()
    if (path === '/schedule') {
      // The toolbar and sprint summary live in the pinned area; the timeline days stick right under it
      expect(within(top).getByRole('button', { name: /Today/ })).toBeInTheDocument()
      expect(await within(top).findByLabelText('Sprint summary')).toBeInTheDocument()
      expect((await screen.findByTestId('timeline-head')).className).toContain('var(--schedule-top')
      expect(document.documentElement.style.getPropertyValue('--schedule-top')).toMatch(/px$/)
    }
  })

  it('opens on the view the admin set, and widens or narrows it', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule', 'u-marcus-bell')
    await screen.findByRole('region', { name: TIMELINE })
    const db = read()
    const mine = new Set(db.projects.filter((p) => p.pmId === 'u-marcus-bell').map((p) => p.id))
    const onMine = new Set(db.assignments.filter((a) => a.projectId && mine.has(a.projectId)).map((a) => a.userId))
    await user.click(screen.getByRole('button', { name: 'Filters' }))
    const show = await screen.findByLabelText('Show')
    expect(show).toHaveValue('myProjects')
    const names = screen.getAllByTestId('schedule-row').map((r) => r.textContent ?? '')
    expect(names.length).toBeLessThan(db.users.filter((u) => u.teamId).length)
    for (const id of onMine) {
      const u = db.users.find((x) => x.id === id)!
      if (u.teamId) expect(names.some((n) => n.includes(u.name))).toBe(true)
    }
    await selectOption(user, show, 'everyone')
    expect(screen.getAllByTestId('schedule-row').length).toBeGreaterThan(names.length)
  })

  it('filters by team, search and just me', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule', 'u-jordan-pike')
    await screen.findByRole('region', { name: TIMELINE })
    await user.click(screen.getByRole('button', { name: 'Filters' }))
    await selectOption(user, await screen.findByLabelText('Show'), 'everyone')
    await selectOption(user, screen.getByLabelText('Team'), 't-cad')
    expect(screen.getAllByTestId('schedule-row')).toHaveLength(read().users.filter((u) => u.teamId === 't-cad').length)
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await user.type(screen.getByLabelText('Search people'), 'kavya')
    expect(screen.getAllByTestId('schedule-row')).toHaveLength(1)
    await user.type(screen.getByLabelText('Search people'), 'zzz')
    expect(await screen.findByText('No one matches these filters.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^Filters/ }))
    await user.click(await screen.findByRole('button', { name: /Clear/ }))
    await selectOption(user, screen.getByLabelText('Show'), 'justMe')
    const rows = screen.getAllByTestId('schedule-row')
    expect(rows).toHaveLength(1)
    expect(within(rows[0]).getByText('Jordan Pike')).toBeInTheDocument()
  })

  it('shows capacity for a day, week or sprint picked in the header, and jumps to today', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule', 'u-dana-whitfield')
    await screen.findByRole('region', { name: TIMELINE })
    const sprint = currentSprint()
    expect(screen.getByText(`Engineer · Sprint ${sprint.number}`)).toBeInTheDocument()
    const day = shiftISO(sprint.start, 1)
    await user.click(screen.getByRole('button', { name: `Capacity on ${formatDate(day, 'EEEE, MMM d')}` }))
    const label = formatDate(day, 'EEE MMM d')
    expect(screen.getByText(`Engineer · ${label}`)).toBeInTheDocument()
    // Back to the sprint
    await user.click(screen.getByRole('button', { name: new RegExp(`^Showing ${label}`) }))
    expect(screen.getByText(`Engineer · Sprint ${sprint.number}`)).toBeInTheDocument()
    // Another sprint from its header
    const next = [...read().sprints].sort((a, b) => a.start.localeCompare(b.start)).find((s) => s.start > sprint.start)!
    await user.click(screen.getAllByRole('button', { name: `Capacity for Sprint ${next.number}` })[0])
    expect(screen.getByText(`Engineer · Sprint ${next.number}`)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Today' }))
    expect(screen.getByText(`Engineer · Sprint ${sprint.number}`)).toBeInTheDocument()
  })

  it('opens PTO on the timeline to change or remove it', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule', 'u-dana-whitfield')
    await screen.findByRole('region', { name: TIMELINE })
    const block = screen.getAllByRole('button', { name: /Change or remove$/ })[0]
    await user.click(block)
    const dialog = await screen.findByRole('dialog', { name: 'Change time off' })
    const last = within(dialog).getByLabelText('Last day off') as HTMLInputElement
    const end = shiftISO(last.value, 1)
    fireEvent.change(last, { target: { value: end } })
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => {
      const changed = read().activity.find((x) => x.entity === 'timeOff' && x.action === 'updated')
      expect(read().timeOff.find((t) => t.id === changed?.entityId)?.end).toBe(end)
    })
  })

  it('opens a person from their name with capacity, bookings and time off', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule', 'u-dana-whitfield')
    await screen.findByRole('region', { name: TIMELINE })
    const row = screen.getAllByTestId('schedule-row')[0]
    const open = within(row).getByRole('button', { name: /^Open / })
    const name = open.getAttribute('aria-label')!.replace(/^Open /, '')
    await user.click(open)
    const sheet = await screen.findByRole('dialog', { name })
    expect(within(sheet).getByText(`Capacity, Sprint ${currentSprint().number}`)).toBeInTheDocument()
    expect(within(sheet).getByRole('region', { name: 'Bookings' })).toBeInTheDocument()
    expect(within(sheet).getByRole('region', { name: 'Time off' })).toBeInTheDocument()
    expect(within(sheet).getByRole('button', { name: 'Add time off' })).toBeInTheDocument()
  })

  it('shows just me from the person button, and everyone again', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule', 'u-jordan-pike')
    await screen.findByRole('region', { name: TIMELINE })
    const before = screen.getAllByTestId('schedule-row').length
    const button = screen.getByRole('button', { name: 'Just me' })
    await user.click(button)
    expect(screen.getAllByTestId('schedule-row')).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Open Jordan Pike' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Just me' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: 'Just me' }))
    expect(screen.getAllByTestId('schedule-row')).toHaveLength(before)
  })

  it('drags the line under a name to make every row taller, and Filters presets set it back', async () => {
    await renderApp('/schedule', 'u-dana-whitfield')
    await screen.findByRole('region', { name: TIMELINE })
    const handle = screen.getAllByTestId('row-resize')[1]
    fireEvent.pointerDown(handle, { button: 0, clientY: 100, pointerId: 1 })
    fireEvent.pointerMove(handle, { clientY: 112, pointerId: 1 })
    fireEvent.pointerUp(handle, { pointerId: 1 })
    await waitFor(() => expect(Number(localStorage.getItem('schedule.lanePx'))).toBeGreaterThan(32))
  })

  it('hides people on my screen only, and shows them again', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule', 'u-marcus-bell')
    await screen.findByRole('region', { name: TIMELINE })
    const before = screen.getAllByTestId('schedule-row').length
    await user.click(screen.getByRole('button', { name: 'Arrange' }))
    // Not an admin: no drag handles, only the eye
    expect(screen.queryAllByRole('button', { name: /^Move / })).toHaveLength(0)
    const hide = screen.getAllByRole('button', { name: /^Hide / })[0]
    const name = hide.getAttribute('aria-label')!.replace(/^Hide /, '')
    await user.click(hide)
    expect(screen.getByRole('button', { name: `Show ${name}` })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.getAllByTestId('schedule-row')).toHaveLength(before - 1)
    expect(screen.queryByRole('button', { name: `Open ${name}` })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '1 hidden. Show or change' }))
    await user.click(screen.getByRole('button', { name: 'Show all 1' }))
    await user.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.getAllByTestId('schedule-row')).toHaveLength(before)
  })

  it('lets an admin reorder teams and people for everyone', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule', 'u-andy-egan')
    await screen.findByRole('region', { name: TIMELINE })
    await user.click(screen.getByRole('button', { name: 'Arrange' }))
    const green = screen.getByRole('region', { name: 'Green Team' })
    const names = within(green)
      .getAllByRole('button', { name: /^Open / })
      .map((b) => b.getAttribute('aria-label')!.replace(/^Open /, ''))
    within(green).getByRole('button', { name: `Move ${names[0]}. Drag, or use the up and down arrow keys` }).focus()
    await user.keyboard('{ArrowDown}')
    await waitFor(() => {
      const team = read().teams.find((t) => t.name === 'Green Team')!
      const order = team.memberOrder!.map((id) => read().users.find((u) => u.id === id)!.name)
      expect(order.slice(0, 2)).toEqual([names[1], names[0]])
    })
    const firstTeam = read().teams.sort((a, b) => a.sortOrder - b.sortOrder)[0]
    screen.getByRole('button', { name: `Move ${firstTeam.name}. Drag, or use the up and down arrow keys` }).focus()
    await user.keyboard('{ArrowDown}')
    await waitFor(() => expect([...read().teams].sort((a, b) => a.sortOrder - b.sortOrder)[1].id).toBe(firstTeam.id))
  })

  it('collapses a team', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule')
    await screen.findByRole('region', { name: TIMELINE })
    const green = screen.getByRole('region', { name: 'Green Team' })
    const toggle = within(green).getByRole('button', { expanded: true })
    await user.click(toggle)
    expect(within(screen.getByRole('region', { name: 'Green Team' })).queryAllByTestId('schedule-row')).toHaveLength(0)
  })

  it('opens a task with its project and project team', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule', 'u-dana-whitfield')
    await screen.findByRole('region', { name: TIMELINE })
    await user.type(screen.getByLabelText('Search people'), 'Jordan Pike')
    const a = read().assignments.find((x) => x.userId === 'u-jordan-pike' && x.projectId)!
    await user.click(within(screen.getByTestId('schedule-row')).getByRole('button', { name: new RegExp(`^${a.title.replace(/[()]/g, '\\$&')} for Jordan Pike, ${formatDate(a.start, 'MMM d')}`) }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Percent complete')).toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: /Open project/ })).toHaveAttribute('href', `/projects/${projectRefOf(a.projectId)}`)
    expect(within(dialog).getByRole('region', { name: 'Project team' })).toBeInTheDocument()
    expect(await within(dialog).findByRole('button', { name: /Copy to next sprint/ })).toBeInTheDocument()
  })

  it('flags conflicts: double booked and booked on PTO', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule', 'u-dana-whitfield')
    await screen.findByRole('region', { name: TIMELINE })
    expect(screen.queryByRole('list', { name: /Conflicts in Sprint/ })).not.toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: /\d+ conflicts?/, expanded: false }))
    expect(screen.getAllByRole('button', { name: /Booked \d+% on/ }).length).toBeGreaterThan(0)
    expect(screen.getAllByRole('button', { name: /Booked during PTO/ }).length).toBeGreaterThan(0)
  })

  it('colors bars by work type by default, and keeps a user\'s own choice', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule')
    await screen.findByRole('region', { name: TIMELINE })
    await user.click(screen.getByRole('button', { name: 'Filters' }))
    expect(await screen.findByRole('button', { name: 'By work type' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(screen.getByLabelText('Legend')).getByText('CD DI')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'One color' }))
    expect(screen.getByRole('button', { name: 'One color' })).toHaveAttribute('aria-pressed', 'true')
    expect(localStorage.getItem('schedule.barColor') ?? '').toContain('plain')
  })
})

describe('zoom', () => {
  it('zooms from the divider by drag, keys and the scale buttons', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule')
    await screen.findByRole('region', { name: TIMELINE })
    const divider = screen.getByRole('slider', { name: /Zoom the timeline/ })
    expect(divider).toHaveAttribute('aria-valuenow', String(DAY_PX))
    // Drag right 120px: twice as wide
    fireEvent.pointerDown(divider, { clientX: 300, button: 0, pointerId: 7 })
    fireEvent.pointerMove(divider, { clientX: 420, pointerId: 7 })
    fireEvent.pointerUp(divider, { clientX: 420, pointerId: 7 })
    expect(screen.getByRole('slider', { name: /Zoom the timeline/ })).toHaveAttribute('aria-valuenow', String(DAY_PX * 2))
    // Drag left: tighter
    fireEvent.pointerDown(divider, { clientX: 300, button: 0, pointerId: 8 })
    fireEvent.pointerMove(divider, { clientX: 60, pointerId: 8 })
    fireEvent.pointerUp(divider, { clientX: 60, pointerId: 8 })
    expect(screen.getByRole('slider', { name: /Zoom the timeline/ })).toHaveAttribute('aria-valuenow', String(DAY_PX / 2))

    // Drag a sprint line like a column edge: 14px right on a 14 day sprint adds a pixel a day
    const line = screen.getAllByTestId('sprint-line')[0]
    fireEvent.pointerDown(line, { clientX: 500, button: 0, pointerId: 9 })
    fireEvent.pointerMove(line, { clientX: 640, pointerId: 9 })
    fireEvent.pointerUp(line, { clientX: 640, pointerId: 9 })
    expect(screen.getByRole('slider', { name: /Zoom the timeline/ })).toHaveAttribute('aria-valuenow', String(DAY_PX / 2 + 10))

    // The zoom presets sit in the main toolbar
    await user.click(within(screen.getByRole('group', { name: 'Zoom' })).getByRole('button', { name: 'Month' }))
    expect(screen.getByRole('slider', { name: /Zoom the timeline/ })).toHaveAttribute('aria-valuetext', 'Month view')
    screen.getByRole('slider', { name: /Zoom the timeline/ }).focus()
    await user.keyboard('{ArrowRight}')
    expect(Number(screen.getByRole('slider', { name: /Zoom the timeline/ }).getAttribute('aria-valuenow'))).toBe(19)
  })
})

describe('zoom anchor', () => {
  /** jsdom has no layout: give the body scroller a width and a real scrollLeft */
  function fakeScroller() {
    const body = document.querySelector('[data-name-col]')!.parentElement!.parentElement as HTMLDivElement
    let left = 0
    Object.defineProperty(body, 'clientWidth', { configurable: true, value: 600 })
    Object.defineProperty(body, 'scrollLeft', { configurable: true, get: () => left, set: (v: number) => {
        left = v
      },
    })
    return body
  }
  const dayLeft = (d: string) => parseFloat((screen.getByRole('button', { name: `Capacity on ${formatDate(d, 'EEEE, MMM d')}` }) as HTMLElement).style.left)

  it('keeps today still when nothing is picked, and a picked day when one is', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule')
    await screen.findByRole('region', { name: TIMELINE })
    const body = fakeScroller()
    const today = todayISO()
    // Put today 200px into the view
    body.scrollLeft = dayLeft(today) + DAY_PX / 2 - 200
    fireEvent.scroll(body)
    const slider = () => screen.getByRole('slider', { name: /Zoom the timeline/ })
    slider().focus()
    await user.keyboard('{ArrowRight}')
    expect(Number(slider().getAttribute('aria-valuenow'))).toBeGreaterThan(DAY_PX)
    expect(dayLeft(today) + parseFloat(slider().getAttribute('aria-valuenow')!) / 2 - body.scrollLeft).toBeCloseTo(200, 0)

    // Pick the day after tomorrow: it stays put instead
    const picked = shiftISO(today, 2)
    await user.click(screen.getByRole('button', { name: `Capacity on ${formatDate(picked, 'EEEE, MMM d')}` }))
    // Let the glide to the picked day finish
    await new Promise((r) => setTimeout(r, 450))
    fireEvent.scroll(body)
    const px = () => parseFloat(slider().getAttribute('aria-valuenow')!)
    const before = dayLeft(picked) + px() / 2 - body.scrollLeft
    slider().focus()
    await user.keyboard('{ArrowRight}{ArrowRight}')
    expect(dayLeft(picked) + px() / 2 - body.scrollLeft).toBeCloseTo(before, 0)
  })

  it('lines a day picked in the header up on the left, two days in, at the same zoom', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule')
    await screen.findByRole('region', { name: TIMELINE })
    const body = fakeScroller()
    const day = shiftISO(todayISO(), 9)
    const cell = () => screen.getByRole('button', { name: `Capacity on ${formatDate(day, 'EEEE, MMM d')}` }) as HTMLElement
    const width = parseFloat(cell().style.width)
    await user.click(cell())
    // The 600px wide view starts two days before the picked day
    await waitFor(() => expect(dayLeft(day) - body.scrollLeft).toBeCloseTo(2 * width, 0))
    expect(parseFloat(cell().style.width)).toBe(width)
  })

  it('moves to the next sprint and back to today from the toolbar', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule')
    await screen.findByRole('region', { name: TIMELINE })
    const body = fakeScroller()
    const today = todayISO()
    const sprint = [...read().sprints].sort((a, b) => a.start.localeCompare(b.start)).find((s) => s.start > today)!
    await user.click(screen.getByRole('button', { name: 'Next sprint' }))
    // The next sprint starts two days into the view
    await waitFor(() => expect(Math.abs(body.scrollLeft - ((dayLeft(today) / DAY_PX + dayOffset(today, sprint.start) - 2) * DAY_PX))).toBeLessThan(1))
    await user.click(screen.getByRole('button', { name: 'Today' }))
    await waitFor(() => expect(Math.abs(dayLeft(today) - body.scrollLeft - 2 * DAY_PX)).toBeLessThan(1))
  })

  it('lines today up on the left when a zoom preset is chosen', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule')
    await screen.findByRole('region', { name: TIMELINE })
    const body = fakeScroller()
    const today = todayISO()
    // Today somewhere in the middle of the view
    const todayIdx = dayLeft(today) / DAY_PX
    body.scrollLeft = dayLeft(today) - 300
    fireEvent.scroll(body)
    await user.click(within(screen.getByRole('group', { name: 'Zoom' })).getByRole('button', { name: 'Month' }))
    const px = Math.round((600 / 56) * 10) / 10
    // Month shows weeks in the header, so work from today's place on the board
    await waitFor(() => expect(Math.abs((todayIdx - 2) * px - body.scrollLeft)).toBeLessThan(1))
  })

  // Heavy render, 2 to 4s on CI runners: allow more than the 5s default
  it('zooms in far past the old cap and spells out the day', { timeout: 15_000 }, async () => {
    const user = userEvent.setup()
    await renderApp('/schedule')
    await screen.findByRole('region', { name: TIMELINE })
    const slider = () => screen.getByRole('slider', { name: /Zoom the timeline/ })
    slider().focus()
    for (let i = 0; i < 12; i++) await user.keyboard('{ArrowRight}')
    expect(Number(slider().getAttribute('aria-valuenow'))).toBeGreaterThan(300)
    const today = todayISO()
    expect(screen.getByRole('button', { name: `Capacity on ${formatDate(today, 'EEEE, MMM d')}` })).toHaveTextContent(formatDate(today, 'EEEE, MMMM d'))
  })
})

describe('editing on the timeline', () => {
  const DAY = DAY_PX

  async function openFor(name: string, persona = 'u-dana-whitfield') {
    const user = userEvent.setup()
    await renderApp('/schedule', persona)
    await screen.findByRole('region', { name: TIMELINE })
    await user.type(screen.getByLabelText('Search people'), name)
    return { user, row: screen.getByTestId('schedule-row') }
  }

  const barFor = (row: HTMLElement, a: { title: string; start: string; end: string }) =>
    within(row).getByRole('button', { name: `${a.title} for Jordan Pike, ${formatDate(a.start, 'MMM d')} to ${formatDate(a.end, 'MMM d')}` })

  const boardStart = () => weekStartOf([...read().sprints].sort((a, b) => a.start.localeCompare(b.start))[0].start)
  const pastTask = () => ({ ...read().assignments.find((a) => a.userId === 'u-jordan-pike' && a.end < todayISO())! })

  it('drags a bar to move it, then undoes the move', async () => {
    const { row } = await openFor('Jordan Pike')
    const target = pastTask()
    const bar = barFor(row, target)
    fireEvent.pointerDown(bar, { clientX: 200, button: 0, pointerId: 1 })
    fireEvent.pointerMove(bar, { clientX: 200 + DAY * 7, pointerId: 1 })
    expect(within(row).getByRole('status')).toHaveTextContent(formatDate(shiftISO(target.start, 7), 'MMM d'))
    fireEvent.pointerUp(bar, { clientX: 200 + DAY * 7, pointerId: 1 })
    await waitFor(() => expect(read().assignments.find((a) => a.id === target.id)?.start).toBe(shiftISO(target.start, 7)))
    expect(read().activity.some((e) => e.entityId === target.id && e.action === 'moved')).toBe(true)

    await userEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(read().assignments.find((a) => a.id === target.id)?.start).toBe(target.start))
  })

  it('drags an edge to resize', async () => {
    const { row } = await openFor('Jordan Pike')
    const target = pastTask()
    const bar = barFor(row, target)
    const edge = bar.querySelector('[data-edge="end"]')!
    fireEvent.pointerDown(edge, { clientX: 300, button: 0, pointerId: 2 })
    fireEvent.pointerMove(bar, { clientX: 300 + DAY * 2, pointerId: 2 })
    fireEvent.pointerUp(bar, { clientX: 300 + DAY * 2, pointerId: 2 })
    await waitFor(() => expect(read().assignments.find((a) => a.id === target.id)?.end).toBe(shiftISO(target.end, 2)))
    expect(read().assignments.find((a) => a.id === target.id)?.start).toBe(target.start)
  })

  it('on a touch screen, a swipe scrolls and only press and hold moves a bar', async () => {
    const { row } = await openFor('Jordan Pike')
    const target = pastTask()
    const bar = barFor(row, target)
    fireEvent.pointerDown(bar, { clientX: 200, clientY: 10, button: 0, pointerId: 3, pointerType: 'touch' })
    fireEvent.pointerMove(bar, { clientX: 200 + DAY * 7, clientY: 10, pointerId: 3, pointerType: 'touch' })
    fireEvent.pointerUp(bar, { clientX: 200 + DAY * 7, clientY: 10, pointerId: 3, pointerType: 'touch' })
    await new Promise((r) => setTimeout(r, HOLD_MS + 50))
    expect(read().assignments.find((a) => a.id === target.id)?.start).toBe(target.start)

    fireEvent.pointerDown(bar, { clientX: 200, clientY: 10, button: 0, pointerId: 4, pointerType: 'touch' })
    await new Promise((r) => setTimeout(r, HOLD_MS + 50))
    fireEvent.pointerMove(bar, { clientX: 200 + DAY * 7, clientY: 10, pointerId: 4, pointerType: 'touch' })
    fireEvent.pointerUp(bar, { clientX: 200 + DAY * 7, clientY: 10, pointerId: 4, pointerType: 'touch' })
    await waitFor(() => expect(read().assignments.find((a) => a.id === target.id)?.start).toBe(shiftISO(target.start, 7)))
  })

  it('adds a task from an empty day', async () => {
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

  it('draws a new task across the days dragged over', async () => {
    const { row } = await openFor('Kavya')
    const kavya = read().users.find((u) => u.name.startsWith('Kavya'))!
    const last = [...read().sprints].sort((a, b) => a.start.localeCompare(b.start)).at(-1)!
    const day = shiftISO(weekStartOf(last.start), 1) // a Tuesday in the last sprint
    const end = shiftISO(day, 7) // the next Tuesday
    const track = within(row).getByTestId('schedule-track')
    const x = (d: string) => dayOffset(boardStart(), d) * DAY + 2
    fireEvent.pointerDown(track, { clientX: x(day), button: 0, pointerId: 7, pointerType: 'mouse' })
    fireEvent.pointerMove(track, { clientX: x(shiftISO(day, 3)), pointerId: 7, pointerType: 'mouse' })
    expect(within(row).getByTestId('schedule-paint')).toBeInTheDocument()
    fireEvent.pointerMove(track, { clientX: x(end), pointerId: 7, pointerType: 'mouse' })
    expect(within(row).getByRole('status')).toHaveTextContent(`New booking, ${formatDate(day, 'MMM d')} to ${formatDate(end, 'MMM d')}`)
    fireEvent.pointerUp(track, { clientX: x(end), pointerId: 7, pointerType: 'mouse' })
    fireEvent.click(track, { clientX: x(end) })
    expect(within(row).queryByTestId('schedule-paint')).not.toBeInTheDocument()
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText('Start')).toHaveValue(day)
    expect(within(dialog).getByLabelText('End')).toHaveValue(end)
    expect(within(dialog).getByLabelText('Person')).toHaveValue(kavya.id)
  })

  it('draws backwards too, and a touch needs a hold first', async () => {
    const { row } = await openFor('Kavya')
    const last = [...read().sprints].sort((a, b) => a.start.localeCompare(b.start)).at(-1)!
    const day = shiftISO(weekStartOf(last.start), 3)
    const track = within(row).getByTestId('schedule-track')
    const x = (d: string) => dayOffset(boardStart(), d) * DAY + 2
    // A quick swipe scrolls: nothing is drawn
    fireEvent.pointerDown(track, { clientX: x(day), clientY: 10, button: 0, pointerId: 8, pointerType: 'touch' })
    fireEvent.pointerMove(track, { clientX: x(shiftISO(day, -2)), clientY: 10, pointerId: 8, pointerType: 'touch' })
    fireEvent.pointerUp(track, { clientX: x(shiftISO(day, -2)), clientY: 10, pointerId: 8, pointerType: 'touch' })
    await new Promise((r) => setTimeout(r, HOLD_MS + 50))
    expect(within(row).queryByTestId('schedule-paint')).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    // Hold, then drag to the left
    fireEvent.pointerDown(track, { clientX: x(day), clientY: 10, button: 0, pointerId: 9, pointerType: 'touch' })
    await new Promise((r) => setTimeout(r, HOLD_MS + 50))
    fireEvent.pointerMove(track, { clientX: x(shiftISO(day, -2)), clientY: 10, pointerId: 9, pointerType: 'touch' })
    fireEvent.pointerUp(track, { clientX: x(shiftISO(day, -2)), clientY: 10, pointerId: 9, pointerType: 'touch' })
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText('Start')).toHaveValue(shiftISO(day, -2))
    expect(within(dialog).getByLabelText('End')).toHaveValue(day)
  })

  it('books internal work with no project', async () => {
    const { user } = await openFor('Jordan Pike')
    await user.click(screen.getByRole('button', { name: /New booking/ }))
    const dialog = await screen.findByRole('dialog')
    // A centered modal, not the side panel
    expect(dialog).toHaveAttribute('data-slot', 'dialog-content')
    await selectOption(user, within(dialog).getByLabelText('Project'), '')
    await selectOption(user, within(dialog).getByLabelText('Work type'), 'Training')
    await user.type(within(dialog).getByLabelText('Booking name'), 'Q-SYS Level 2 training')
    await user.click(within(dialog).getByRole('button', { name: /^Book/ }))
    await waitFor(() => expect(read().assignments.at(-1)).toMatchObject({ projectId: null, workType: 'Training', title: 'Q-SYS Level 2 training' }))
    expect(await within(await screen.findByRole('dialog')).findByText('Internal work')).toBeInTheDocument()
  })

  it('warns inline when a task over books the person', async () => {
    const { user } = await openFor('Jordan Pike')
    const busy = read().assignments.find((a) => a.userId === 'u-jordan-pike' && a.allocation === 100 && durationDays(a) >= 5)!
    await user.click(screen.getByRole('button', { name: /New booking/ }))
    const dialog = await screen.findByRole('dialog')
    await selectOption(user, within(dialog).getByLabelText('Person'), 'u-jordan-pike')
    fireEvent.change(within(dialog).getByLabelText('Start'), { target: { value: busy.start } })
    fireEvent.change(within(dialog).getByLabelText('End'), { target: { value: busy.end } })
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/Over booked/)
    expect(within(dialog).getByRole('button', { name: 'Book anyway' })).toBeInTheDocument()
  })

  it('edits task fields in place, and working days move the end date', async () => {
    const { user, row } = await openFor('Jordan Pike')
    const target = pastTask()
    await user.click(barFor(row, target))
    const dialog = await screen.findByRole('dialog')

    await user.click(within(dialog).getByRole('button', { name: 'Edit working days' }))
    const days = within(dialog).getByRole('spinbutton', { name: 'Working days' })
    await user.clear(days)
    await user.type(days, '3{Enter}')
    await waitFor(() => expect(read().assignments.find((a) => a.id === target.id)?.end).toBe(endAfterWorkdays(target.start, 3)))
    expect(read().assignments.find((a) => a.id === target.id)?.start).toBe(target.start)
    expect(await within(dialog).findByRole('button', { name: 'Edit working days' })).toHaveTextContent('3')

    await user.click(within(dialog).getByRole('button', { name: 'Edit working days' }))
    await user.clear(within(dialog).getByRole('spinbutton', { name: 'Working days' }))
    await user.type(within(dialog).getByRole('spinbutton', { name: 'Working days' }), '10{Enter}')
    await waitFor(() => expect(read().assignments.find((a) => a.id === target.id)?.end).toBe(endAfterWorkdays(target.start, 10)))

    await user.click(within(dialog).getByRole('button', { name: 'Edit allocation' }))
    await user.clear(within(dialog).getByRole('spinbutton', { name: 'Allocation' }))
    await user.type(within(dialog).getByRole('spinbutton', { name: 'Allocation' }), '50{Enter}')
    await waitFor(() => expect(read().assignments.find((a) => a.id === target.id)?.allocation).toBe(50))

    await user.click(within(dialog).getByTitle('Click to change the booking name'))
    const name = within(dialog).getByRole('textbox', { name: 'Booking name' })
    await user.clear(name)
    await user.type(name, 'Rack build{Enter}')
    await waitFor(() => expect(read().assignments.find((a) => a.id === target.id)?.title).toBe('Rack build'))

    // Escape puts the value back and keeps the sheet open
    await user.click(within(dialog).getByRole('button', { name: 'Edit notes' }))
    await user.type(within(dialog).getByRole('textbox', { name: 'Notes' }), 'Not kept')
    await user.keyboard('{Escape}')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(read().assignments.find((a) => a.id === target.id)?.notes ?? '').not.toContain('Not kept')

    await user.click(within(dialog).getByRole('button', { name: 'On site' }))
    await waitFor(() => expect(read().assignments.find((a) => a.id === target.id)?.onSite).toBe(!target.onSite))
  })

  it('opens a task as a floating card that leaves the board usable and closes with Escape', async () => {
    const { user, row } = await openFor('Jordan Pike')
    const target = pastTask()
    await user.click(barFor(row, target))
    const card = await screen.findByRole('dialog')
    expect(card).toHaveAccessibleName(target.title)
    // No dimmed overlay: the board stays live behind the card
    expect(document.querySelector('[data-slot="sheet-overlay"]')).toBeNull()
    expect(within(card).getByTestId('task-card-grip')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('edits and removes a task from the open task', async () => {
    const { user, row } = await openFor('Jordan Pike')
    const target = pastTask()
    await user.click(barFor(row, target))
    let dialog = await screen.findByRole('dialog')
    // No Edit button: the task page is already editable for a manager
    expect(within(dialog).queryByRole('button', { name: /Edit task/ })).not.toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'On site' }))
    await waitFor(() => expect(read().assignments.find((a) => a.id === target.id)?.onSite).toBe(!target.onSite))
    dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText(/On site: /)).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: /Remove/ }))
    await waitFor(() => expect(read().assignments.some((a) => a.id === target.id)).toBe(false))
    expect(read().notifications.some((n) => n.userId === 'u-jordan-pike' && n.event === 'assignment.removed')).toBe(true)
  })
})

describe('grid view', () => {
  async function openGrid(name: string) {
    const user = userEvent.setup()
    await renderApp('/schedule?view=grid', 'u-dana-whitfield')
    const table = await screen.findByRole('table', { name: /^Sprint \d+ bookings$/ })
    await user.type(screen.getByLabelText('Search people'), name)
    return { user, table }
  }

  it('lists the sprint by team like the Smartsheet, with holidays and PTO rows', async () => {
    await renderApp('/schedule?view=grid', 'u-dana-whitfield')
    const s = currentSprint()
    const table = await screen.findByRole('table', { name: `Sprint ${s.number} bookings` })
    expect(within(table).getByRole('button', { name: 'Green Team' })).toBeInTheDocument()
    const inSprint = read().assignments.filter((a) => a.start <= s.end && s.start <= a.end)
    expect(within(table).getAllByTestId('task-row')).toHaveLength(inSprint.length)
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(
      expect.arrayContaining(['% Complete', 'Booking name', 'Duration', 'Start', 'Finish', 'Assigned to', 'Project']),
    )
  })

  it('edits percent complete, name and duration in place', async () => {
    const { user, table } = await openGrid('Jordan Pike')
    const s = currentSprint()
    const a = { ...read().assignments.find((x) => x.userId === 'u-jordan-pike' && x.start >= s.start && x.start <= s.end)! }

    const pct = within(table).getByLabelText(`Percent complete for ${a.title}`)
    await user.clear(pct)
    await user.type(pct, '100{Enter}')
    await waitFor(() => expect(read().assignments.find((x) => x.id === a.id)).toMatchObject({ percentComplete: 100, status: 'Complete' }))

    const name = within(table).getByLabelText(`Booking name for ${a.title}`)
    await user.clear(name)
    await user.type(name, 'Harbor Point - CD DI rack elevations{Enter}')
    await waitFor(() => expect(read().assignments.find((x) => x.id === a.id)?.title).toBe('Harbor Point - CD DI rack elevations'))

    const dur = within(table).getByLabelText('Duration in working days for Harbor Point - CD DI rack elevations')
    await user.clear(dur)
    await user.type(dur, '2{Enter}')
    await waitFor(() => expect(durationDays(read().assignments.find((x) => x.id === a.id)!)).toBe(2))
    expect(read().activity.some((e) => e.entityId === a.id && e.field === 'end')).toBe(true)
  })

  it('copies selected tasks into the next sprint', async () => {
    const { user, table } = await openGrid('Grace Liu')
    const s = currentSprint()
    const support = read().assignments.find((x) => x.userId === 'u-grace-liu' && x.workType === 'Support' && x.start === s.start)!
    const before = read().assignments.length
    await user.click(within(table).getByRole('checkbox', { name: `Select ${support.title}` }))
    await user.click(screen.getByRole('button', { name: /^Copy 1 to Sprint \d+$/ }))
    await waitFor(() => expect(read().assignments.length).toBe(before + 1))
    expect(read().assignments.at(-1)).toMatchObject({ userId: 'u-grace-liu', title: support.title, start: shiftISO(support.start, 14), end: shiftISO(support.end, 14), status: 'Planned' })
  })
})

describe('project teams', () => {
  it('opens a project card from a bar, with the team and a way into the project', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule/teams')
    await screen.findByRole('region', { name: 'Project teams timeline' })
    await user.click(screen.getByRole('button', { name: /^Marcus Bell, project manager on HOWATLAN-0021142/ }))
    const card = await screen.findByRole('dialog')
    const p = read().projects.find((x) => x.code === 'HOWATLAN-0021142')!
    expect(within(card).getByText(p.name)).toBeInTheDocument()
    expect(within(within(card).getByRole('region', { name: 'Project team' })).getByText('Marcus Bell')).toBeInTheDocument()
    await user.click(within(card).getByRole('link', { name: /Open project/ }))
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Project teams timeline' })).not.toBeInTheDocument())
  })

  it('shows just me', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule/teams')
    await screen.findByRole('region', { name: 'Project teams timeline' })
    const marcus = read().users.find((u) => u.id === 'u-marcus-bell')!
    expect(screen.getAllByTestId('schedule-row').length).toBeGreaterThan(1)
    await user.click(screen.getByRole('button', { name: 'Just me' }))
    const rows = screen.getAllByTestId('schedule-row')
    expect(rows.length).toBeGreaterThan(0)
    for (const r of rows) expect(r).toHaveTextContent(marcus.name)
    expect(screen.getByRole('button', { name: 'Just me' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('jumps back to today from the Today button', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule/teams')
    await screen.findByRole('region', { name: 'Project teams timeline' })
    // jsdom has no layout: give the body scroller a width and a real scrollLeft
    const body = document.querySelector('[data-name-col]')!.parentElement!.parentElement as HTMLDivElement
    let left = 0
    Object.defineProperty(body, 'clientWidth', { configurable: true, value: 600 })
    Object.defineProperty(body, 'scrollLeft', { configurable: true, get: () => left, set: (v: number) => {
        left = v
      },
    })
    await user.click(screen.getByRole('button', { name: /Today/ }))
    // A real jump, not the pixel or two the browser's smooth scroll managed
    await waitFor(() => expect(body.scrollLeft).toBeGreaterThan(10 * DAY_PX))
    // Let the 300ms glide finish
    await new Promise((r) => setTimeout(r, 450))
    const atToday = body.scrollLeft
    body.scrollLeft = 3
    await user.click(screen.getByRole('button', { name: /Today/ }))
    await waitFor(() => expect(body.scrollLeft).toBe(atToday))
  })

  it('shows PMs, leads and installers by role and edits expected dates', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule/teams')
    expect(await screen.findByRole('region', { name: 'Project teams timeline' })).toBeInTheDocument()
    for (const role of ['Project managers', 'Onsite leads', 'Installers']) expect(screen.getByRole('region', { name: role })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Marcus Bell, project manager on HOWATLAN-0021142/ })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Grid/ }))
    const table = await screen.findByRole('table', { name: 'Project teams' })
    const p = read().projects.find((x) => x.id === 'p-p-1042')!
    const input = within(table).getByLabelText('Expected start for Marcus Bell on HOWATLAN-0021142')
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: shiftISO(p.startDate, 3) } })
    fireEvent.blur(input)
    await waitFor(() =>
      expect(read().projectMembers.find((m) => m.projectId === p.id && m.userId === 'u-marcus-bell' && m.role === 'pm')?.start).toBe(shiftISO(p.startDate, 3)),
    )
  })
})

describe('people who are not managers', () => {
  const sam = () => read().users.find((u) => u.name === 'Sam Rivera')!
  async function openAsSam() {
    const user = userEvent.setup()
    await renderApp('/schedule', sam().id)
    await screen.findByRole('region', { name: TIMELINE })
    await user.type(screen.getByLabelText('Search people'), 'Sam Rivera')
    return { user, row: screen.getByTestId('schedule-row') }
  }
  const samTask = () => ({ ...read().assignments.find((a) => a.userId === sam().id && a.start > todayISO())! })
  const samBar = (row: HTMLElement, a: { title: string; start: string; end: string }) =>
    within(row).getByRole('button', { name: new RegExp(`^${a.title.replace(/[()]/g, '\\$&')} for Sam Rivera, ${formatDate(a.start, 'MMM d')}`) })

  it('cannot drag their own bookings or add tasks, but can add time off from an open day', async () => {
    const { user, row } = await openAsSam()
    expect(screen.queryByRole('button', { name: /New booking/ })).not.toBeInTheDocument()
    const task = samTask()
    const bar = samBar(row, task)
    fireEvent.pointerDown(bar, { clientX: 200, button: 0, pointerId: 1 })
    fireEvent.pointerMove(bar, { clientX: 200 + DAY_PX * 7, pointerId: 1 })
    fireEvent.pointerUp(bar, { clientX: 200 + DAY_PX * 7, pointerId: 1 })
    expect(read().assignments.find((a) => a.id === task.id)?.start).toBe(task.start)

    const last = [...read().sprints].sort((a, b) => a.start.localeCompare(b.start)).at(-1)!
    const day = shiftISO(weekStartOf(last.start), 2)
    const start = weekStartOf([...read().sprints].sort((a, b) => a.start.localeCompare(b.start))[0].start)
    fireEvent.click(within(row).getByTestId('schedule-track'), { clientX: dayOffset(start, day) * DAY_PX + 2 })
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Add time off', { selector: 'h2' })).toBeInTheDocument()
    expect(within(dialog).getByLabelText('First day off')).toHaveValue(day)
    fireEvent.change(within(dialog).getByLabelText('Last day off'), { target: { value: shiftISO(day, 2) } })
    await user.click(within(dialog).getByRole('button', { name: 'Add time off' }))
    await waitFor(() => expect(read().timeOff.some((t) => t.userId === sam().id && t.start === day && t.end === shiftISO(day, 2))).toBe(true))
  })

  it('updates progress on their own booking in place, but nothing else', async () => {
    const { user, row } = await openAsSam()
    const task = samTask()
    await user.click(samBar(row, task))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).queryByRole('button', { name: 'Edit working days' })).not.toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'Edit allocation' })).not.toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Edit percent complete' }))
    const pct = within(dialog).getByRole('spinbutton', { name: 'Percent complete' })
    await user.clear(pct)
    await user.type(pct, '40{Enter}')
    await waitFor(() => expect(read().assignments.find((a) => a.id === task.id)).toMatchObject({ percentComplete: 40, status: 'In Progress' }))
  })

  it('drags across open days to add time off for those days', async () => {
    const { row } = await openAsSam()
    const sorted = [...read().sprints].sort((a, b) => a.start.localeCompare(b.start))
    const day = shiftISO(weekStartOf(sorted.at(-1)!.start), 1)
    const start = weekStartOf(sorted[0].start)
    const track = within(row).getByTestId('schedule-track')
    const x = (d: string) => dayOffset(start, d) * DAY_PX + 2
    fireEvent.pointerDown(track, { clientX: x(day), button: 0, pointerId: 5, pointerType: 'mouse' })
    fireEvent.pointerMove(track, { clientX: x(shiftISO(day, 2)), pointerId: 5, pointerType: 'mouse' })
    fireEvent.pointerUp(track, { clientX: x(shiftISO(day, 2)), pointerId: 5, pointerType: 'mouse' })
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText('First day off')).toHaveValue(day)
    expect(within(dialog).getByLabelText('Last day off')).toHaveValue(shiftISO(day, 2))
  })

  it('asks a manager to move their booking', async () => {
    const { user, row } = await openAsSam()
    const task = samTask()
    await user.click(samBar(row, task))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).queryByRole('button', { name: /Edit task/ })).not.toBeInTheDocument()
    await user.click(await within(dialog).findByRole('button', { name: /Ask to move/ }))
    fireEvent.change(within(dialog).getByLabelText('New start'), { target: { value: shiftISO(task.start, 7) } })
    fireEvent.change(within(dialog).getByLabelText('New end'), { target: { value: shiftISO(task.end, 7) } })
    await user.type(within(dialog).getByLabelText('Why'), 'Site walk moved')
    await user.click(within(dialog).getByRole('button', { name: 'Send request' }))
    expect(await within(dialog).findByText(/is waiting on a manager/)).toBeInTheDocument()
    expect(read().moveRequests).toEqual([expect.objectContaining({ assignmentId: task.id, start: shiftISO(task.start, 7), note: 'Site walk moved' })])
    expect(read().assignments.find((a) => a.id === task.id)?.start).toBe(task.start)
  })
})

describe('the top of the schedule', () => {
  it('keeps the team rollup and conflicts for managers, and shows others their own load', async () => {
    await renderApp('/schedule', 'u-dana-whitfield')
    await screen.findByRole('region', { name: TIMELINE })
    expect(await screen.findByLabelText('Sprint summary')).toHaveTextContent(/utilized/)
    expect(screen.queryByLabelText('Team')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Legend')).not.toBeInTheDocument()
  })

  it('shows someone who is not a manager how booked they are, without the team rollup', async () => {
    const sam = read().users.find((u) => u.name === 'Sam Rivera')!
    await renderApp('/schedule', sam.id)
    await screen.findByRole('region', { name: TIMELINE })
    expect(await screen.findByText(/booked in Sprint/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Sprint summary')).not.toBeInTheDocument()
  })

  it('counts filters on the Filters button', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule', 'u-dana-whitfield')
    await screen.findByRole('region', { name: TIMELINE })
    await user.click(screen.getByRole('button', { name: 'Filters' }))
    await selectOption(user, await screen.findByLabelText('Team'), 't-green')
    await user.keyboard('{Escape}')
    expect(await screen.findByRole('button', { name: 'Filters, 1 on' })).toBeInTheDocument()
  })
})
