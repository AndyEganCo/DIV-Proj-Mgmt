import { shiftISO, todayISO } from '@/lib/dates'
import {
  approveAssignmentRequest,
  canApproveRequests,
  createAssignmentRequest,
  declineAssignmentRequest,
  getRequestCandidates,
  listAssignmentRequests,
  listProjects,
  requestAsk,
  suggestRequestDates,
  signInAs,
  validateRequest,
} from '../api'
import { read, resetDemo } from '../store'

const nextWeek = { start: shiftISO(todayISO(), 7), end: shiftISO(todayISO(), 11) }
const ask = { dueBy: shiftISO(todayISO(), 21), daysNeeded: 5 }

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
    const ok = { projectId: 'p-p-1042', workType: 'CD DI' as const, ...ask, allocation: 50, notes: '' }
    expect(validateRequest(ok)).toBeNull()
    expect(validateRequest({ ...ok, dueBy: null })).toBeNull()
    expect(validateRequest({ ...ok, projectId: '' })).toBe('Pick a project')
    expect(validateRequest({ ...ok, daysNeeded: 0 })).toMatch(/Days needed/)
    expect(validateRequest({ ...ok, daysNeeded: 2.5 })).toMatch(/Days needed/)
    expect(validateRequest({ ...ok, daysNeeded: Number('') })).toMatch(/Days needed/)
    expect(validateRequest({ ...ok, dueBy: '2020-01-02' })).toBe('The due date is in the past')
    expect(validateRequest({ ...ok, allocation: 0 })).toMatch(/Allocation/)
  })

  it('a PM request notifies the director, not the PM', async () => {
    await signInAs('u-marcus-bell')
    const before = read().notifications.length
    const r = await createAssignmentRequest({ projectId: 'p-p-1042', workType: 'CD IFC', ...ask, allocation: 50, notes: ' Rack elevations ' })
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

  it('a request carries a due date and days needed, never dates', async () => {
    await signInAs('u-marcus-bell')
    const r = await createAssignmentRequest({ projectId: 'p-p-1042', workType: 'Change Order', dueBy: null, daysNeeded: 3, allocation: 50, notes: 'Scope letter pending' })
    expect(r).toMatchObject({ start: null, end: null, dueBy: null, daysNeeded: 3, status: 'Pending' })
    const dana = read().notifications.find((n) => n.userId === 'u-dana-whitfield' && n.event === 'request.created' && n.body.includes('Scope letter pending'))!
    expect(dana.body).toMatch(/^3 days, no due date, at 50%/)
    const due = await createAssignmentRequest({ projectId: 'p-p-1042', workType: 'CD DI', ...ask, allocation: 100, notes: '' })
    expect(due).toMatchObject({ start: null, end: null, ...ask })
  })

  it('suggests dates that finish by the due date, using the days needed', () => {
    const today = '2026-12-14' // a Monday
    const none = { start: null, end: null }
    expect(suggestRequestDates({ ...none, dueBy: '2027-01-08', daysNeeded: 5 }, today)).toEqual({ start: '2027-01-04', end: '2027-01-08', late: false })
    // Due on a Sunday: finish the Friday before
    expect(suggestRequestDates({ ...none, dueBy: '2027-01-10', daysNeeded: 2 }, today)).toEqual({ start: '2027-01-07', end: '2027-01-08', late: false })
    // Too little time: start tomorrow and run past the due date
    expect(suggestRequestDates({ ...none, dueBy: '2026-12-16', daysNeeded: 5 }, today)).toEqual({ start: '2026-12-15', end: '2026-12-21', late: true })
    // No due date: next Monday
    expect(suggestRequestDates({ ...none, dueBy: null, daysNeeded: 3 }, today)).toEqual({ start: '2026-12-21', end: '2026-12-23', late: false })
    // Dates already on the request win
    expect(suggestRequestDates({ start: '2026-12-21', end: '2026-12-22', dueBy: null, daysNeeded: 9 }, today)).toMatchObject({ start: '2026-12-21', end: '2026-12-22' })
  })

  it('reads older requests that carried start and end as a due date and days', () => {
    expect(requestAsk({ start: '2026-12-21', end: '2027-01-01' })).toEqual({ dueBy: '2027-01-01', daysNeeded: 10 })
    expect(requestAsk({ start: null, end: null })).toEqual({ dueBy: null, daysNeeded: null })
    expect(requestAsk({ start: null, end: null, dueBy: '2027-01-01', daysNeeded: 4 })).toEqual({ dueBy: '2027-01-01', daysNeeded: 4 })
  })

  it('offers Presales, Internal, Training and Other as projects to request on', async () => {
    const all = await listProjects({ internal: true })
    expect(all.slice(0, 4).map((p) => p.name)).toEqual(['Presales', 'Internal', 'Training', 'Other'])
    expect((await listProjects()).some((p) => p.name === 'Presales')).toBe(false)
    await signInAs('u-marcus-bell')
    const r = await createAssignmentRequest({ projectId: 'p-internal-training', workType: 'Training', dueBy: null, daysNeeded: 2, allocation: 50, notes: '' })
    expect(r.project.name).toBe('Training')
  })

  it('the approver can change any detail, puts dates on an unscheduled request, and the PM hears what changed', async () => {
    await signInAs('u-dana-whitfield')
    const undated = read().assignmentRequests.find((r) => r.id === 'ar-6')!
    expect(undated.start).toBeNull()
    // Ranking works with no dates (next two weeks)
    expect((await getRequestCandidates('ar-6')).length).toBeGreaterThan(0)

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
