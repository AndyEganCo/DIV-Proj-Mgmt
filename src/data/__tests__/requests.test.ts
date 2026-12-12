import { shiftISO, todayISO } from '@/lib/dates'
import {
  approveAssignmentRequest,
  canApproveRequests,
  createAssignmentRequest,
  declineAssignmentRequest,
  getRequestCandidates,
  listAssignmentRequests,
  signInAs,
  validateRequest,
} from '../api'
import { read, resetDemo } from '../store'

const nextWeek = { start: shiftISO(todayISO(), 7), end: shiftISO(todayISO(), 11) }

describe('booking requests', () => {
  beforeEach(() => resetDemo())

  it('seeds pending requests that wait on Dana Whitfield', async () => {
    await signInAs('u-dana-whitfield')
    const pending = await listAssignmentRequests({ status: 'Pending' })
    expect(pending.length).toBeGreaterThanOrEqual(2)
    expect(pending[0].createdAt <= pending[1].createdAt).toBe(true)
    const dana = read().notifications.filter((n) => n.userId === 'u-dana-whitfield' && n.event === 'request.created')
    expect(dana.length).toBeGreaterThan(0)
    expect(dana.every((n) => n.link === '/schedule/requests')).toBe(true)
    const all = await listAssignmentRequests()
    expect(all.some((r) => r.status === 'Approved' && r.assignedUser)).toBe(true)
    expect(all.some((r) => r.status === 'Declined' && r.decisionNote)).toBe(true)
  })

  it('only directors and admins approve', () => {
    const users = read().users
    const by = (id: string) => users.find((u) => u.id === id)!
    expect(canApproveRequests(by('u-dana-whitfield'))).toBe(true)
    expect(canApproveRequests(by('u-andy-egan'))).toBe(true)
    expect(canApproveRequests(by('u-marcus-bell'))).toBe(false)
    expect(canApproveRequests(null)).toBe(false)
  })

  it('validates the request', () => {
    const ok = { projectId: 'p-p-1042', workType: 'CD DI' as const, ...nextWeek, allocation: 50, notes: '' }
    expect(validateRequest(ok)).toBeNull()
    expect(validateRequest({ ...ok, projectId: '' })).toBe('Pick a project')
    expect(validateRequest({ ...ok, end: shiftISO(ok.start, -1) })).toBe('End date is before the start date')
    expect(validateRequest({ ...ok, start: '2020-01-01', end: '2020-01-02' })).toBe('These dates are in the past')
    expect(validateRequest({ ...ok, allocation: 0 })).toMatch(/Allocation/)
  })

  it('a PM request notifies the director, not the PM', async () => {
    await signInAs('u-marcus-bell')
    const before = read().notifications.length
    const r = await createAssignmentRequest({ projectId: 'p-p-1042', workType: 'CD IFC', ...nextWeek, allocation: 50, notes: ' Rack elevations ' })
    expect(r).toMatchObject({ status: 'Pending', requestedById: 'u-marcus-bell', notes: 'Rack elevations' })
    const added = read().notifications.slice(0, read().notifications.length - before)
    expect(added.map((n) => n.userId)).toEqual(['u-dana-whitfield'])
    expect(added[0]).toMatchObject({ event: 'request.created', title: 'Marcus Bell requested CD IFC for HOWATLAN-0021142' })
    expect(read().outbox.slice(0, 2).flatMap((m) => m.to)).toContain('Dana Whitfield')
  })

  it('approving books the assignment and notifies the engineer and the PM', async () => {
    await signInAs('u-dana-whitfield')
    const req = read().assignmentRequests.find((r) => r.id === 'ar-1')!
    const candidates = await getRequestCandidates('ar-1')
    const pick = candidates.find((c) => c.skillMatch && c.fits) ?? candidates[0]
    const before = read().assignments.length
    const since = new Date().toISOString()
    const { request, assignment } = await approveAssignmentRequest('ar-1', pick.user.id, 'Kickoff Monday')
    expect(read().assignments).toHaveLength(before + 1)
    expect(assignment).toMatchObject({
      userId: pick.user.id,
      projectId: req.projectId,
      workType: 'CD DI',
      start: req.start,
      end: req.end,
      allocation: req.allocation,
      approvedById: 'u-dana-whitfield',
      requestedById: req.requestedById,
    })
    expect(request).toMatchObject({ status: 'Approved', assignedUserId: pick.user.id, assignmentId: assignment.id, decidedById: 'u-dana-whitfield' })
    // Each notify() call stamps its own time, so match everything from this approval rather than one exact millisecond
    const notes = read().notifications.filter((n) => n.createdAt >= since)
    const engineer = notes.find((n) => n.userId === pick.user.id)
    expect(engineer).toMatchObject({ event: 'assignment.booked', title: `You are booked on ${assignment.title}` })
    expect(notes.find((n) => n.userId === req.requestedById)?.event).toBe('request.approved')
    expect(notes.some((n) => n.userId === 'u-dana-whitfield')).toBe(false)
    expect(read().activity.some((a) => a.entity === 'assignment' && a.entityId === assignment.id && a.action === 'created')).toBe(true)
    // The new booking shows in the candidate load for the same dates
    const after = (await getRequestCandidates('ar-1')).find((c) => c.user.id === pick.user.id)!
    expect(after.load.loadPct).toBeGreaterThan(pick.load.loadPct)
    await expect(approveAssignmentRequest('ar-1', pick.user.id)).rejects.toThrow('already approved')
  })

  it('takes a request with no dates, and needs both dates or neither', async () => {
    expect(validateRequest({ projectId: 'p-p-1042', workType: 'CD DI', start: null, end: null, allocation: 50, notes: '' })).toBeNull()
    expect(validateRequest({ projectId: 'p-p-1042', workType: 'CD DI', start: nextWeek.start, end: null, allocation: 50, notes: '' })).toMatch(/both dates/)
    await signInAs('u-marcus-bell')
    const r = await createAssignmentRequest({ projectId: 'p-p-1042', workType: 'Change Order', start: null, end: null, allocation: 50, notes: 'Scope letter pending' })
    expect(r).toMatchObject({ start: null, end: null, status: 'Pending' })
    const dana = read().notifications.find((n) => n.userId === 'u-dana-whitfield' && n.event === 'request.created' && n.body.includes('Scope letter pending'))!
    expect(dana.body).toMatch(/no dates yet/)
  })

  it('the approver can change any detail, puts dates on an unscheduled request, and the PM hears what changed', async () => {
    await signInAs('u-dana-whitfield')
    const undated = read().assignmentRequests.find((r) => r.id === 'ar-6')!
    expect(undated.start).toBeNull()
    // Ranking works with no dates (next two weeks)
    expect((await getRequestCandidates('ar-6')).length).toBeGreaterThan(0)
    await expect(approveAssignmentRequest('ar-6', 'u-sam-rivera')).rejects.toThrow(/Put dates/)

    const since = new Date().toISOString()
    const { request, assignment } = await approveAssignmentRequest('ar-6', 'u-sam-rivera', '', {
      start: nextWeek.start,
      end: nextWeek.end,
      allocation: 100,
      workType: 'BOM Review',
    })
    expect(assignment).toMatchObject({ start: nextWeek.start, end: nextWeek.end, allocation: 100, workType: 'BOM Review', userId: 'u-sam-rivera' })
    expect(request).toMatchObject({ start: nextWeek.start, end: nextWeek.end, workType: 'BOM Review', allocation: 100, status: 'Approved' })
    expect(request.changes).toEqual(['Work type Change Order to BOM Review', expect.stringMatching(/^Dates set to /), 'Allocation 50% to 100%'])
    const pm = read().notifications.find((n) => n.createdAt >= since && n.userId === 'u-marcus-bell')!
    expect(pm.title).toMatch(/with changes/)
    expect(pm.body).toMatch(/Allocation 50% to 100%/)
    expect(read().activity.filter((a) => a.entityId === assignment.id && a.field === 'request change')).toHaveLength(3)
  })

  it('approving can move the dates of a dated request', async () => {
    await signInAs('u-dana-whitfield')
    const req = read().assignmentRequests.find((r) => r.id === 'ar-1')!
    const moved = { start: shiftISO(req.start!, 14), end: shiftISO(req.end!, 14) }
    const { assignment, request } = await approveAssignmentRequest('ar-1', 'u-sam-rivera', '', moved)
    expect(assignment).toMatchObject(moved)
    expect(request.changes).toEqual([expect.stringMatching(/^Dates .+ moved to /)])
  })

  it('declining needs a reason and tells the PM', async () => {
    await signInAs('u-dana-whitfield')
    await expect(declineAssignmentRequest('ar-2', ' ')).rejects.toThrow(/reason/)
    const r = await declineAssignmentRequest('ar-2', 'No one has room. Can it slip a week?')
    expect(r).toMatchObject({ status: 'Declined', decisionNote: 'No one has room. Can it slip a week?' })
    expect(read().notifications[0]).toMatchObject({ userId: 'u-priya-raman', event: 'request.declined' })
  })

  it('a PM cannot approve or decline', async () => {
    await signInAs('u-marcus-bell')
    await expect(approveAssignmentRequest('ar-1', 'u-sam-rivera')).rejects.toThrow(/director/)
    await expect(declineAssignmentRequest('ar-1', 'no')).rejects.toThrow(/director/)
  })

  it('ranks candidates with the skill first', async () => {
    const list = await getRequestCandidates('ar-2')
    const firstMiss = list.findIndex((c) => !c.skillMatch)
    const lastMatch = list.findLastIndex((c) => c.skillMatch)
    expect(lastMatch).toBeLessThan(firstMiss === -1 ? Infinity : firstMiss)
    expect(list[0].user.skills).toContain('BOM Review')
  })
})
