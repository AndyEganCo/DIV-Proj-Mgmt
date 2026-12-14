import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderApp } from '@/test/render'

// Radix Switch in the new issue form measures itself; jsdom has no ResizeObserver
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

describe('mobile app shell', () => {
  it('shows the bottom tab bar with My work, Issues, New, Schedule and More', async () => {
    await renderApp('/home')
    const tabs = await screen.findByRole('navigation', { name: 'Tabs' })
    expect(within(tabs).getByRole('link', { name: /My work/ })).toHaveAttribute('href', '/home')
    expect(within(tabs).getByRole('link', { name: /Issues/ })).toHaveAttribute('href', '/issues')
    expect(within(tabs).getByRole('link', { name: /Schedule/ })).toHaveAttribute('href', '/schedule')
    expect(within(tabs).getByRole('button', { name: 'Log issue' })).toBeInTheDocument()
    expect(within(tabs).getByRole('button', { name: /More/ })).toBeInTheDocument()
  })

  it('opens the new issue form from the New tab', async () => {
    await renderApp('/home')
    const tabs = await screen.findByRole('navigation', { name: 'Tabs' })
    await userEvent.click(within(tabs).getByRole('button', { name: 'Log issue' }))
    expect(await within(await screen.findByRole('dialog')).findByText(/Title is all you need/)).toBeInTheDocument()
  })

  it('opens the new issue form from the home screen shortcut link', async () => {
    await renderApp('/home?new=issue')
    expect(await within(await screen.findByRole('dialog')).findByText(/Title is all you need/)).toBeInTheDocument()
  })

  it('opens the full navigation from More', async () => {
    await renderApp('/home')
    const tabs = await screen.findByRole('navigation', { name: 'Tabs' })
    await userEvent.click(within(tabs).getByRole('button', { name: /More/ }))
    const sheet = await screen.findByRole('dialog')
    expect(within(sheet).getByRole('link', { name: /Shipping/ })).toBeInTheDocument()
  })

  it('suggests dark mode to an install lead and switches on accept', async () => {
    await renderApp('/home', 'u-wes-harlan')
    expect(await screen.findByText('Try dark mode in the field')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Use dark mode' }))
    expect(document.documentElement).toHaveClass('dark')
    expect(screen.queryByText('Try dark mode in the field')).not.toBeInTheDocument()
    document.documentElement.classList.remove('dark')
  })

  it('does not suggest dark mode to a PM', async () => {
    await renderApp('/home')
    await screen.findByText('My open issues')
    expect(screen.queryByText('Try dark mode in the field')).not.toBeInTheDocument()
  })
})
