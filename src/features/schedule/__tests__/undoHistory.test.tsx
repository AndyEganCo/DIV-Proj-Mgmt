import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { act } from 'react'
import { read } from '@/data/store'
import { formatDate, shiftISO, todayISO } from '@/lib/dates'
import { renderApp } from '@/test/render'
import { DAY_PX } from '../layout'
import { patchLabel } from '../hooks'
import { clearUndoHistory, recordUndo, redoLast, undoLast, undoStep, UNDO_LIMIT } from '../undoHistory'
// The page loads on first open in the app: load it up front so the test does not wait on it
import '../SchedulePage'

const TIMELINE = 'Team schedule timeline'

describe('undo history', () => {
  beforeEach(clearUndoHistory)

  const counter = () => {
    const log: string[] = []
    const step = (name: string) =>
      recordUndo(
        name,
        async () => void log.push(`undo ${name}`),
        async () => void log.push(`redo ${name}`),
      )
    return { log, step }
  }

  it('undoes newest first and redoes in order', async () => {
    const { log, step } = counter()
    step('a')
    step('b')
    expect(await undoLast()).toBe(true)
    expect(await undoLast()).toBe(true)
    expect(await undoLast()).toBe(false)
    expect(await redoLast()).toBe(true)
    expect(log).toEqual(['undo b', 'undo a', 'redo a'])
  })

  it('a new edit clears what could be redone', async () => {
    const { step } = counter()
    step('a')
    await undoLast()
    step('b')
    expect(await redoLast()).toBe(false)
  })

  it('keeps the latest steps only', async () => {
    const { log, step } = counter()
    for (let i = 0; i < UNDO_LIMIT + 5; i++) step(String(i))
    let n = 0
    while (await undoLast()) n++
    expect(n).toBe(UNDO_LIMIT)
    expect(log.at(-1)).toBe('undo 5')
  })

  it('drops a step that fails, so it does not fail again', async () => {
    const { step } = counter()
    step('a')
    recordUndo(
      'broken',
      () => Promise.reject(new Error('Only a manager can change this')),
      async () => undefined,
    )
    expect(await undoLast()).toBe(false)
    expect(await redoLast()).toBe(false)
    expect(await undoLast()).toBe(true)
  })

  it("an older edit's toast undo takes only that step out", async () => {
    const { log, step } = counter()
    const a = step('a')
    step('b')
    await undoStep(a)
    await undoLast()
    expect(log).toEqual(['undo a', 'undo b'])
    expect(await undoLast()).toBe(false)
  })

  it('names what changed', () => {
    expect(patchLabel('Rack build', { percentComplete: 50 })).toBe('% complete change on Rack build')
    expect(patchLabel('Rack build', { start: '2028-01-01', end: '2028-01-02' })).toBe('date change on Rack build')
    expect(patchLabel('Rack build', { title: 'x', notes: 'y' })).toBe('changes to Rack build')
  })
})

describe('undo and redo at the top of the team schedule', () => {
  beforeEach(clearUndoHistory)

  it('undoes and redoes a moved bar, by button and by keyboard', { timeout: 20000 }, async () => {
    await renderApp('/schedule', 'u-dana-whitfield')
    await screen.findByRole('region', { name: TIMELINE }, { timeout: 5000 })
    expect(screen.getByRole('button', { name: 'Nothing to undo' })).toBeDisabled()

    const task = { ...read().assignments.find((a) => a.userId === 'u-jordan-pike' && a.end < todayISO())! }
    const bar = screen.getByRole('button', {
      name: `${task.title} for Jordan Pike, ${formatDate(task.start, 'MMM d')} to ${formatDate(task.end, 'MMM d')}`,
    })
    fireEvent.pointerDown(bar, { clientX: 200, clientY: 200, button: 0, pointerId: 1 })
    fireEvent.pointerMove(bar, { clientX: 200 + DAY_PX * 7, clientY: 200, pointerId: 1 })
    fireEvent.pointerUp(bar, { clientX: 200 + DAY_PX * 7, clientY: 200, pointerId: 1 })
    const moved = { start: shiftISO(task.start, 7), end: shiftISO(task.end, 7) }
    await waitFor(() => expect(read().assignments.find((a) => a.id === task.id)).toMatchObject(moved))

    const undo = await screen.findByRole('button', { name: `Undo move of ${task.title}` })
    await userEvent.click(undo)
    await waitFor(() => expect(read().assignments.find((a) => a.id === task.id)).toMatchObject({ start: task.start, end: task.end }))

    await userEvent.click(await screen.findByRole('button', { name: `Redo move of ${task.title}` }))
    await waitFor(() => expect(read().assignments.find((a) => a.id === task.id)).toMatchObject(moved))

    await act(async () => {
      fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true })
    })
    await waitFor(() => expect(read().assignments.find((a) => a.id === task.id)).toMatchObject({ start: task.start }))
    await act(async () => {
      fireEvent.keyDown(document.body, { key: 'Z', ctrlKey: true, shiftKey: true })
    })
    await waitFor(() => expect(read().assignments.find((a) => a.id === task.id)).toMatchObject(moved))
  })

  it('leaves Ctrl Z alone while typing in a field', async () => {
    await renderApp('/schedule', 'u-dana-whitfield')
    await screen.findByRole('region', { name: TIMELINE }, { timeout: 5000 })
    let undone = false
    recordUndo(
      'test',
      async () => {
        undone = true
      },
      async () => undefined,
    )
    const search = screen.getAllByRole('textbox')[0]
    fireEvent.keyDown(search, { key: 'z', ctrlKey: true })
    expect(undone).toBe(false)
  })
})
