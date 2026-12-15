import { selectOptionSync } from '@/test/selectOption'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { read } from '@/data/store'
import { renderApp } from '@/test/render'
import userEvent from '@testing-library/user-event'

const item = (checklistId: string, index: number) => read().checklists.find((c) => c.id === checklistId)!.items[index]

describe('checklists tab', () => {
  it('lists checklists by discipline for the whole site, with status and sign offs', async () => {
    await renderApp('/projects/p-p-1057/checklists', 'u-andy-egan')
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
    expect(screen.getByRole('link', { name: /Pre-commissioning/ })).toHaveAttribute('href', '/projects/HOWATLAN-0021142/checklists/cl-1042-1')
  })
})

describe('checklist page', () => {
  it('marks a task done with one tap on its row and moves the percent', async () => {
    await renderApp('/projects/p-p-1042/checklists/cl-1042-4')
    expect(await screen.findByTestId('checklist-percent')).toHaveTextContent('0%')
    const second = screen.getByRole('checkbox', { name: /^Item 2:/ })
    expect(second).toHaveAttribute('aria-checked', 'false')
    fireEvent.click(second)
    await waitFor(() => expect(screen.getByTestId('checklist-percent')).toHaveTextContent('2%'))
    expect(screen.getByRole('checkbox', { name: /^Item 2:/ })).toHaveAttribute('aria-checked', 'true')
    await waitFor(() => expect(item('cl-1042-4', 1).result).toBe('pass'))
  })

  it('folds a section away once its last task is done', async () => {
    await renderApp('/projects/p-p-1042/checklists/cl-1042-4')
    await screen.findByTestId('checklist-percent')
    fireEvent.click(screen.getByRole('checkbox', { name: /^Item 1:/ }))
    const header = screen.getByRole('heading', { name: 'Engineering computers' }).closest('button')!
    await waitFor(() => expect(header).toHaveAttribute('aria-expanded', 'false'))
    expect(within(header).getByText('Complete')).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: /^Item 1:/ })).not.toBeInTheDocument()
    fireEvent.click(header)
    expect(screen.getByRole('checkbox', { name: /^Item 1:/ })).toHaveAttribute('aria-checked', 'true')
  })

  it('keeps notes, results and the assignee behind a tap on the task', async () => {
    await renderApp('/projects/p-p-1042/checklists/cl-1042-4')
    await screen.findByTestId('checklist-percent')
    expect(screen.queryByRole('group', { name: 'Result for item 23' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Details for item 23' }))
    const select = screen.getByLabelText('Assigned to, item 23')
    await selectOptionSync(select, 'Lumen Camera Services')
    await waitFor(() => expect(item('cl-1042-4', 22).assignee).toEqual({ userId: null, name: 'Lumen Camera Services' }))
    fireEvent.click(within(screen.getByRole('group', { name: 'Result for item 23' })).getByRole('button', { name: /Problem/ }))
    await waitFor(() => expect(item('cl-1042-4', 22).result).toBe('fail'))
    expect(screen.getByRole('checkbox', { name: /^Item 23:/ })).toHaveAttribute('aria-checked', 'mixed')
  })

  it('works from the keyboard and moves to the next open task', async () => {
    await renderApp('/projects/p-p-1042/checklists/cl-1042-4')
    await screen.findByTestId('checklist-percent')
    const first = screen.getByRole('checkbox', { name: /^Item 1:/ })
    first.focus()
    fireEvent.keyDown(first, { key: 'x' })
    await waitFor(() => expect(item('cl-1042-4', 0).result).toBe('pass'))
    await waitFor(() => expect(screen.getByRole('checkbox', { name: /^Item 2:/ })).toHaveFocus())
    fireEvent.keyDown(document.activeElement!, { key: 'n' })
    await waitFor(() => expect(item('cl-1042-4', 1).result).toBe('na'))
    fireEvent.keyDown(document.activeElement!, { key: 'k' })
    expect(screen.getByRole('checkbox', { name: /^Item 2:/ })).toHaveFocus()
    fireEvent.keyDown(document.activeElement!, { key: 'Enter' })
    expect(screen.getByRole('group', { name: 'Result for item 2' })).toBeInTheDocument()
  })

  it('marks the rest of a section done and folds it away', async () => {
    await renderApp('/projects/p-p-1042/checklists/cl-1042-4')
    await screen.findByTestId('checklist-percent')
    const sectionId = item('cl-1042-4', 1).sectionId
    const title = item('cl-1042-4', 1).sectionTitle
    fireEvent.click(screen.getByRole('button', { name: `Mark rest of ${title} done` }))
    await waitFor(() => expect(read().checklists.find((c) => c.id === 'cl-1042-4')!.items.filter((i) => i.sectionId === sectionId).every((i) => i.result === 'pass')).toBe(true))
    const header = screen.getByRole('heading', { name: title }).closest('button')!
    await waitFor(() => expect(header).toHaveAttribute('aria-expanded', 'false'))
    expect(within(header).getByText('Complete')).toBeInTheDocument()
  })

  it('sends a problem to the punch list in one tap and links it', async () => {
    await renderApp('/projects/p-p-1042/checklists/cl-1042-3')
    fireEvent.click(await screen.findByRole('button', { name: /Add to punch list/ }))
    await waitFor(() => expect(item('cl-1042-3', 14).issueId).toBeTruthy())
    const issue = read().issues.find((i) => i.id === item('cl-1042-3', 14).issueId)!
    expect(issue.title).toBe('Two IEM channels collide with a local TV station')
    expect(issue.tags).toContain('punch')
    expect(await screen.findByRole('link', { name: new RegExp(issue.title) })).toHaveAttribute('href', `/projects/HOWATLAN-0021142/tasks/${issue.id}`)
  })

  it('adds a task on site to the Other section', async () => {
    await renderApp('/projects/p-p-1042/checklists/cl-1042-2')
    const other = (await screen.findByRole('heading', { name: 'Other' })).closest('[data-slot=card]') as HTMLElement
    fireEvent.click(within(other).getByRole('button', { name: /Add an item/ }))
    fireEvent.change(within(other).getByLabelText('New item in Other'), { target: { value: 'Patch lobby WAP to VLAN 40' } })
    fireEvent.click(within(other).getByRole('button', { name: 'Add' }))
    expect(await screen.findByText('Patch lobby WAP to VLAN 40')).toBeInTheDocument()
    expect(screen.getByText('Added on site')).toBeInTheDocument()
  })

  it('filters to tasks assigned to me and to open tasks', async () => {
    await renderApp('/projects/p-p-1057/checklists/cl-1057-1', 'u-erin-castillo')
    fireEvent.click(await screen.findByRole('radio', { name: 'Mine 2' }))
    expect(screen.getAllByRole('checkbox', { name: /^Item \d+:/ })).toHaveLength(2)
    fireEvent.click(screen.getByRole('radio', { name: /^Open/ }))
    screen.queryAllByRole('checkbox', { name: /^Item \d+:/ }).forEach((box) => expect(box).not.toHaveAttribute('aria-checked', 'true'))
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

describe('checklists for staff off the team', () => {
  const outsiderFor = (projectId: string) => {
    const db = read()
    return db.users.find(
      (u) =>
        u.orgId === 'org-div' && !u.deactivated && u.appRole !== 'admin' && !u.teamId && !/director|vice president|\bvp\b/i.test(u.title) &&
        !db.teams.some((t) => t.leadId === u.id) && !db.projectMembers.some((m) => m.projectId === projectId && m.userId === u.id),
    )!
  }

  it('shows the list view only, with no way to start one', async () => {
    await renderApp('/projects/p-p-1042/checklists', outsiderFor('p-p-1042').id)
    expect(await screen.findByRole('note')).toHaveTextContent('View only')
    expect(screen.queryByRole('button', { name: /Start a checklist/ })).not.toBeInTheDocument()
  })

  it('shows a checklist without letting them tick, sign or add tasks', async () => {
    await renderApp('/projects/HOWATLAN-0021142/checklists/cl-1042-1', outsiderFor('p-p-1042').id)
    expect(await screen.findByRole('note')).toHaveTextContent('View only')
    const first = read().checklists.find((c) => c.id === 'cl-1042-1')!.items.find((i) => !i.result)!
    const toggle = screen.getByRole('checkbox', { name: new RegExp(`: ${first.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) })
    fireEvent.click(toggle)
    await new Promise((r) => setTimeout(r, 50))
    expect(read().checklists.find((c) => c.id === 'cl-1042-1')!.items.find((i) => i.id === first.id)!.result).toBeNull()
    expect(screen.queryByRole('button', { name: /Add an item/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Sign as/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Delete checklist/ })).not.toBeInTheDocument()
  })
})

describe('editing checklist tasks', () => {
  it('moves a task down, into another group, assigns it and deletes a template task from its menu', async () => {
    const user = userEvent.setup()
    await renderApp('/projects/p-p-1042/checklists/cl-1042-4')
    await screen.findByTestId('checklist-percent')
    const first = item('cl-1042-4', 0)
    const second = item('cl-1042-4', 1)
    expect(screen.getAllByRole('button', { name: /^Move item \d+:/ }).length).toBeGreaterThan(1)

    // Task 1 is alone in its group, so move task 2 within its own
    const groupOf2 = read().checklists.find((c) => c.id === 'cl-1042-4')!.items.filter((i) => i.sectionId === second.sectionId)
    if (groupOf2.length > 1) {
      await user.click(screen.getByRole('button', { name: 'Item 2 options' }))
      await user.click(await screen.findByRole('menuitem', { name: /Move down/ }))
      await waitFor(() => expect(item('cl-1042-4', 2).id).toBe(second.id))
    }

    await user.click(screen.getByRole('button', { name: 'Item 1 options' }))
    await user.click(await screen.findByRole('menuitem', { name: /Move to group/ }))
    // A sub menu closes when the test pointer leaves its trigger, so click the item directly
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Other' }))
    await waitFor(() => expect(read().checklists.find((c) => c.id === 'cl-1042-4')!.items.find((i) => i.id === first.id)).toMatchObject({ id: first.id, sectionId: 'other', sectionTitle: 'Other' }))

    const task1 = screen.getAllByRole('button', { name: /^Item \d+ options$/ })[0]
    await user.click(task1)
    await user.click(await screen.findByRole('menuitem', { name: /Assign to/ }))
    fireEvent.click(await screen.findByRole('menuitemradio', { name: /Wes Harlan/ }))
    const top = read().checklists.find((c) => c.id === 'cl-1042-4')!.items[0]
    await waitFor(() => expect(item('cl-1042-4', 0).assignee?.name).toBe('Wes Harlan'))
    expect(within(document.getElementById(`line-${top.id}`)!).getByTestId('assignee')).toHaveTextContent('Wes H.')

    await user.click(screen.getAllByRole('button', { name: /^Item \d+ options$/ })[0])
    await user.click(await screen.findByRole('menuitem', { name: /Delete item/ }))
    await user.click(within(await screen.findByRole('alert')).getByRole('button', { name: /Delete/ }))
    await waitFor(() => expect(read().checklists.find((c) => c.id === 'cl-1042-4')!.items.some((i) => i.id === top.id)).toBe(false))
  })

  it('hides the drag handles and menus for people who can only view', async () => {
    await renderApp('/projects/p-p-1057/checklists/cl-1057-1', 'u-marcus-bell')
    await screen.findByTestId('checklist-percent')
    expect(screen.queryByRole('button', { name: /^Move task/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /options$/ })).not.toBeInTheDocument()
  })

  it('shows every task on the project in one list and ticks one there', async () => {
    const user = userEvent.setup()
    await renderApp('/projects/p-p-1042/checklists')
    await user.click(await screen.findByRole('radio', { name: 'All items' }))
    await user.click(await screen.findByRole('radio', { name: /^All \d+/ }))
    const lists = read().checklists.filter((c) => c.projectId === 'p-p-1042')
    for (const c of lists) expect(screen.getByRole('link', { name: new RegExp(c.name) })).toBeInTheDocument()
    const open = lists.flatMap((c) => c.items.map((i) => ({ c, i }))).find(({ i }) => !i.result)!
    const card = screen.getByLabelText(new RegExp(`^${open.c.name},`))
    await user.click(within(card).getAllByRole('checkbox', { name: open.i.text })[0])
    await waitFor(() => expect(read().checklists.find((c) => c.id === open.c.id)!.items.find((i) => i.id === open.i.id)!.result).toBe('pass'))
  })
})
