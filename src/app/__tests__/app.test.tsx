import { screen } from '@testing-library/react'
import { renderApp } from '@/test/render'

describe('app shell', () => {
  it('sends signed out people to the demo sign in', async () => {
    await renderApp('/home', null)
    expect(await screen.findByText('Every project in one place')).toBeInTheDocument()
    expect(await screen.findByText('Marcus Bell')).toBeInTheDocument()
  })

  it('shows my work for a signed in PM', async () => {
    await renderApp('/home')
    expect(await screen.findByText('My open issues')).toBeInTheDocument()
  })

  it('lists projects', async () => {
    await renderApp('/projects')
    expect(await screen.findByText('Grace Fellowship Worship Center')).toBeInTheDocument()
  })
})
