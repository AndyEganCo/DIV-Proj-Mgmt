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
