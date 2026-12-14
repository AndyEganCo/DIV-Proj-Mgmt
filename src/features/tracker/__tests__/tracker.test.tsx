import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderApp } from '@/test/render'

describe('standalone issue tracker', () => {
  beforeEach(() => localStorage.clear())

  it('is the home page after sign in, without the full app nav', async () => {
    await renderApp('/')
    expect(await screen.findByRole('heading', { name: 'Issues' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Team schedule/ })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'See the full Project Hub' })).toHaveAttribute('href', '/home')
    expect(await screen.findByTestId('issue-table')).toBeInTheDocument()
  })

  it('opens an issue inside the tracker and links back to its project', async () => {
    const user = userEvent.setup()
    await renderApp('/tracker')
    const table = await screen.findByTestId('issue-table')
    const first = within(table).getAllByRole('link')[0]
    expect(first.getAttribute('href')).toMatch(/^\/tracker\/projects\/[^/]+\/issues\/[^/]+$/)
    await user.click(first)
    const back = await screen.findByRole('link', { name: /All issues on this project/ })
    expect(back.getAttribute('href')).toMatch(/^\/tracker\?project=/)
    expect(screen.queryByText('Show on the floor plan')).not.toBeInTheDocument()
  })

  it('shows Excel import once one project is picked', async () => {
    await renderApp('/tracker?project=p-p-1042')
    expect(await screen.findByRole('button', { name: /Import from Excel/ })).toBeInTheDocument()
  })

  it('keeps the new issue shortcut working from the root', async () => {
    await renderApp('/?new=issue')
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })

  it('keeps project issue links in the full hub', async () => {
    await renderApp('/projects/p-p-1042/issues')
    const table = await screen.findByTestId('issue-table')
    expect(within(table).getAllByRole('link')[0].getAttribute('href')).toMatch(/^\/projects\//)
  })
})
