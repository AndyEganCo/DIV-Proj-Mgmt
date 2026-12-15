import { render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { makeQueryClient, Providers } from '@/app/providers'
import { routes, screensLoaded } from '@/app/router'
import { signInAs } from '@/data/api'
import { resetDemo, write } from '@/data/store'
import { now, todayISO } from '@/lib/dates'

// Every screen's code loads when this helper is imported, outside any test's time limit, as it
// did before screens were split into their own downloads
await screensLoaded()

/**
 * Render the real app at a path, signed in as a demo persona. The daily
 * reminder job, which the app runs on load, is marked done for today unless
 * a test asks for it, so it cannot add notices mid test.
 */
export async function renderApp(path = '/', userId: string | null = 'u-marcus-bell', { dailyJob = false } = {}) {
  resetDemo()
  if (!dailyJob)
    write((db) =>
      db.jobRuns.unshift({
        id: 'job-test',
        job: 'daily',
        date: todayISO(),
        ranAt: now().toISOString(),
        trigger: 'auto',
        ranById: null,
        summary: { dueSoon: 0, pastDue: 0, dailyDigests: 0, meetingDigests: 0 },
        sentKeys: [],
      }),
    )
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
