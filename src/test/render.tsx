import { render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { makeQueryClient, Providers } from '@/app/providers'
import { routes } from '@/app/router'
import { signInAs } from '@/data/api'
import { resetDemo } from '@/data/store'

/** Render the real app at a path, signed in as a demo persona. */
export async function renderApp(path = '/', userId: string | null = 'u-marcus-bell') {
  resetDemo()
  if (userId) await signInAs(userId)
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  return render(
    <Providers client={makeQueryClient()}>
      <RouterProvider router={router} />
    </Providers>,
  )
}

/** Render a single component with providers. */
export function renderWithProviders(ui: ReactElement) {
  return render(<Providers client={makeQueryClient()}>{ui}</Providers>)
}
