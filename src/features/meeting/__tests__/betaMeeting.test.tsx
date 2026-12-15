import { render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { featureOnIn } from '@/app/features'
import { makeQueryClient, Providers } from '@/app/providers'
import { buildRoutes } from '@/app/router'
import { canEditProjectIn, signInAs } from '@/data/api'
import { CLOUD_TABLES } from '@/data/cloud/tables'
import { KIND_EVENT } from '@/data/cloud/notifications'
import { normalizeRow } from '@/data/cloud/normalize'
import { read, resetDemo } from '@/data/store'
import type { MeetingMinutes } from '@/data/types'
import { setEditionForTests } from '@/lib/edition'
import { screensLoaded } from '@/app/router'

// Screens load as separate downloads: have them all before any test renders a route
await screensLoaded()

const PROJECT = 'p-p-1042'

afterEach(() => setEditionForTests('demo'))

async function renderBeta(path: string, userId = 'u-andy-egan') {
  resetDemo()
  setEditionForTests('beta')
  await signInAs(userId)
  const router = createMemoryRouter(buildRoutes('beta'), { initialEntries: [path] })
  render(
    <Providers client={makeQueryClient()}>
      <RouterProvider router={router} />
    </Providers>,
  )
  return router
}

/** Diversified staff who can see the project but not change it */
function staffOffTheTeam() {
  resetDemo()
  const db = read()
  const u = db.users.find((x) => x.orgId === 'org-div' && x.appRole !== 'admin' && !canEditProjectIn(db, x, PROJECT))
  if (!u) throw new Error('no staff member off the team in the seed')
  return u.id
}

describe('meeting agenda and minutes on the beta', () => {
  it('is switched on, with the team email still off', () => {
    expect(featureOnIn('beta', 'meeting')).toBe(true)
    expect(featureOnIn('beta', 'meetingDigest')).toBe(false)
  })

  it('saves minutes to their own table, before the history that points at them', () => {
    const keys = CLOUD_TABLES.map((t) => t.key)
    const minutes = CLOUD_TABLES.find((t) => t.key === 'minutes')!
    expect(minutes.table).toBe('meeting_minutes')
    expect(keys.indexOf('minutes')).toBeLessThan(keys.indexOf('activity'))
    expect(minutes.projectId!({ projectId: PROJECT })).toBe(PROJECT)
    expect(KIND_EVENT.minutes).toBe('minutes.published')
  })

  it('fills minutes that were written without the app', () => {
    const m = normalizeRow('meeting_minutes', { id: 'mm-x', projectId: PROJECT, attendeeIds: ['u1', 7], actionItems: [{ text: 'Order fans' }, null] }, { created_at: '2026-12-15T15:00:00Z' }) as MeetingMinutes
    expect(m).toMatchObject({ title: 'Weekly project call', date: '2026-12-15', status: 'draft', notes: '', decisions: [], guests: [], attendeeIds: ['u1'], publishedAt: null })
    expect(m.actionItems).toEqual([{ id: 'ai-0', text: 'Order fans', ownerId: null, dueDate: null, issueId: null, done: false }])
  })

  it('shows the agenda with print and Excel, and no team email', async () => {
    await renderBeta(`/projects/${PROJECT}/meeting`)
    expect(await screen.findByText(/Prepared/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Print or save PDF/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Excel/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Team digest/ })).not.toBeInTheDocument()
    expect((await screen.findAllByRole('button', { name: /Edit next step for/ })).length).toBeGreaterThan(0)
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
  })

  it('is view only for staff off the team', async () => {
    const id = staffOffTheTeam()
    await renderBeta(`/projects/${PROJECT}/meeting`, id)
    expect(await screen.findByText(/Prepared/)).toBeInTheDocument()
    expect(await screen.findByRole('note')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Edit next step for/ })).not.toBeInTheDocument()
  })

  it('lets staff off the team read minutes but not start them', async () => {
    const id = staffOffTheTeam()
    await renderBeta(`/projects/${PROJECT}/meeting/minutes`, id)
    expect(await screen.findByRole('heading', { name: 'Meeting minutes' })).toBeInTheDocument()
    expect(await screen.findByRole('note')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Start today's minutes|Continue draft/ })).not.toBeInTheDocument()
  })
})
