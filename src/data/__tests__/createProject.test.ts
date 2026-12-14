import { createProject, listProjects, signInAs } from '@/data/api'
import { read, resetDemo } from '@/data/store'

describe('createProject', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs('u-andy-egan')
  })

  it('adds a project by D365 Project ID with the admin as PM and member', async () => {
    const p = await createProject({ number: ' howatlan-0020999 ', name: ' Test Hall ', clientName: 'New Client Co' })
    expect(p).toMatchObject({ number: 'HOWATLAN-0020999', code: 'HOWATLAN-0020999', name: 'Test Hall', pmId: 'u-andy-egan' })
    const db = read()
    expect(db.projectMembers).toContainEqual({ projectId: p.id, userId: 'u-andy-egan', role: 'pm' })
    expect(db.organizations.find((o) => o.id === p.clientOrgId)).toMatchObject({ name: 'New Client Co', kind: 'client' })
    expect((await listProjects({ mine: true })).some((x) => x.id === p.id)).toBe(true)
  })

  it('reuses a client with the same name', async () => {
    const before = read().organizations.length
    await createProject({ number: 'HOWATLAN-0020998', name: 'A', clientName: 'Acme' })
    const p = await createProject({ number: 'HOWATLAN-0020997', name: 'B', clientName: 'acme' })
    expect(read().organizations.length).toBe(before + 1)
    expect(read().organizations.find((o) => o.id === p.clientOrgId)?.name).toBe('Acme')
  })

  it.each([
    [{ number: 'HOWATLAN-123', name: 'A', clientName: 'B' }, /D365 Project ID/],
    [{ number: 'HOWATLAN-0021142', name: 'A', clientName: 'B' }, /already in the hub/],
    [{ number: 'HOWATLAN-0020996', name: ' ', clientName: 'B' }, /project name/],
    [{ number: 'HOWATLAN-0020996', name: 'A', clientName: '' }, /client/],
    [{ number: 'HOWATLAN-0020996', name: 'x'.repeat(121), clientName: 'B' }, /120 characters/],
  ])('refuses %o', async (input, message) => {
    const count = read().projects.length
    await expect(createProject(input)).rejects.toThrow(message)
    expect(read().projects.length).toBe(count)
  })

  it('is admins only', async () => {
    await signInAs('u-marcus-bell')
    await expect(createProject({ number: 'HOWATLAN-0020995', name: 'A', clientName: 'B' })).rejects.toThrow(/admins/)
  })
})
