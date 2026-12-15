import { render, screen } from '@testing-library/react'
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router'
import { RouteError } from '../RouteError'
import { screensLoaded } from '@/app/router'

// Screens load as separate downloads: have them all before any test renders a route
await screensLoaded()

function Boom(): never {
  throw new TypeError("Cannot read properties of undefined (reading 'slice')")
}

it('shows a calm message inside the layout when a page fails', async () => {
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
  const router = createMemoryRouter(
    [{ element: <div><nav>Top bar</nav><Outlet /></div>, children: [{ errorElement: <RouteError />, children: [{ path: '/x', element: <Boom /> }] }] }],
    { initialEntries: ['/x'] },
  )
  render(<RouterProvider router={router} />)
  expect(await screen.findByRole('heading', { name: 'This page could not open' })).toBeInTheDocument()
  expect(screen.getByText('Top bar')).toBeInTheDocument()
  expect(screen.queryByText(/reading 'slice'/)).not.toBeInTheDocument()
  spy.mockRestore()
})
