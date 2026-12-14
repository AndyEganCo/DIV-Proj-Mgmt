import { selectOption } from '@/test/selectOption'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { read } from '@/data/store'
import { renderApp } from '@/test/render'

describe('projects page', () => {
  it('opens a PM on their own projects and lets them see all', async () => {
    const user = userEvent.setup()
    await renderApp('/projects', 'u-marcus-bell')
    const show = await screen.findByLabelText('Show')
    expect(show).toHaveValue('myProjects')
    const db = read()
    const mine = db.projects.filter((p) => p.pmId === 'u-marcus-bell' || db.projectMembers.some((m) => m.projectId === p.id && m.userId === 'u-marcus-bell'))
    await waitFor(() => expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(mine.length))
    expect(screen.getByRole('heading', { name: 'Projects', level: 1 })).toBeInTheDocument()
    await selectOption(user, show, 'everyone')
    await waitFor(() => expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(db.projects.length))
    expect(screen.getByRole('heading', { name: 'All projects', level: 1 })).toBeInTheDocument()
  })

  it('shows directors every project', async () => {
    await renderApp('/projects', 'u-dana-whitfield')
    await waitFor(() => expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(read().projects.length))
  })
})
