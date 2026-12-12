import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { read } from '@/data/store'
import { renderApp } from '@/test/render'

const item = (checklistId: string, index: number) => read().checklists.find((c) => c.id === checklistId)!.items[index]

describe('checklists tab', () => {
  it('lists checklists by discipline for the whole site, with status and sign offs', async () => {
    await renderApp('/projects/p-p-1057/checklists')
    expect(await screen.findByRole('button', { name: /Start a checklist/ })).toBeInTheDocument()
    expect(screen.getAllByText('Signed off').length).toBeGreaterThan(1)
    const site = screen.getByLabelText('Whole site')
    expect(within(site).getByRole('link', { name: /Pre-commissioning/ })).toBeInTheDocument()
    expect(within(site).getByRole('link', { name: /Video/ })).toBeInTheDocument()
    expect(within(screen.getByLabelText('Control Booth')).getByRole('link', { name: /Computer set up.*ENG PC 1/ })).toBeInTheDocument()
    expect(screen.getByText('Problems')).toBeInTheDocument()
  })

  it('starts a whole site checklist and opens it', async () => {
    await renderApp('/projects/p-p-1042/checklists')
    fireEvent.click(await screen.findByRole('button', { name: /Start a checklist/ }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(await within(dialog).findByText('Lighting'))
    expect(within(dialog).getByLabelText('Where')).toHaveValue('')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Start checklist' }))
    expect(await screen.findByRole('heading', { name: 'Lighting' })).toBeInTheDocument()
    expect(screen.getByTestId('checklist-percent')).toHaveTextContent('0%')
    expect(screen.getByText(/Config files go in DPC folder 3500-LIGHTING/)).toBeInTheDocument()
  })

  it('shows checklist progress by discipline on the project overview', async () => {
    await renderApp('/projects/p-p-1042')
    expect(await screen.findByText('Checklists', { selector: '[data-slot=card-title]' })).toBeInTheDocument()
    expect(await screen.findByText(/of 4 signed off/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Pre-commissioning/ })).toHaveAttribute('href', '/projects/p-p-1042/checklists/cl-1042-1')
  })
})

describe('checklist page', () => {
  it('marks a task done with one tap and moves the percent', async () => {
    await renderApp('/projects/p-p-1042/checklists/cl-1042-4')
    expect(await screen.findByTestId('checklist-percent')).toHaveTextContent('0%')
    const first = screen.getByRole('group', { name: 'Result for task 1' })
    fireEvent.click(within(first).getByRole('button', { name: /Done/ }))
    await waitFor(() => expect(screen.getByTestId('checklist-percent')).toHaveTextContent('2%'))
    expect(within(first).getByRole('button', { name: /Done/ })).toHaveAttribute('aria-pressed', 'true')
    await waitFor(() => expect(item('cl-1042-4', 0).result).toBe('pass'))
  })

  it('assigns a task to an outside party', async () => {
    await renderApp('/projects/p-p-1042/checklists/cl-1042-4')
    const select = await screen.findByLabelText('Assigned to, task 23')
    await waitFor(() => expect(within(select).getByRole('option', { name: 'Lumen Camera Services' })).toBeInTheDocument())
    fireEvent.change(select, { target: { value: 'Lumen Camera Services' } })
    await waitFor(() => expect(item('cl-1042-4', 22).assignee).toEqual({ userId: null, name: 'Lumen Camera Services' }))
  })

  it('sends a problem to the punch list in one tap and links it', async () => {
    await renderApp('/projects/p-p-1042/checklists/cl-1042-3')
    fireEvent.click(await screen.findByRole('button', { name: /Add to punch list/ }))
    await waitFor(() => expect(item('cl-1042-3', 14).issueId).toBeTruthy())
    const issue = read().issues.find((i) => i.id === item('cl-1042-3', 14).issueId)!
    expect(issue.title).toBe('Two IEM channels collide with a local TV station')
    expect(issue.tags).toContain('punch')
    expect(await screen.findByRole('link', { name: new RegExp(issue.title) })).toHaveAttribute('href', `/projects/p-p-1042/issues/${issue.id}`)
  })

  it('adds a task on site to the Other section', async () => {
    await renderApp('/projects/p-p-1042/checklists/cl-1042-2')
    const other = (await screen.findByRole('heading', { name: 'Other' })).closest('[data-slot=card]') as HTMLElement
    fireEvent.click(within(other).getByRole('button', { name: /Add a task/ }))
    fireEvent.change(within(other).getByLabelText('New task'), { target: { value: 'Patch lobby WAP to VLAN 40' } })
    fireEvent.click(within(other).getByRole('button', { name: 'Add' }))
    expect(await screen.findByText('Patch lobby WAP to VLAN 40')).toBeInTheDocument()
    expect(screen.getByText('Added on site')).toBeInTheDocument()
  })

  it('filters to tasks assigned to me', async () => {
    await renderApp('/projects/p-p-1057/checklists/cl-1057-1', 'u-erin-castillo')
    fireEvent.click(await screen.findByRole('radio', { name: /Assigned to me 2/ }))
    expect(screen.getAllByRole('group', { name: /Result for task/ })).toHaveLength(2)
  })

  it('explains who signs next and lets the PM sign last', async () => {
    await renderApp('/projects/p-p-1057/checklists/cl-1057-5', 'u-marcus-bell')
    const pm = await screen.findByRole('listitem', { name: 'Project manager' })
    expect(within(pm).getByText('Only the project manager on the team can sign')).toBeInTheDocument()
  })

  it('lets the PM sign last', async () => {
    await renderApp('/projects/p-p-1057/checklists/cl-1057-5', 'u-erin-castillo')
    const pm = await screen.findByRole('listitem', { name: 'Project manager' })
    fireEvent.click(within(pm).getByRole('button', { name: /Sign as project manager/ }))
    expect(await within(pm).findByText(/Erin Castillo/)).toBeInTheDocument()
    expect(await screen.findAllByText('Signed off')).not.toHaveLength(0)
  })
})
