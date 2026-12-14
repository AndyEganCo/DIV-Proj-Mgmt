import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { read } from '@/data/store'
import { renderApp } from '@/test/render'

beforeAll(() => {
  // cmdk and Radix measure and scroll items; jsdom has neither
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  Element.prototype.scrollIntoView ??= () => {}
})

async function openPalette() {
  await screen.findByRole('button', { name: 'Search' })
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
  return screen.findByRole('dialog')
}

describe('global search', () => {
  it('opens with Ctrl K and shows quick actions before typing', async () => {
    await renderApp('/home')
    const dialog = await openPalette()
    expect(within(dialog).getByText('New issue')).toBeInTheDocument()
    expect(within(dialog).getByText('Start punch walk')).toBeInTheDocument()
    expect(within(dialog).getByText('Go to team schedule')).toBeInTheDocument()
  })

  it('finds an issue by number and opens it with the keyboard only', async () => {
    const user = userEvent.setup()
    await renderApp('/home')
    await openPalette()
    const issue = read().issues.find((i) => i.projectId === 'p-p-1042' && i.seq === 12)!
    await user.keyboard('HOWATLAN-0021142-012')
    const dialog = screen.getByRole('dialog')
    await within(dialog).findByText('HOWATLAN-0021142 T-0012')
    await user.keyboard('{Enter}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(
      await screen.findByRole('heading', { name: new RegExp(issue.title.slice(0, 20).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }),
    ).toBeInTheDocument()
  })

  it('picks a project for a punch walk with arrows and Enter', async () => {
    const user = userEvent.setup()
    await renderApp('/home')
    await openPalette()
    await user.keyboard('punch')
    await user.keyboard('{Enter}')
    const dialog = screen.getByRole('dialog')
    expect(await within(dialog).findByText('Start punch walk on')).toBeInTheDocument()
    await user.keyboard('21157{Enter}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('says so when nothing matches', async () => {
    const user = userEvent.setup()
    await renderApp('/home')
    await openPalette()
    await user.keyboard('qqzzxx')
    expect(await screen.findByText(/No matches for "qqzzxx"/)).toBeInTheDocument()
  })

  it('opens from the top bar button', async () => {
    const user = userEvent.setup()
    await renderApp('/home')
    await user.click(await screen.findByRole('button', { name: 'Search' }))
    expect(await screen.findByPlaceholderText(/Search issues, projects/)).toHaveFocus()
  })
})
