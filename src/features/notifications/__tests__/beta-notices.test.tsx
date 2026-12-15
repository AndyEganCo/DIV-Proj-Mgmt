import { screen, waitFor } from '@testing-library/react'
import { listMyNotifications } from '@/data/api'
import { KIND_EVENT, rowToNotification } from '@/data/cloud/notifications'
import { write } from '@/data/store'
import { renderApp } from '@/test/render'

describe('notices from the server', () => {
  it('maps every server kind to an event with an icon and label', () => {
    for (const kind of ['created', 'assigned', 'mentioned', 'replied', 'commented', 'status', 'closed', 'booked', 'booking_changed', 'booking_removed', 'request_approved', 'request_declined', 'move_approved', 'move_declined'])
      expect(KIND_EVENT[kind]).toBeTruthy()
    const n = rowToNotification(
      {
        id: 12,
        kind: 'replied',
        title: 'Pat PM replied to your update',
        body: '#7 FOH rack power',
        detail: 'On it',
        context: 'HOWATLAN-0020999 Notice test',
        link: '/projects/p-n/tasks/i-n1',
        project_id: 'p-n',
        read_at: null,
        created_at: '2026-12-15T12:00:00Z',
      },
      'u-1',
    )
    expect(n).toMatchObject({ id: '12', userId: 'u-1', event: 'issue.replied', read: false, detail: 'On it', context: 'HOWATLAN-0020999 Notice test' })
  })

  it('shows what someone wrote and the project', async () => {
    await renderApp('/notifications', 'u-marcus-bell')
    expect((await screen.findAllByRole('region')).length).toBeGreaterThan(0)
    write((db) => {
      db.notifications.unshift({
        id: 'n-test-reply',
        userId: 'u-marcus-bell',
        event: 'issue.replied',
        title: 'Jordan Pike replied to your update',
        body: 'Rack power',
        detail: 'EC confirmed circuit 14',
        context: 'HOWATLAN-0020951 Test project',
        link: '/home',
        projectId: null,
        read: false,
        createdAt: new Date().toISOString(),
      })
    })
    expect(await screen.findByText('Jordan Pike replied to your update', {}, { timeout: 3000 })).toBeInTheDocument()
    expect(screen.getByText('EC confirmed circuit 14')).toBeInTheDocument()
    expect(screen.getByText('HOWATLAN-0020951 Test project')).toBeInTheDocument()
  })

  it('opening a task marks its notices read', async () => {
    await renderApp('/home', 'u-marcus-bell')
    const target = (await listMyNotifications()).find((n) => !n.read && /^\/projects\/[^/]+\/(tasks|issues)\/[^/?]+$/.test(n.link))
    expect(target).toBeTruthy()
    await renderApp(target!.link, 'u-marcus-bell')
    await waitFor(async () => {
      const mine = await listMyNotifications()
      expect(mine.filter((n) => n.link === target!.link && !n.read)).toHaveLength(0)
    })
  })
})
