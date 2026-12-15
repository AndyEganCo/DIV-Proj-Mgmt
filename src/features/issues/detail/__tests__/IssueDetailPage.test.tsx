import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getIssue, listMyNotifications, signInAs } from '@/data/api'
import { read } from '@/data/store'
import { renderApp } from '@/test/render'
import { canonicalProjectPath } from '@/lib/projectRef'

const PATH = '/projects/p-p-1042/issues/i-p-1042-2'

describe('issue detail page', () => {
  it('is view only for staff off the project team', async () => {
    const db = read()
    const issue = db.issues.find((i) => i.projectId === 'p-p-1042')!
    const outsider = db.users.find(
      (u) =>
        u.orgId === 'org-div' && !u.deactivated && u.appRole !== 'admin' && !u.teamId && !/director|vice president|\bvp\b/i.test(u.title) &&
        !db.teams.some((t) => t.leadId === u.id) && !db.projectMembers.some((m) => m.projectId === 'p-p-1042' && m.userId === u.id),
    )!
    await renderApp(`/projects/p-p-1042/issues/${issue.id}`, outsider.id)
    expect(await screen.findByRole('note')).toHaveTextContent('View only')
    expect(screen.getByLabelText('Status')).toBeDisabled()
    expect(screen.getByLabelText('Write an update')).toBeDisabled()
  })

  it('is editable for the project team', async () => {
    await renderApp(PATH)
    expect(await screen.findByLabelText('Status')).toBeEnabled()
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
  })

  it('shows the issue with its fields, people and updates', async () => {
    await renderApp(PATH)
    const detail = (await getIssue('i-p-1042-2'))!
    expect(await screen.findByRole('button', { name: detail.issue.title })).toBeInTheDocument()
    expect(screen.getByText('HOWATLAN-0021142 T-0002')).toBeInTheDocument()
    expect(screen.getByLabelText('Status')).toHaveValue(detail.issue.status)
    expect(screen.getByLabelText('Priority')).toHaveValue(detail.issue.priority)
    await waitFor(() => expect(screen.getByRole('region', { name: 'Inform on complete' })).toHaveTextContent('Marcus Bell'))
    expect(screen.getByLabelText('Write an update')).toBeInTheDocument()
  })

  it('assigns the issue to someone off the team, found by search, and puts them on the team', async () => {
    const user = userEvent.setup()
    await renderApp(PATH)
    const db = read()
    const onTeam = (id: string) => read().projectMembers.some((m) => m.projectId === 'p-p-1042' && m.userId === id)
    const person = db.users.find((u) => u.orgId === 'org-div' && !u.deactivated && u.appRole !== 'admin' && !onTeam(u.id))!
    await user.click(await screen.findByLabelText('Assignee'))
    expect(screen.getByText('Project team')).toBeInTheDocument()
    expect(screen.getByText(/Everyone else/)).toBeInTheDocument()
    await user.type(screen.getByPlaceholderText('Type to search'), person.name)
    await user.click(screen.getByRole('option', { name: new RegExp(person.name) }))
    await waitFor(() => expect(onTeam(person.id)).toBe(true))
    expect(read().issues.find((i) => i.id === 'i-p-1042-2')!.assigneeId).toBe(person.id)
  })

  it('posts an update with an @mention that notifies the person', async () => {
    const user = userEvent.setup()
    await renderApp(PATH)
    const box = await screen.findByLabelText('Write an update')
    await user.type(box, 'Can you check the rack @Sam')
    const list = await screen.findByRole('listbox', { name: 'Mention someone' })
    const option = within(list).getByRole('option', { name: /Sam Rivera/ })
    await user.click(option)
    await user.type(box, 'thanks')
    await user.click(screen.getByRole('button', { name: /Post update/ }))

    await waitFor(() => expect(screen.getByText('@Sam Rivera')).toBeInTheDocument())
    await signInAs('u-sam-rivera')
    const mine = await listMyNotifications()
    expect(mine.some((n) => n.event === 'issue.mentioned' && canonicalProjectPath(n.link) === canonicalProjectPath(PATH))).toBe(true)
  })

  it('mentions someone off the team and replies under an update', async () => {
    const user = userEvent.setup()
    await renderApp(PATH)
    const onTeam = (id: string) => read().projectMembers.some((m) => m.projectId === 'p-p-1042' && m.userId === id)
    const person = read().users.find((u) => u.orgId === 'org-div' && !u.deactivated && !onTeam(u.id) && u.id !== 'u-marcus-bell')!
    const box = await screen.findByLabelText('Write an update')
    await user.type(box, `Looping in @${person.name.split(' ')[0]}`)
    const list = await screen.findByRole('listbox', { name: 'Mention someone' })
    expect(within(list).getByText('Everyone at Diversified')).toBeInTheDocument()
    await user.click(within(list).getByRole('option', { name: new RegExp(person.name) }))
    await user.click(screen.getByRole('button', { name: /Post update/ }))
    await waitFor(() => expect(screen.getByText(`@${person.name}`)).toBeInTheDocument())
    if (person.appRole !== 'admin') expect(onTeam(person.id)).toBe(true)

    const posted = screen.getByText(`@${person.name}`).closest('li')!
    await user.click(within(posted).getByRole('button', { name: /Reply/ }))
    const replyBox = screen.getByLabelText('Write a reply')
    expect(replyBox).toHaveFocus()
    await user.type(replyBox, 'On it')
    await user.click(within(posted).getByRole('button', { name: /^Reply$/ }))
    await waitFor(() => expect(within(posted).getByRole('list', { name: 'Replies' })).toHaveTextContent('On it'))
    const reply = read().comments.find((c) => c.body === 'On it')!
    expect(reply.parentId).toBe(read().comments.find((c) => c.body.startsWith('Looping in'))!.id)
  })

  it('keeps someone tagged after their last name is deleted, and shows the title under the name', async () => {
    const user = userEvent.setup()
    await renderApp(PATH)
    const box = await screen.findByLabelText('Write an update')
    await user.type(box, 'Rack check @Sam')
    const list = await screen.findByRole('listbox', { name: 'Mention someone' })
    const option = within(list).getByRole('option', { name: /Sam Rivera/ })
    const sam = read().users.find((u) => u.name === 'Sam Rivera')!
    if (sam.title) expect(within(option).getByText(sam.title)).toBeInTheDocument()
    await user.click(option)
    // "@Sam Rivera " back to "@Sam "
    await user.type(box, '{Backspace}'.repeat(7) + 'thanks')
    expect(box).toHaveValue('Rack check @Sam thanks')
    expect(within(screen.getByTestId('mention-mirror')).getByText('@Sam')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Post update/ }))
    await waitFor(() => expect(read().comments.some((c) => c.body === 'Rack check @Sam thanks')).toBe(true))
    expect(read().comments.find((c) => c.body === 'Rack check @Sam thanks')!.mentionIds).toEqual([sam.id])
  })

  it('asks for a note when closing and then shows it in the thread and history', async () => {
    const user = userEvent.setup()
    await renderApp(PATH)
    await screen.findByLabelText('Status')
    const before = (await getIssue('i-p-1042-2'))!.issue
    if (before.status === 'Complete' || before.status === 'Cancelled') return

    await user.click(screen.getByRole('button', { name: /Mark complete/ }))
    const dialog = await screen.findByRole('dialog')
    const submit = within(dialog).getByRole('button', { name: 'Close as complete' })
    expect(submit).toBeDisabled()
    await user.type(within(dialog).getByLabelText('Note'), 'Swapped the DSP card')
    await user.click(submit)

    await waitFor(() => expect(screen.getByLabelText('Status')).toHaveValue('Complete'))
    expect(screen.getByText('Closed as complete: Swapped the DSP card')).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: /History/ }))
    const tab = await screen.findByRole('tabpanel')
    await waitFor(() => expect(tab).toHaveTextContent(/Marcus Bell changed Status from .+ to Complete/))
  })

  it('shows a friendly message for an issue that does not exist', async () => {
    await renderApp('/projects/p-p-1042/issues/nope')
    expect(await screen.findByText('Issue not found')).toBeInTheDocument()
  })
})
