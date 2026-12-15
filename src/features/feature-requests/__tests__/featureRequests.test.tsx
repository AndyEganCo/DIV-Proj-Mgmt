import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import {
  addFeatureComment,
  applyVote,
  createFeatureRequest,
  deleteFeatureRequest,
  listFeatureRequests,
  nextVote,
  setFeatureRequestStatus,
  signInAs,
  sortFeatureRequests,
  updateFeatureRequest,
  voteFeatureRequest,
} from '@/data/api'
import { KIND_EVENT } from '@/data/cloud/notifications'
import { read, resetDemo } from '@/data/store'
import { renderApp } from '@/test/render'
import { similarRequests } from '../parts'

const PM = 'u-marcus-bell'
const DE = 'u-jordan-pike'
const ADMIN = 'u-andy-egan'

const get = async (id: string) => (await listFeatureRequests()).find((r) => r.id === id)!

describe('feature requests', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs(PM)
  })

  it('votes like Reddit: click again to take it back, the other arrow switches', () => {
    expect(nextVote(0, 1)).toBe(1)
    expect(nextVote(1, 1)).toBe(0)
    expect(nextVote(1, -1)).toBe(-1)
    expect(nextVote(-1, -1)).toBe(0)
    const r = { ups: 3, downs: 1, score: 2, myVote: 1 as const }
    expect(applyVote(r as never, -1)).toMatchObject({ ups: 2, downs: 2, score: 0, myVote: -1 })
  })

  it('sorts top by score then newest, and new by date', () => {
    const a = { id: 'a', score: 5, createdAt: '2026-12-01T00:00:00Z' }
    const b = { id: 'b', score: 5, createdAt: '2026-12-03T00:00:00Z' }
    const c = { id: 'c', score: 9, createdAt: '2026-11-01T00:00:00Z' }
    expect(sortFeatureRequests([a, b, c] as never[], 'top').map((x: { id: string }) => x.id)).toEqual(['c', 'b', 'a'])
    expect(sortFeatureRequests([a, b, c] as never[], 'new').map((x: { id: string }) => x.id)).toEqual(['b', 'a', 'c'])
  })

  it('posts with the author upvote, one vote per person', async () => {
    const id = await createFeatureRequest({ title: '  Copy a checklist between rooms ', body: 'Saves time on big jobs' })
    let r = await get(id)
    expect(r).toMatchObject({ title: 'Copy a checklist between rooms', score: 1, myVote: 1, status: 'open' })
    await signInAs(DE)
    await voteFeatureRequest(id, -1)
    await voteFeatureRequest(id, -1)
    r = await get(id)
    expect(r).toMatchObject({ ups: 1, downs: 1, score: 0, myVote: -1 })
    await voteFeatureRequest(id, 1)
    expect(await get(id)).toMatchObject({ ups: 2, downs: 0, score: 2, myVote: 1 })
    await voteFeatureRequest(id, 0)
    expect((await get(id)).score).toBe(1)
    expect(read().featureVotes.filter((v) => v.requestId === id)).toHaveLength(1)
  })

  it('needs a real title', async () => {
    await expect(createFeatureRequest({ title: 'x', body: '' })).rejects.toThrow(/at least 3/)
  })

  it('lets only the author or an admin edit, and only admins set status', async () => {
    const id = await createFeatureRequest({ title: 'Bulk close issues', body: '' })
    await signInAs(DE)
    await voteFeatureRequest(id, 1)
    await expect(updateFeatureRequest(id, { title: 'Hijacked', body: '' })).rejects.toThrow()
    await expect(deleteFeatureRequest(id)).rejects.toThrow()
    await expect(setFeatureRequestStatus(id, 'planned', '')).rejects.toThrow()
    await signInAs(ADMIN)
    await setFeatureRequestStatus(id, 'planned', 'Next sprint')
    expect(await get(id)).toMatchObject({ status: 'planned', statusNote: 'Next sprint', statusBy: ADMIN })
    const notes = read().notifications.filter((n) => n.event === 'feature.status' && n.link === `/feature-requests/${id}`)
    expect(notes.map((n) => n.userId).sort()).toEqual([DE, PM].sort())
    expect(notes.find((n) => n.userId === PM)!.title).toBe('Your feature request is now Planned')
  })

  it('tells the author about comments, not the commenter', async () => {
    const id = await createFeatureRequest({ title: 'Room by room punch report', body: '' })
    await addFeatureComment(id, 'My own note')
    expect(read().notifications.filter((n) => n.event === 'feature.commented')).toHaveLength(0)
    await signInAs(DE)
    await addFeatureComment(id, 'Yes please')
    expect(read().notifications.filter((n) => n.event === 'feature.commented' && n.userId === PM)).toHaveLength(1)
    expect((await get(id)).commentCount).toBe(2)
  })

  it('maps the server notice kinds', () => {
    expect(KIND_EVENT.feature_status).toBe('feature.status')
    expect(KIND_EVENT.feature_comment).toBe('feature.commented')
  })

  it('finds similar requests by shared words', async () => {
    const list = await listFeatureRequests()
    expect(similarRequests('schedule to excel please', list).map((r) => r.title)).toContain('Export the team schedule to Excel')
    expect(similarRequests('zz', list)).toEqual([])
  })

  it('shows the board from the top bar and votes', async () => {
    await renderApp('/home', PM)
    fireEvent.click(await screen.findByRole('link', { name: 'Feature requests' }))
    expect(await screen.findByRole('heading', { name: 'Feature requests' })).toBeInTheDocument()
    const row = (await screen.findAllByRole('button', { name: 'Upvote' }))[0].closest('li')!
    const before = Number(within(row).getByLabelText(/^Score/).textContent)
    fireEvent.click(within(row).getByRole('button', { name: 'Upvote' }))
    await waitFor(() => expect(Number(within(row).getByLabelText(/^Score/).textContent)).toBe(before + 1))
    expect(within(row).getByRole('button', { name: 'Remove upvote' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('opens a request with its comments', async () => {
    await renderApp('/feature-requests/fr-1', PM)
    expect(await screen.findByRole('heading', { name: 'Export the team schedule to Excel' })).toBeInTheDocument()
    expect(await screen.findByText('Same for bookings by project, please.')).toBeInTheDocument()
    expect(screen.queryByText('Status (admins)')).not.toBeInTheDocument()
  })
})
