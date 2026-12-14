import {
  addLookupValue,
  addProjectMember,
  createContact,
  getIssue,
  listLookup,
  listLookupValues,
  listProjectMembers,
  moveLookupValue,
  removeProjectMember,
  suggestProjectRole,
  renameLookupValue,
  setLookupHidden,
  setProjectMemberRole,
  signInAs,
  updateContact,
  updateUser,
} from '../api'
import { read, resetDemo } from '../store'

const PROJECT = 'p-p-1042'

describe('admin lists', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs('u-andy-egan')
  })

  it('renaming a value keeps existing issues readable and logs history', async () => {
    const used = { ...read().issues.find((i) => i.system)! }
    const row = read().lookups.find((l) => l.list === 'system' && l.value === used.system)!
    const before = read().issues.filter((i) => i.system === row.value).length
    expect(before).toBeGreaterThan(0)

    const { issuesUpdated } = await renameLookupValue(row.id, 'Audio, main PA')
    expect(issuesUpdated).toBe(before)

    const issue = (await getIssue(used.id))!
    expect(issue.issue.system).toBe('Audio, main PA')
    expect(await listLookup('system')).toContain('Audio, main PA')
    expect(read().issues.some((i) => i.system === used.system)).toBe(false)
    expect(issue.activity.find((a) => a.field === 'system')).toMatchObject({ oldValue: used.system, newValue: 'Audio, main PA', actorId: 'u-andy-egan' })
  })

  it('renaming a project value only touches that project', async () => {
    const v = await addLookupValue({ list: 'reason', value: 'Owner furnished gear', projectId: PROJECT })
    const other = read().issues.find((i) => i.projectId !== PROJECT)!
    other.reason = 'Owner furnished gear'
    const mine = read().issues.find((i) => i.projectId === PROJECT)!
    mine.reason = 'Owner furnished gear'
    await renameLookupValue(v.id, 'OFE')
    expect(read().issues.find((i) => i.id === mine.id)!.reason).toBe('OFE')
    expect(read().issues.find((i) => i.id === other.id)!.reason).toBe('Owner furnished gear')
  })

  it('rejects blank and duplicate values', async () => {
    const [first, second] = await listLookupValues('activityArea')
    await expect(renameLookupValue(first.id, '  ')).rejects.toThrow('Enter a value')
    await expect(renameLookupValue(first.id, second.value.toUpperCase())).rejects.toThrow('already on this list')
    await expect(addLookupValue({ list: 'activityArea', value: first.value, projectId: PROJECT })).rejects.toThrow('already on this list')
  })

  it('adds project values that show only on that project', async () => {
    await addLookupValue({ list: 'system', value: 'Broadcast truck dock', projectId: PROJECT })
    expect(await listLookup('system', PROJECT)).toContain('Broadcast truck dock')
    expect(await listLookup('system', 'p-other')).not.toContain('Broadcast truck dock')
    expect((await listLookupValues('system', PROJECT)).map((v) => v.value)).toEqual(['Broadcast truck dock'])
  })

  it('reorders within a list', async () => {
    const [a, b] = await listLookupValues('reason')
    await moveLookupValue(b.id, 'up')
    const after = await listLookupValues('reason')
    expect(after[0].id).toBe(b.id)
    expect(after[1].id).toBe(a.id)
    await moveLookupValue(b.id, 'up')
    expect((await listLookupValues('reason'))[0].id).toBe(b.id)
  })

  it('hides a value from pickers but keeps it on issues', async () => {
    const used = read().issues.find((i) => i.reason)!
    const row = read().lookups.find((l) => l.list === 'reason' && l.value === used.reason)!
    await setLookupHidden(row.id, true)
    expect(await listLookup('reason')).not.toContain(row.value)
    expect((await getIssue(used.id))!.issue.reason).toBe(row.value)
    expect((await listLookupValues('reason')).find((v) => v.id === row.id)?.hidden).toBe(true)
  })

  it('blocks non admins', async () => {
    await signInAs('u-marcus-bell')
    const [first] = await listLookupValues('reason')
    await expect(renameLookupValue(first.id, 'Nope')).rejects.toThrow('Only admins')
    await expect(addProjectMember(PROJECT, 'u-sam-rivera', 'de')).rejects.toThrow('Only admins')
  })
})

describe('admin people and teams', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs('u-andy-egan')
  })

  it('updates title, region and role but keeps one admin', async () => {
    const u = await updateUser('u-marcus-bell', { title: 'Project Director', region: 'Corporate', appRole: 'admin' })
    expect(u).toMatchObject({ title: 'Project Director', region: 'Corporate', appRole: 'admin' })
    await updateUser('u-marcus-bell', { appRole: 'member' })
    await expect(updateUser('u-andy-egan', { appRole: 'member' })).rejects.toThrow('at least one admin')
  })

  it('adds and edits outside contacts', async () => {
    const c = await createContact({ name: ' Nina Ortiz ', email: 'NOrtiz@acme.example', company: 'Acme GC', role: 'Superintendent' })
    expect(c).toMatchObject({ name: 'Nina Ortiz', email: 'nortiz@acme.example' })
    await expect(createContact({ name: 'Dup', email: 'nortiz@acme.example', company: '', role: '' })).rejects.toThrow('already a contact')
    await expect(createContact({ name: 'Bad', email: 'not an email', company: '', role: '' })).rejects.toThrow('valid email')
    const edited = await updateContact(c.id, { ...c, role: 'GC project manager' })
    expect(edited.role).toBe('GC project manager')
  })

  it('manages project team membership', async () => {
    const before = await listProjectMembers(PROJECT)
    const outsider = read().users.find((u) => !before.some((m) => m.userId === u.id))!
    await addProjectMember(PROJECT, outsider.id, 'installer')
    await expect(addProjectMember(PROJECT, outsider.id, 'de')).rejects.toThrow('Already on this team')
    await setProjectMemberRole(PROJECT, outsider.id, 'programmer')
    expect((await listProjectMembers(PROJECT)).find((m) => m.userId === outsider.id)?.role).toBe('programmer')
    await removeProjectMember(PROJECT, outsider.id)
    expect(await listProjectMembers(PROJECT)).toHaveLength(before.length)
  })

  it('keeps the project PM on a team member with the PM role', async () => {
    const outsider = read().users.find((u) => !read().projectMembers.some((m) => m.projectId === PROJECT && m.userId === u.id))!
    await addProjectMember(PROJECT, outsider.id, 'de')
    await setProjectMemberRole(PROJECT, outsider.id, 'pm')
    expect(read().projects.find((p) => p.id === PROJECT)!.pmId).toBe(outsider.id)
    await setProjectMemberRole(PROJECT, outsider.id, 'viewer')
    expect(read().projects.find((p) => p.id === PROJECT)!.pmId).not.toBe(outsider.id)
    await setProjectMemberRole(PROJECT, outsider.id, 'pm')
    await removeProjectMember(PROJECT, outsider.id)
    expect(read().projects.find((p) => p.id === PROJECT)!.pmId).not.toBe(outsider.id)
  })

  it('suggests a role from D365 and the title', () => {
    expect(suggestProjectRole({ name: 'Riley Sutter', title: '' }, { d365: { programManager: 'riley  sutter' } as never })).toBe('pm')
    expect(suggestProjectRole({ name: 'A', title: 'Senior Project Manager' })).toBe('pm')
    expect(suggestProjectRole({ name: 'A', title: 'Design Engineer' })).toBe('de')
    expect(suggestProjectRole({ name: 'A', title: 'Install Lead' })).toBe('lead')
    expect(suggestProjectRole({ name: 'A', title: 'Field Technician' })).toBe('installer')
    expect(suggestProjectRole({ name: 'A', title: 'Control Systems Programmer' })).toBe('programmer')
    expect(suggestProjectRole({ name: 'A', title: '' })).toBe('viewer')
  })
})
