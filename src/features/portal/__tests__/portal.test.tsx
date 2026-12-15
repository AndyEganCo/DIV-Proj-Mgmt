import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { read } from '@/data/store'
import { renderApp } from '@/test/render'
import { canonicalProjectPath } from '@/lib/projectRef'

// Radix Switch measures itself; jsdom has no ResizeObserver
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const CLIENT = 'u-renee-ellison'
const P = 'p-p-1042'
const hiddenItem = () => read().issues.find((i) => i.projectId === P && !i.clientVisible && i.status !== 'Cancelled')!
const waiting = () => read().clientApprovals.find((a) => a.projectId === P && a.status === 'requested')!

describe('client portal', () => {
  it('sends a client who signs in to the portal home with their project', async () => {
    await renderApp('/home', CLIENT)
    expect(await screen.findByRole('heading', { name: 'Your projects' })).toBeInTheDocument()
    expect(await screen.findByRole('link', { name: /Grace Fellowship Worship Center/ })).toHaveAttribute('href', `/portal/projects/${P}`)
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
  })

  it('keeps a client out of internal screens', async () => {
    await renderApp(`/projects/${P}/issues`, CLIENT)
    expect(await screen.findByRole('heading', { name: 'Your projects' })).toBeInTheDocument()
  })

  it('keeps Diversified people out of the portal', async () => {
    await renderApp('/portal', 'u-marcus-bell')
    await waitFor(() => expect(screen.queryByText('Client portal')).not.toBeInTheDocument())
    expect(screen.getAllByRole('navigation').length).toBeGreaterThan(0)
  })

  it('shows project status, what is waiting on the client, and nothing internal', async () => {
    await renderApp(`/portal/projects/${P}`, CLIENT)
    expect(await screen.findByRole('heading', { name: 'Grace Fellowship Worship Center' })).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Project stage' })).toBeInTheDocument()
    expect(screen.getAllByText('Marcus Bell').length).toBeGreaterThan(0)
    expect(await screen.findByRole('heading', { name: /Waiting on you/ })).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'Review' }).length).toBeGreaterThanOrEqual(3)
    expect(screen.getByRole('link', { name: 'Answer' })).toBeInTheDocument()
    expect(screen.queryByText(hiddenItem().title)).not.toBeInTheDocument()
  })

  it('keeps sign offs on the punch list tab and documents on theirs', async () => {
    await renderApp(`/portal/projects/${P}?tab=items`, CLIENT)
    expect(await screen.findByText(/Needs your sign off/, { selector: '[data-slot=card-title]' })).toBeInTheDocument()
    expect(screen.queryByText(hiddenItem().title)).not.toBeInTheDocument()
    await renderApp(`/portal/projects/${P}?tab=documents`, CLIENT)
    expect(await screen.findByText('AV Drawing Set')).toBeInTheDocument()
  })

  it('shows change orders with sell prices only on the decisions tab', async () => {
    await renderApp(`/portal/projects/${P}?tab=decisions`, CLIENT)
    expect(await screen.findByText('CO-003', { selector: 'span.font-mono.text-xs.text-muted-foreground' })).toBeInTheDocument()
    expect(screen.queryByText('CO-004')).not.toBeInTheDocument()
    expect(screen.queryByText(/margin|unit cost/i)).not.toBeInTheDocument()
  })

  it('says not found for an item that is not shared', async () => {
    await renderApp(`/portal/projects/${P}/items/${hiddenItem().id}`, CLIENT)
    expect(await screen.findByRole('heading', { name: 'Item not found' })).toBeInTheDocument()
  })

  it('says not found for another project', async () => {
    await renderApp('/portal/projects/p-p-1057', CLIENT)
    expect(await screen.findByRole('heading', { name: 'Project not found' })).toBeInTheDocument()
  })

  it('lets the client sign off an item, and the PM is told', async () => {
    const user = userEvent.setup()
    await renderApp('/home', CLIENT)
    const issueId = waiting().issueId
    const issue = read().issues.find((i) => i.id === issueId)!
    await user.click(await screen.findByRole('link', { name: /Grace Fellowship Worship Center/ }))
    await user.click(await screen.findByRole('button', { name: 'Punch list' }))
    const card = (await screen.findByText(issue.title, { selector: 'div' })).closest('li')!
    await user.click(within(card as HTMLElement).getByRole('link', { name: 'Review' }))
    expect(await screen.findByRole('heading', { name: issue.title })).toBeInTheDocument()

    await user.type(screen.getByLabelText(/Note for the team/), 'Looks right from the floor')
    await user.click(screen.getByRole('button', { name: 'Sign off' }))
    expect(await screen.findByText(/Renee Ellison signed off on/)).toBeInTheDocument()
    expect(read().notifications.some((n) => n.userId === 'u-marcus-bell' && n.event === 'client.approved' && n.link.endsWith(issueId))).toBe(true)
  })

  it('needs a note before sending an item back', async () => {
    const user = userEvent.setup()
    const issueId = waiting().issueId
    await renderApp(`/portal/projects/${P}/items/${issueId}`, CLIENT)
    const back = await screen.findByRole('button', { name: 'Send back' })
    expect(back).toBeDisabled()
    await user.type(screen.getByLabelText(/Note for the team/), 'Two grilles still look white')
    await user.click(back)
    await waitFor(() => expect(read().clientApprovals.find((a) => a.issueId === issueId && a.status === 'rejected')).toBeTruthy())
  })

  it('lets the client send a message to the team', async () => {
    const user = userEvent.setup()
    const issueId = waiting().issueId
    await renderApp(`/portal/projects/${P}/items/${issueId}`, CLIENT)
    await user.type(await screen.findByLabelText('Message the team'), 'Can we walk it Sunday?')
    await user.click(screen.getByRole('button', { name: 'Send message' }))
    expect(await screen.findByText('Can we walk it Sunday?')).toBeInTheDocument()
  })
})

describe('asking the client to sign off', () => {
  it('PM shares an internal issue for sign off from the issue page', async () => {
    const user = userEvent.setup()
    const issue = hiddenItem()
    await renderApp(`/projects/${P}/issues/${issue.id}`, 'u-marcus-bell')
    await user.click(await screen.findByRole('button', { name: 'Ask client to sign off' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/This makes the issue client visible/)).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText(/What are you asking/), 'Grommet is in. Please confirm.')
    await user.click(within(dialog).getByRole('button', { name: 'Send for sign off' }))
    expect(await screen.findByText(/Waiting on Renee Ellison/)).toBeInTheDocument()
    expect(read().issues.find((i) => i.id === issue.id)!.clientVisible).toBe(true)
    expect(read().notifications.some((n) => n.userId === CLIENT && canonicalProjectPath(n.link) === canonicalProjectPath(`/portal/projects/${P}/items/${issue.id}`))).toBe(true)
  })
})
