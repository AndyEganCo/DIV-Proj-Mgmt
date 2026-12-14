import { describeAudit, listAuditLog, listHolidays, removeHoliday, saveHoliday, setUserAdmin, signInAs, validateHoliday, type AuditRow } from '@/data/api'
import { read, resetDemo } from '@/data/store'

beforeEach(async () => {
  resetDemo()
  await signInAs('u-andy-egan')
})

describe('admin roles', () => {
  it('makes someone an admin and takes it away', async () => {
    expect((await setUserAdmin('u-jordan-pike', true)).appRole).toBe('admin')
    expect(read().users.find((u) => u.id === 'u-jordan-pike')?.appRole).toBe('admin')
    expect((await setUserAdmin('u-jordan-pike', false)).appRole).toBe('member')
  })

  it('never changes your own role', async () => {
    await expect(setUserAdmin('u-andy-egan', false)).rejects.toThrow(/own role/)
  })

  it('is for admins only', async () => {
    await signInAs('u-marcus-bell')
    await expect(setUserAdmin('u-jordan-pike', true)).rejects.toThrow(/Only admins/)
  })
})

describe('company holidays', () => {
  it('checks names and dates', () => {
    expect(validateHoliday({ holidaySet: 'US', label: '', start: '2027-01-01', end: '2027-01-01' })).toMatch(/name/)
    expect(validateHoliday({ holidaySet: 'US', label: 'X', start: '2027-01-02', end: '2027-01-01' })).toMatch(/before/)
    expect(validateHoliday({ holidaySet: 'US', label: 'X', start: '2027-01-01', end: '2027-01-01' })).toBeNull()
  })

  it('adds, edits and removes a holiday on one calendar only', async () => {
    const h = await saveHoliday({ holidaySet: 'IN', label: 'Pongal', start: '2027-01-14', end: '2027-01-14' })
    expect(h).toMatchObject({ userId: null, type: 'Holiday', holidaySet: 'IN' })
    expect((await listHolidays('IN')).some((x) => x.id === h.id)).toBe(true)
    expect((await listHolidays('US')).some((x) => x.id === h.id)).toBe(false)
    await saveHoliday({ holidaySet: 'IN', label: 'Pongal', start: '2027-01-14', end: '2027-01-15' }, h.id)
    expect(read().timeOff.find((x) => x.id === h.id)?.end).toBe('2027-01-15')
    await removeHoliday(h.id)
    expect(read().timeOff.some((x) => x.id === h.id)).toBe(false)
  })

  it('cannot touch personal time off', async () => {
    const pto = read().timeOff.find((t) => t.userId !== null)
    if (pto) await expect(removeHoliday(pto.id)).rejects.toThrow(/not found/)
  })
})

describe('audit log', () => {
  const names = () => read()
  const row = (over: Partial<AuditRow>): AuditRow => ({
    id: 1,
    at: '2026-12-14T18:00:00Z',
    actor_id: 'u-andy-egan',
    table_name: 'profiles',
    row_id: 'u-jordan-pike',
    action: 'update',
    old_row: null,
    new_row: null,
    ...over,
  })

  it('describes a role and title change in plain words', () => {
    const e = describeAudit(
      row({
        old_row: { id: 'u-jordan-pike', app_role: 'member', data: { name: 'Jordan Pike', title: 'Design Engineer', signInOff: true, avatarColor: '#000' } },
        new_row: { id: 'u-jordan-pike', app_role: 'admin', data: { name: 'Jordan Pike', title: 'Lead DE', signInOff: false, avatarColor: '#111' } },
      }),
      names(),
    )
    expect(e).toMatchObject({ actorName: 'Andy Egan', action: 'changed', area: 'people', subject: 'Jordan Pike' })
    expect(e.changes).toEqual(['Title: Design Engineer to Lead DE', 'Sign in: off to on', 'Role: member to admin'])
  })

  it('names the person and project for a project team change', () => {
    const p = read().projects[0]
    const e = describeAudit(
      row({ table_name: 'project_members', action: 'insert', new_row: { id: `${p.id}|u-jordan-pike`, data: { projectId: p.id, userId: 'u-jordan-pike', role: 'de' } } }),
      names(),
    )
    expect(e.action).toBe('added')
    expect(e.area).toBe('projectTeams')
    expect(e.subject).toBe(`Jordan Pike on ${p.code} ${p.name}`)
  })

  it('shows the demo history to admins only', async () => {
    expect((await listAuditLog()).length).toBeGreaterThan(0)
    await signInAs('u-marcus-bell')
    await expect(listAuditLog()).rejects.toThrow(/Only admins/)
  })
})
