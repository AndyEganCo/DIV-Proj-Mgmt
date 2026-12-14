import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { makeQueryClient, Providers } from '@/app/providers'
import { signInAs } from '@/data/api'
import { read, resetDemo } from '@/data/store'
import { makeXlsx } from '@/test/makeXlsx'
import type { ProjectSummary } from '@/data/api'
import { filterProjects, ProjectListPage, sortProjects } from '../ProjectListPage'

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

describe('projects list sort and search', () => {
  const p = (number: string, name: string, client: string, openIssues: number, status?: string) =>
    ({ number, name, client: { name: client }, openIssues, d365: status ? { status } : undefined }) as unknown as ProjectSummary
  const list = [
    p('HOWATLAN-0000010', 'Zion Chapel', 'Alpha Church', 2, 'Integration'),
    p('HOWATLAN-0000002', 'Atrium', 'Gamma Arts', 9),
    p('HOWATLAN-0000100', 'Main Hall', 'Beta School', 0, 'Closed'),
  ]

  it('sorts project IDs as numbers, by any column, with blanks last', () => {
    expect(sortProjects(list, { key: 'number', dir: 'asc' }).map((x) => x.name)).toEqual(['Atrium', 'Zion Chapel', 'Main Hall'])
    expect(sortProjects(list, { key: 'openIssues', dir: 'desc' }).map((x) => x.name)).toEqual(['Atrium', 'Zion Chapel', 'Main Hall'])
    expect(sortProjects(list, { key: 'status', dir: 'desc' }).map((x) => x.name)).toEqual(['Zion Chapel', 'Main Hall', 'Atrium'])
  })

  it('filters on every word and on D365 status', () => {
    expect(filterProjects(list, 'church zion', '').map((x) => x.name)).toEqual(['Zion Chapel'])
    expect(filterProjects(list, '', 'Closed').map((x) => x.name)).toEqual(['Main Hall'])
    expect(filterProjects(list, '0000002', '').map((x) => x.name)).toEqual(['Atrium'])
  })

  it('sorts the table from a column header', async () => {
    const user = userEvent.setup()
    await renderList('u-andy-egan')
    const header = await screen.findByRole('button', { name: /Open issues/ })
    await user.click(header)
    expect(header.closest('th')).toHaveAttribute('aria-sort', 'descending')
    await user.click(header)
    expect(header.closest('th')).toHaveAttribute('aria-sort', 'ascending')
  })
})
