import { addDivision, businessUnitOf, cleanUnits, describeAudit, divisionForProject, listDivisions, moveDivision, removeDivision, signInAs, updateDivision, updateSchedulePerson } from '@/data/api'
import { read, resetDemo } from '@/data/store'
import { filterPeople, NO_DIVISION } from '@/features/admin/beta/peopleAndTeams'
import { filterByDivision } from '@/features/projects/ProjectListPage'
import type { ProjectSummary } from '@/data/api'

beforeEach(async () => {
  resetDemo()
  await signInAs('u-andy-egan')
})

describe('divisions', () => {
  it('adds, edits, orders and removes divisions, with their D365 business units', async () => {
    const faith = await addDivision(' Faith and  Performance ', 'HOW')
    const sports = await addDivision('Sports', ['SLE'])
    expect(faith.name).toBe('Faith and Performance')
    expect(faith.units).toEqual(['HOW'])
    await expect(addDivision('sports')).rejects.toThrow(/already a division/)
    await expect(addDivision('Media', 'how')).rejects.toThrow(/HOW already belongs to Faith and Performance/)
    await moveDivision(sports.id, 'up')
    expect((await listDivisions()).map((d) => d.name)).toEqual(['Sports', 'Faith and Performance'])

    await updateDivision(sports.id, { name: 'Sports and Live', units: 'SLE, ESS' })
    expect((await listDivisions())[0]).toMatchObject({ name: 'Sports and Live', units: ['SLE', 'ESS'] })

    await updateSchedulePerson('u-jordan-pike', { divisionId: faith.id })
    expect(read().users.find((u) => u.id === 'u-jordan-pike')!.divisionId).toBe(faith.id)
    expect((await listDivisions()).find((d) => d.id === faith.id)?.people).toBe(1)
    await expect(removeDivision(faith.id)).rejects.toThrow(/Move its people/)
    await updateSchedulePerson('u-jordan-pike', { divisionId: null })
    await removeDivision(faith.id)
    expect((await listDivisions()).map((d) => d.name)).toEqual(['Sports and Live'])
    await expect(updateSchedulePerson('u-jordan-pike', { divisionId: faith.id })).rejects.toThrow(/Division not found/)
    // Adding the name again brings the same division back
    expect((await addDivision('Faith and Performance', 'HOW')).id).toBe(faith.id)
  })

  it('is for admins only', async () => {
    await signInAs('u-marcus-bell')
    await expect(addDivision('Media')).rejects.toThrow(/Only admins/)
  })

  it('checks business unit codes', () => {
    expect(cleanUnits('HOW, MaE  AV1, how')).toEqual(['HOW', 'MaE', 'AV1'])
    expect(() => cleanUnits('HOWATLAN')).toThrow(/not a D365 business unit/)
  })

  it('puts a project in a division by the business unit in its D365 Project ID', () => {
    const divisions = [
      { id: 'faith', units: ['HOW'] },
      { id: 'media', units: ['MaE'] },
    ]
    expect(businessUnitOf('HOWATLAN-0021142')).toBe('HOW')
    expect(businessUnitOf('PRESALES-0000001')).toBe('PRE')
    expect(businessUnitOf('P-1042')).toBeNull()
    expect(divisionForProject(divisions, 'HOWATLAN-0021142')?.id).toBe('faith')
    expect(divisionForProject(divisions, 'MAEKENIL-0020001')?.id).toBe('media')
    expect(divisionForProject(divisions, 'SLECHICA-0020001')).toBeNull()

    const list = [{ number: 'HOWATLAN-0021142' }, { number: 'MaESANCL-0020002' }, { number: 'OTHER-0000001' }] as ProjectSummary[]
    expect(filterByDivision(list, divisions, 'faith').map((p) => p.number)).toEqual(['HOWATLAN-0021142'])
    expect(filterByDivision(list, divisions, '')).toHaveLength(3)
  })

  it('filters people by division', async () => {
    const faith = await addDivision('Faith and Performance', 'HOW')
    await updateSchedulePerson('u-jordan-pike', { divisionId: faith.id })
    const users = read().users
    expect(filterPeople(users, '', 'all', '', faith.id).map((u) => u.id)).toEqual(['u-jordan-pike'])
    expect(filterPeople(users, '', 'all', '', NO_DIVISION).some((u) => u.id === 'u-jordan-pike')).toBe(false)
  })

  it('reads well in the audit log', () => {
    const names = { users: [], teams: [], projects: [], lookups: [{ id: 'lk-division-0', list: 'division' as const, value: 'Sports', sortOrder: 0, projectId: null }] }
    const entry = describeAudit(
      {
        id: 1,
        at: '2026-12-15T12:00:00Z',
        actor_id: null,
        table_name: 'lookups',
        row_id: 'lk-division-0',
        action: 'update',
        old_row: { data: { list: 'division', value: 'Sports', units: [] } },
        new_row: { data: { list: 'division', value: 'Sports', units: ['SLE'] } },
      } as never,
      names as never,
    )
    expect(JSON.stringify(entry)).toContain('Sports division')
  })
})
