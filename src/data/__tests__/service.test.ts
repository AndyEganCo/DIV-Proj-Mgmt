import { pinToday } from '@/lib/dates'
import {
  acceptServiceHandoff,
  buildServiceView,
  createServiceTicket,
  hypercareState,
  setHandoffItem,
  signInAs,
  syncHypercareFromD365,
  warrantyState,
} from '../api'
import { read, resetDemo } from '../store'

const TODAY = '2026-12-12'

describe('warranty, service and hypercare', () => {
  beforeEach(async () => {
    pinToday(new Date(`${TODAY}T12:00:00`))
    resetDemo()
    await signInAs('u-marcus-bell')
  })
  afterEach(() => pinToday(null))

  it('reads warranty and hypercare states by date', () => {
    expect(warrantyState({ start: '2027-01-01', end: '2028-01-01' }, TODAY)).toBe('Not started')
    expect(warrantyState({ start: '2026-01-01', end: '2027-06-01' }, TODAY)).toBe('Active')
    expect(warrantyState({ start: '2026-01-01', end: '2027-01-15' }, TODAY)).toBe('Expiring')
    expect(warrantyState({ start: '2025-01-01', end: '2026-01-01' }, TODAY)).toBe('Expired')
    expect(hypercareState({ hypercareStart: null, hypercareEnd: null }, TODAY)).toBe('Not set')
    expect(hypercareState({ hypercareStart: '2026-11-01', hypercareEnd: '2027-01-30' }, TODAY)).toBe('Active')
  })

  it('seeds a closed out job in hypercare with tickets and warranties', () => {
    const view = buildServiceView(read(), 'p-p-1019', TODAY, null)
    expect(view.hypercare.state).toBe('Active')
    expect(view.hypercare.daysLeft).toBe(45)
    expect(view.handoff.acceptedAt).not.toBeNull()
    expect(view.warranties.length).toBeGreaterThan(4)
    expect(view.warranties.find((w) => w.id === 'w-p-1019-labor')!.state).toBe('Expiring')
    expect(view.tickets[0].status).not.toBe('Resolved')
  })

  it('syncs hypercare from D365 as 90 days from substantial completion', async () => {
    const h = await syncHypercareFromD365('p-p-1042')
    const p = read().projects.find((x) => x.id === 'p-p-1042')!
    expect(h.hypercareStart).toBe(p.substantialCompletion)
    expect(h.hypercareEnd! > h.hypercareStart!).toBe(true)
  })

  it('only accepts a complete handoff, then tells the PM', async () => {
    await signInAs('u-paul-jensen')
    await expect(acceptServiceHandoff('p-p-1093')).rejects.toThrow('Finish the handoff checklist')
    const view = buildServiceView(read(), 'p-p-1093', TODAY, { id: 'u-paul-jensen' })
    for (const i of view.handoff.items.filter((x) => !x.done)) await setHandoffItem('p-p-1093', i.key, true)
    expect(buildServiceView(read(), 'p-p-1093', TODAY, { id: 'u-paul-jensen' }).canAccept).toBe(true)
    await acceptServiceHandoff('p-p-1093')
    const pm = read().projects.find((p) => p.id === 'p-p-1093')!.pmId
    expect(read().notifications.some((n) => n.userId === pm && n.event === 'service.handoff' && n.title.startsWith('Service accepted'))).toBe(true)
    await expect(setHandoffItem('p-p-1093', 'asbuilts', false)).rejects.toThrow('already accepted')
  })

  it('marks a ticket in warranty when its system is covered, and tells the PM during hypercare', async () => {
    await signInAs('u-paul-jensen')
    const covered = await createServiceTicket('p-p-1019', {
      title: 'Sub amp fault light',
      system: 'PA / Loudspeakers',
      priority: 'High',
      reportedBy: 'Gary Whitman',
      assigneeId: 'u-wes-harlan',
      scheduledFor: null,
    })
    expect(covered.inWarranty).toBe(true)
    expect(covered.status).toBe('Open')
    const billable = await createServiceTicket('p-p-1019', {
      title: 'Add a camera',
      system: 'Cameras',
      priority: 'Low',
      reportedBy: '',
      assigneeId: null,
      scheduledFor: '2026-12-20',
    })
    expect(billable).toMatchObject({ inWarranty: false, status: 'Scheduled' })
    expect(read().notifications.some((n) => n.userId === 'u-marcus-bell' && n.event === 'service.ticket')).toBe(true)
  })
})
