import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { read } from '@/data/store'
import { renderApp } from '@/test/render'

describe('checklists tab', () => {
  it('shows progress per room with status and sign offs', async () => {
    await renderApp('/projects/p-p-1057/checklists')
    expect(await screen.findByRole('button', { name: /Apply template/ })).toBeInTheDocument()
    expect(screen.getAllByText('Signed off').length).toBeGreaterThan(1)
    const amp = screen.getByLabelText('Amp Room')
    expect(within(amp).getAllByText('100%').length).toBeGreaterThan(0)
    expect(within(amp).getByText('Rack build')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Audio commissioning.*Main PA and fills/ })).toBeInTheDocument()
  })

  it('applies a template to a room and opens it', async () => {
    await renderApp('/projects/p-p-1042/checklists')
    fireEvent.click(await screen.findByRole('button', { name: /Apply template/ }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(await within(dialog).findByText('Video commissioning'))
    await waitFor(() => expect(within(dialog).getAllByRole('option').length).toBeGreaterThan(1))
    const room = read().locations.find((l) => l.projectId === 'p-p-1042' && l.room === 'Youth Room')!
    fireEvent.change(within(dialog).getByLabelText('Room'), { target: { value: room.id } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply template' }))
    expect(await screen.findByRole('heading', { name: 'Video commissioning' })).toBeInTheDocument()
    expect(screen.getByTestId('checklist-percent')).toHaveTextContent('0%')
  })

  it('shows checklist progress on the project overview', async () => {
    await renderApp('/projects/p-p-1042')
    expect(await screen.findByText('Checklists', { selector: '[data-slot=card-title]' })).toBeInTheDocument()
    expect(await screen.findByText(/of 4 signed off/)).toBeInTheDocument()
  })
})

describe('checklist page', () => {
  it('records a result with one tap and moves the percent', async () => {
    await renderApp('/projects/p-p-1042/checklists/cl-1042-4')
    expect(await screen.findByTestId('checklist-percent')).toHaveTextContent('0%')
    const line1 = screen.getByRole('group', { name: 'Result for line 1' })
    fireEvent.click(within(line1).getByRole('button', { name: /Pass/ }))
    await waitFor(() => expect(screen.getByTestId('checklist-percent')).toHaveTextContent('14%'))
    expect(within(line1).getByRole('button', { name: /Pass/ })).toHaveAttribute('aria-pressed', 'true')
    await waitFor(() => expect(read().checklists.find((c) => c.id === 'cl-1042-4')!.items[0].result).toBe('pass'))
  })

  it('logs an issue from a failed line in one tap and links it', async () => {
    await renderApp('/projects/p-p-1042/checklists/cl-1042-3')
    fireEvent.click(await screen.findByRole('button', { name: /Log issue from this line/ }))
    await waitFor(() => expect(read().checklists.find((c) => c.id === 'cl-1042-3')!.items[2].issueId).toBeTruthy())
    const issueId = read().checklists.find((c) => c.id === 'cl-1042-3')!.items[2].issueId!
    const issue = read().issues.find((i) => i.id === issueId)!
    expect(issue.title).toBe('Main Auditorium: Clock slips every few minutes on the stage box')
    expect(await screen.findByRole('link', { name: new RegExp(issue.title) })).toHaveAttribute('href', `/projects/p-p-1042/issues/${issueId}`)
  })

  it('explains who signs next', async () => {
    await renderApp('/projects/p-p-1057/checklists/cl-1057-5', 'u-marcus-bell')
    const pm = await screen.findByRole('listitem', { name: 'Project manager' })
    expect(within(pm).getByText('Only the project manager on the team can sign')).toBeInTheDocument()
    expect(within(screen.getByRole('listitem', { name: 'Install lead' })).getByText(/Tasha King/)).toBeInTheDocument()
  })

  it('lets the PM sign last', async () => {
    await renderApp('/projects/p-p-1057/checklists/cl-1057-5', 'u-erin-castillo')
    const pm = await screen.findByRole('listitem', { name: 'Project manager' })
    fireEvent.click(within(pm).getByRole('button', { name: /Sign as project manager/ }))
    expect(await within(pm).findByText(/Erin Castillo/)).toBeInTheDocument()
    expect(await screen.findAllByText('Signed off')).not.toHaveLength(0)
  })
})
