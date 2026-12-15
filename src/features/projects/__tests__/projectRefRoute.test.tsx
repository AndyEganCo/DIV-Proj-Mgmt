import { render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { makeQueryClient, Providers } from '@/app/providers'
import { buildRoutes } from '@/app/router'
import { signInAs } from '@/data/api'
import { resetDemo } from '@/data/store'
import { screensLoaded } from '@/app/router'

// Screens load as separate downloads: have them all before any test renders a route
await screensLoaded()

async function renderAt(path: string) {
  resetDemo()
  await signInAs('u-marcus-bell')
  const router = createMemoryRouter(buildRoutes('demo'), { initialEntries: [path] })
  render(
    <Providers client={makeQueryClient()}>
      <RouterProvider router={router} />
    </Providers>,
  )
  return router
}

describe('project addresses use the D365 number', () => {
  it('opens a project by its number', async () => {
    const router = await renderAt('/projects/HOWATLAN-0021142/tasks')
    const tabs = await screen.findByRole('navigation', { name: 'Project sections' })
    expect(router.state.location.pathname).toBe('/projects/HOWATLAN-0021142/tasks')
    expect(within(tabs).getByRole('link', { name: 'Tasks' })).toHaveAttribute('href', '/projects/HOWATLAN-0021142/tasks')
  })

  it('sends an old id link on to the number, keeping the tab, query and hash', async () => {
    const router = await renderAt('/projects/p-p-1042/tasks/i-p-1042-2?from=email#updates')
    await waitFor(() => expect(router.state.location.pathname).toBe('/projects/HOWATLAN-0021142/tasks/i-p-1042-2'))
    expect(router.state.location.search).toBe('?from=email')
    expect(router.state.location.hash).toBe('#updates')
  })

  it('upper cases a number typed in lower case', async () => {
    const router = await renderAt('/projects/howatlan-0021142')
    await waitFor(() => expect(router.state.location.pathname).toBe('/projects/HOWATLAN-0021142'))
  })

  it('shows not found for a number that names no project', async () => {
    await renderAt('/projects/HOWATLAN-0000001')
    expect(await screen.findByText('Project not found.')).toBeInTheDocument()
  })

  it('links the projects list to numbers', async () => {
    await renderAt('/projects')
    const links = await screen.findAllByRole('link', { name: /Kessler|Grace|Hartwell|Pine|Summit|Riverside|Northgate|Cedar|Harbor|Lakeside|Westbrook|Meridian/ })
    expect(links.some((a) => /^\/projects\/HOWATLAN-\d{7}/.test(a.getAttribute('href') ?? ''))).toBe(true)
    expect(links.every((a) => !/^\/projects\/p-/.test(a.getAttribute('href') ?? ''))).toBe(true)
  })
})
