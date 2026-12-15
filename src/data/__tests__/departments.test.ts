import {
  addDepartment,
  describeAudit,
  listDepartments,
  moveDepartment,
  removeDepartment,
  renameDepartment,
  signInAs,
  updateSchedulePerson,
} from '@/data/api'
import { read, resetDemo } from '@/data/store'
import { filterPeople, NO_DEPARTMENT } from '@/features/admin/beta/peopleAndTeams'

beforeEach(async () => {
  resetDemo()
  await signInAs('u-andy-egan')
})

describe('departments', () => {
  it('adds, renames, orders and removes departments, separate from schedule teams', async () => {
    const eng = await addDepartment('  Engineers ')
    const pms = await addDepartment('Project Managers')
    expect(eng.name).toBe('Engineers')
    await expect(addDepartment('engineers')).rejects.toThrow(/already/)
    await moveDepartment(pms.id, 'up')
    expect((await listDepartments()).map((d) => d.name)).toEqual(['Project Managers', 'Engineers'])

    const before = read().users.find((u) => u.id === 'u-jordan-pike')!.teamId
    await updateSchedulePerson('u-jordan-pike', { departmentId: eng.id })
    const jordan = read().users.find((u) => u.id === 'u-jordan-pike')!
    expect(jordan.departmentId).toBe(eng.id)
    expect(jordan.teamId).toBe(before)
    expect((await listDepartments()).find((d) => d.id === eng.id)?.people).toBe(1)

    await renameDepartment(eng.id, 'Design Engineers')
    expect(read().users.find((u) => u.id === 'u-jordan-pike')!.departmentId).toBe(eng.id)
    await expect(removeDepartment(eng.id)).rejects.toThrow(/Move its people/)
    await updateSchedulePerson('u-jordan-pike', { departmentId: null })
    await removeDepartment(eng.id)
    expect((await listDepartments()).map((d) => d.name)).toEqual(['Project Managers'])
    await expect(updateSchedulePerson('u-jordan-pike', { departmentId: eng.id })).rejects.toThrow(/not found/)
    // Adding the name again brings the same department back
    expect((await addDepartment('Design Engineers')).id).toBe(eng.id)
  })

  it('is for admins only', async () => {
    await signInAs('u-marcus-bell')
    await expect(addDepartment('Installers')).rejects.toThrow(/Only admins/)
  })

  it('filters people by department', async () => {
    const pms = await addDepartment('Project Managers')
    await updateSchedulePerson('u-marcus-bell', { departmentId: pms.id })
    const people = read().users
    expect(filterPeople(people, '', 'all', pms.id).map((u) => u.id)).toEqual(['u-marcus-bell'])
    expect(filterPeople(people, '', 'all', NO_DEPARTMENT).some((u) => u.id === 'u-marcus-bell')).toBe(false)
  })

  it('names the department in the audit log', async () => {
    const pms = await addDepartment('Project Managers')
    const entry = describeAudit(
      {
        id: 1,
        at: '2027-01-01T00:00:00Z',
        actor_id: 'u-andy-egan',
        table_name: 'profiles',
        row_id: 'u-marcus-bell',
        action: 'update',
        old_row: { id: 'u-marcus-bell', data: { name: 'Marcus Bell', departmentId: null } },
        new_row: { id: 'u-marcus-bell', data: { name: 'Marcus Bell', departmentId: pms.id } },
      },
      read(),
    )
    expect(entry.changes).toEqual(['Department: blank to Project Managers'])
  })
})

describe('who shows on the team schedule', () => {
  it('follows the department, and keeps the old rule for people with none', async () => {
    const { getScheduleBoard, setDepartmentSchedule } = await import('@/data/api')
    const board = async () => (await getScheduleBoard()).people.map((p) => p.id)
    const engineer = read().users.find((u) => u.teamId && !u.deactivated)!
    expect(await board()).toContain(engineer.id)

    const eng = await addDepartment('Engineers')
    await setDepartmentSchedule(eng.id, 'always')
    const pms = await addDepartment('Project Managers')
    await updateSchedulePerson(engineer.id, { departmentId: eng.id })
    await updateSchedulePerson('u-marcus-bell', { departmentId: pms.id })
    expect(await board()).toContain(engineer.id)
    expect(await board()).not.toContain('u-marcus-bell')
    expect((await getScheduleBoard()).bookable.map((p) => p.id)).not.toContain('u-marcus-bell')

    // A department off the schedule takes its people off, even with a team and bookings
    await setDepartmentSchedule(eng.id, 'off')
    expect(await board()).not.toContain(engineer.id)
    expect((await listDepartments()).find((d) => d.id === eng.id)?.scheduleMode).toBe('off')
  })

  it('shows "when booked" people only with a booking in view, but always offers them', async () => {
    const { getScheduleBoard, setDepartmentSchedule } = await import('@/data/api')
    const outside = await addDepartment('Outside Support Engineering')
    await setDepartmentSchedule(outside.id, 'booked')
    const booked = read().assignments[0].userId
    const idle = read().users.find((u) => !u.deactivated && !read().assignments.some((a) => a.userId === u.id))!
    await updateSchedulePerson(booked, { departmentId: outside.id })
    await updateSchedulePerson(idle.id, { departmentId: outside.id })
    const b = await getScheduleBoard()
    expect(b.people.map((p) => p.id)).toContain(booked)
    expect(b.people.map((p) => p.id)).not.toContain(idle.id)
    expect(b.bookable.map((p) => p.id)).toContain(idle.id)
    expect(b.loads[idle.id]).toBeDefined()
  })
})

describe('project teams tab', () => {
  it('shows only picked departments, grouped by department, with project dates', async () => {
    const { getRoleTimeline, setDepartmentProjectTeams } = await import('@/data/api')
    // No department picked: the old view by role
    expect((await getRoleTimeline()).roles.some((r) => r.key === 'de')).toBe(true)

    const pms = await addDepartment('Project Managers')
    await setDepartmentProjectTeams(pms.id, true)
    const m = read().projectMembers.find((x) => x.role === 'pm' && !x.start && !x.end)!
    await updateSchedulePerson(m.userId, { departmentId: pms.id })
    const t = await getRoleTimeline()
    // The signed in admin is in no picked department: their own projects ride along for Just me
    expect(t.roles.filter((r) => !r.own).map((r) => r.key)).toEqual([pms.id])
    expect(t.roles[0].people.map((u) => u.id)).toEqual([m.userId])
    expect(t.bookings.filter((b) => b.group !== 'me').every((b) => b.userId === m.userId && b.group === pms.id)).toBe(true)
    const p = read().projects.find((x) => x.id === m.projectId)!
    expect(t.bookings.find((b) => b.projectId === m.projectId)).toMatchObject({ start: p.startDate, end: p.substantialCompletion })
  })

  it('leaves out viewers and the Presales, Internal, Training and Other placeholders', async () => {
    const { getRoleTimeline, setDepartmentProjectTeams } = await import('@/data/api')
    const { write } = await import('@/data/store')
    const pms = await addDepartment('Project Managers')
    await setDepartmentProjectTeams(pms.id, true)
    const m = read().projectMembers.find((x) => x.role === 'pm' && !x.start && !x.end)!
    await updateSchedulePerson(m.userId, { departmentId: pms.id })
    const other = read().projects.find((p) => p.id !== m.projectId)!
    write((db) => {
      db.projects.push({ ...other, id: 'p-internal-training', number: 'TRAINING-0000001', code: 'TRAINING-0000001', name: 'Training' })
      db.projectMembers.push({ projectId: 'p-internal-training', userId: m.userId, role: 'viewer' } as (typeof db.projectMembers)[number])
      db.projectMembers.push({ projectId: other.id, userId: m.userId, role: 'viewer' } as (typeof db.projectMembers)[number])
    })
    const t = await getRoleTimeline()
    expect(t.bookings.some((b) => b.projectId === 'p-internal-training')).toBe(false)
    expect(t.bookings.some((b) => b.role === 'viewer')).toBe(false)
    expect(t.projects.some((p) => p.id === 'p-internal-training')).toBe(false)
  })

  it('gives someone outside the picked departments their own projects for Just me', async () => {
    const { getRoleTimeline, setDepartmentProjectTeams } = await import('@/data/api')
    const pms = await addDepartment('Project Managers')
    await setDepartmentProjectTeams(pms.id, true)
    const pm = read().projectMembers.find((x) => x.role === 'pm')!
    await updateSchedulePerson(pm.userId, { departmentId: pms.id })
    // A DE with bookings, in no picked department
    const de = read().assignments.find((a) => a.projectId && a.userId !== pm.userId)!
    await signInAs(de.userId)
    const t = await getRoleTimeline()
    const own = t.roles.find((r) => r.own)!
    expect(own).toMatchObject({ key: 'me', label: 'My projects' })
    expect(own.people.map((u) => u.id)).toEqual([de.userId])
    const mine = read().assignments.filter((a) => a.userId === de.userId && a.projectId === de.projectId)
    const first = mine.reduce((m, a) => (a.start < m ? a.start : m), mine[0].start)
    const last = mine.reduce((m, a) => (a.end > m ? a.end : m), mine[0].end)
    const hand = read().projectMembers.find((m) => m.userId === de.userId && m.projectId === de.projectId && (m.start || m.end))
    if (!hand) expect(t.bookings.find((b) => b.group === 'me' && b.projectId === de.projectId)).toMatchObject({ start: first, end: last })

    // Someone already in a picked department gets no extra group
    await signInAs(pm.userId)
    expect((await getRoleTimeline()).roles.some((r) => r.own)).toBe(false)
  })
})
