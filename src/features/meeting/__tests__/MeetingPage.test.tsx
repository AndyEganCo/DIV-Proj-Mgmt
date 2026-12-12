import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { read } from '@/data/store'
import { renderApp } from '@/test/render'

describe('meeting page', () => {
  it('shows the agenda with past due first, stats and the export actions', async () => {
    await renderApp('/projects/p-p-1042/meeting')
    expect(await screen.findByText(/Prepared/)).toBeInTheDocument()
    expect(screen.queryByText('Coming soon')).not.toBeInTheDocument()
    expect(screen.getByText('To cover')).toBeInTheDocument()
    expect(screen.getByText('Due this week')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Print or save PDF/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Excel/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Team digest/ })).toBeInTheDocument()
    // The printed agenda carries the Diversified header
    expect(screen.getByRole('heading', { name: 'Weekly meeting agenda' })).toBeInTheDocument()
  })

  it('edits a next step inline and saves it to the issue', async () => {
    const user = userEvent.setup()
    await renderApp('/projects/p-p-1042/meeting')
    const edit = (await screen.findAllByRole('button', { name: /Edit next step for/ }))[0]
    const number = edit.getAttribute('aria-label')!.replace('Edit next step for ', '')
    await user.click(edit)
    const box = screen.getByRole('textbox', { name: `Next step for ${number}` })
    await user.clear(box)
    await user.type(box, 'Walk rack 2 with Wes on Tuesday{Enter}')
    expect(await screen.findByText('Walk rack 2 with Wes on Tuesday', { selector: 'button' })).toBeInTheDocument()
    const seq = Number(number.slice(2))
    expect(read().issues.find((i) => i.projectId === 'p-p-1042' && i.seq === seq)?.nextStep).toBe('Walk rack 2 with Wes on Tuesday')
  })

  it('opens the team digest preview', async () => {
    const user = userEvent.setup()
    await renderApp('/projects/p-p-1042/meeting')
    await user.click(await screen.findByRole('button', { name: /Team digest/ }))
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByRole('heading', { name: /HOWATLAN-0021142 weekly meeting:/ })).toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: 'Open meeting view' })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: /Send to team now/ })).toBeInTheDocument()
  })
})
