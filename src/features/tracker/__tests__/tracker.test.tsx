import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getCurrentUserId } from '@/data/api'
import { renderApp } from '@/test/render'

describe('start page', () => {
  beforeEach(() => localStorage.clear())

  it('offers the issue tracker on its own or the full Project Hub', async () => {
    await renderApp('/', null)
    expect(await screen.findByRole('heading', { name: 'Where do you want to start?' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Issue tracker/ })).toHaveAttribute('href', '/tracker')
    expect(screen.getByRole('link', { name: /Project Hub/ })).toHaveAttribute('href', '/home')
  })
})

describe('standalone issue tracker', () => {
  beforeEach(() => localStorage.clear())

  it('signs in a demo person by itself and links to no other page', async () => {
    await renderApp('/tracker', null)
    expect(await screen.findByRole('heading', { name: 'Issues' })).toBeInTheDocument()
    expect(getCurrentUserId()).toBe('u-marcus-bell')
    expect(await screen.findByTestId('issue-table')).toBeInTheDocument()
    screen.getAllByRole('link').forEach((a) => expect(a.getAttribute('href')).toMatch(/^\/tracker/))
  })

  it('switches person in place from the account menu', async () => {
    const user = userEvent.setup()
    await renderApp('/tracker')
    await user.click(await screen.findByRole('button', { name: 'Account' }))
    expect(screen.queryByText(/Project Hub/)).not.toBeInTheDocument()
    await user.click(await screen.findByRole('menuitem', { name: /Wes Harlan/ }))
    expect(getCurrentUserId()).toBe('u-wes-harlan')
  })

  it('opens an issue inside the tracker with no links out', async () => {
    const user = userEvent.setup()
    await renderApp('/tracker')
    const table = await screen.findByTestId('issue-table')
    const first = within(table).getAllByRole('link')[0]
    expect(first.getAttribute('href')).toMatch(/^\/tracker\/projects\/[^/]+\/issues\/[^/]+$/)
    await user.click(first)
    const back = await screen.findByRole('link', { name: /All issues on this project/ })
    expect(back.getAttribute('href')).toMatch(/^\/tracker\?project=/)
    screen.getAllByRole('link').forEach((a) => expect(a.getAttribute('href')).toMatch(/^\/tracker/))
  })

  it('shows Excel import once one project is picked', async () => {
    await renderApp('/tracker?project=p-p-1042')
    expect(await screen.findByRole('button', { name: /Import from Excel/ })).toBeInTheDocument()
  })

  it('opens the new issue form from the link', async () => {
    await renderApp('/tracker?new=issue')
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })

  it('keeps project issue links in the full hub', async () => {
    await renderApp('/projects/p-p-1042/issues')
    const table = await screen.findByTestId('issue-table')
    expect(within(table).getAllByRole('link')[0].getAttribute('href')).toMatch(/^\/projects\//)
  })
})
