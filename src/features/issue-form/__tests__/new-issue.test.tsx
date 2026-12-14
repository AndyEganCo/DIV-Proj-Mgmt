import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { read } from '@/data/store'
import { renderApp } from '@/test/render'
import { emptyIssueForm, issueFormSchema, toNewIssue } from '../schema'

// Radix Switch measures itself; jsdom has no ResizeObserver
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

vi.mock('@/lib/images', async (orig) => ({
  ...(await orig<typeof import('@/lib/images')>()),
  downscaleImage: vi.fn(async () => 'data:image/jpeg;base64,' + 'B'.repeat(2000)),
}))

describe('issue form schema', () => {
  it('requires a project and a title', () => {
    const result = issueFormSchema.safeParse(emptyIssueForm())
    expect(result.success).toBe(false)
    const fields = result.error!.issues.map((i) => i.path[0])
    expect(fields).toEqual(expect.arrayContaining(['projectId', 'title']))
  })

  it('maps blanks to nulls for the api', () => {
    const v = { ...emptyIssueForm('p-p-1042'), title: '  Projector flicker  ', dueDate: '2026-12-20' }
    expect(issueFormSchema.safeParse(v).success).toBe(true)
    expect(toNewIssue(v)).toMatchObject({ title: 'Projector flicker', dueDate: '2026-12-20', assigneeId: null, locationId: null })
  })
})

describe('new issue dialog', () => {
  it('logs an issue with a photo from inside a project and notifies the assignee and PM', async () => {
    const user = userEvent.setup()
    await renderApp('/projects/p-p-1042/issues', 'u-wes-harlan')
    await user.click(await screen.findByRole('button', { name: /new issue/i }))

    const dialog = await screen.findByRole('dialog')
    const project = within(dialog).getByLabelText('Project') as HTMLSelectElement
    expect(project.value).toBe('p-p-1042')

    // Title gets focus first so a phone user can start typing straight away
    const title = within(dialog).getByLabelText('Title')
    await waitFor(() => expect(title).toHaveFocus())
    await user.type(title, 'Rack 2 rear door will not latch')
    await user.click(within(dialog).getByRole('radio', { name: 'High' }))

    const assignee = within(dialog).getByLabelText('Assignee') as HTMLSelectElement
    await waitFor(() => expect(assignee.options.length).toBeGreaterThan(1))
    const assigneeId = Array.from(assignee.options).find((o) => o.value && o.value !== 'u-wes-harlan')!.value
    await user.selectOptions(assignee, assigneeId)

    const file = new File(['x'], 'IMG_2231.jpg', { type: 'image/jpeg' })
    await user.upload(within(dialog).getByTestId('photo-library-input'), file)
    expect(await within(dialog).findByRole('button', { name: 'Open Photo 1.jpg' })).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Log issue with photo' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await screen.findByText(/T-\d{4} logged/)).toBeInTheDocument()

    const db = read()
    const issue = db.issues.find((i) => i.title === 'Rack 2 rear door will not latch')!
    expect(issue).toMatchObject({ projectId: 'p-p-1042', priority: 'High', assigneeId })
    expect(db.attachments.filter((a) => a.issueId === issue.id)).toHaveLength(1)
    const notified = db.notifications.filter((n) => n.link.endsWith(issue.id)).map((n) => n.userId)
    expect(notified).toEqual(expect.arrayContaining([assigneeId, issue.ownerPmId]))
    expect(db.outbox.some((o) => o.link.endsWith(issue.id) && o.event === 'issue.created')).toBe(true)
  })

  it('shows a labelled error when the title is missing', async () => {
    const user = userEvent.setup()
    await renderApp('/home', 'u-wes-harlan')
    await user.click(await screen.findByRole('button', { name: /new issue/i }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Log issue' }))
    const title = within(dialog).getByLabelText('Title')
    expect(await within(dialog).findByText('Add a short title')).toBeInTheDocument()
    expect(title).toHaveAttribute('aria-invalid', 'true')
    expect(title).toHaveAccessibleDescription('Add a short title')
  })
})
