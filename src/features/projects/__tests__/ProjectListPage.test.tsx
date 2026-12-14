import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { makeQueryClient, Providers } from '@/app/providers'
import { signInAs } from '@/data/api'
import { read, resetDemo } from '@/data/store'
import { makeXlsx } from '@/test/makeXlsx'
import { ProjectListPage } from '../ProjectListPage'

async function renderList(userId: string) {
  resetDemo()
  await signInAs(userId)
  const router = createMemoryRouter([{ path: '/projects', element: <ProjectListPage /> }, { path: '*', element: null }], { initialEntries: ['/projects'] })
  render(
    <Providers client={makeQueryClient()}>
      <RouterProvider router={router} />
    </Providers>,
  )
}

describe('projects list', () => {
  it('lets an admin import a D365 Projects export after checking it', async () => {
    const user = userEvent.setup()
    await renderList('u-andy-egan')
    await user.click(await screen.findByRole('button', { name: /Import from D365/ }))
    const file = new File(
      [makeXlsx([
        ['Project ID', 'Project name', 'Customer name', 'Project Status', 'Program manager'],
        ['HOWATLAN-0030010', 'Riverside Campus AVL', 'Riverside Church', 'Integration', 'Riley Sutter'],
      ])],
      'Projects_1.xlsx',
    )
    await user.upload(screen.getByLabelText('D365 Projects export'), file)
    expect(await screen.findByRole('heading', { name: 'Check the import' })).toBeInTheDocument()
    expect(screen.getByText('Riverside Campus AVL')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Add 1 project' }))
    await waitFor(() => expect(read().projects.some((p) => p.number === 'HOWATLAN-0030010')).toBe(true))
    expect(await screen.findByRole('link', { name: 'Riverside Campus AVL' })).toBeInTheDocument()
  })

  it('shows a plain message for the wrong file', async () => {
    const user = userEvent.setup()
    await renderList('u-andy-egan')
    await user.click(await screen.findByRole('button', { name: /Import from D365/ }))
    await user.upload(screen.getByLabelText('D365 Projects export'), new File([makeXlsx([['TASK NUM', 'SHORT DESC']])], 'tracker.xlsx'))
    expect(await screen.findByText(/does not look like a D365 Projects export/)).toBeInTheDocument()
  })

  it('has no import for people who are not admins', async () => {
    await renderList('u-marcus-bell')
    expect(await screen.findByRole('heading', { name: 'Projects' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Import from D365/ })).not.toBeInTheDocument()
  })
})
