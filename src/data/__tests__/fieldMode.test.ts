import { dismissDarkModeSuggestion, getDarkModeSuggestion, isFieldUser, signInAs } from '@/data/api'
import { resetDemo } from '@/data/store'

describe('field mode', () => {
  beforeEach(() => resetDemo())

  it('treats install leads and installers on a project as field people', () => {
    const db = { projectMembers: [{ projectId: 'p1', userId: 'u1', role: 'installer' as const }] }
    expect(isFieldUser({ id: 'u1', title: 'Installer' }, db)).toBe(true)
    expect(isFieldUser({ id: 'u2', title: 'Project Manager' }, db)).toBe(false)
  })

  it('falls back to the title for someone not on a project yet', () => {
    expect(isFieldUser({ id: 'nobody', title: 'Install Lead' }, { projectMembers: [] })).toBe(true)
    expect(isFieldUser({ id: 'nobody', title: 'Design Engineer' }, { projectMembers: [] })).toBe(false)
  })

  it('lets the project role win over the title', () => {
    const db = { projectMembers: [{ projectId: 'p1', userId: 'u1', role: 'pm' as const }] }
    expect(isFieldUser({ id: 'u1', title: 'Install Lead' }, db)).toBe(false)
  })

  it('suggests dark mode to Wes Harlan once, and not to Marcus Bell', async () => {
    await signInAs('u-marcus-bell')
    expect(await getDarkModeSuggestion()).toEqual({ show: false })

    await signInAs('u-wes-harlan')
    expect(await getDarkModeSuggestion()).toEqual({ show: true })
    await dismissDarkModeSuggestion('dismissed')
    expect(await getDarkModeSuggestion()).toEqual({ show: false })
  })

  it('remembers the answer per person', async () => {
    await signInAs('u-wes-harlan')
    await dismissDarkModeSuggestion('accepted')
    await signInAs('u-tasha-king')
    expect(await getDarkModeSuggestion()).toEqual({ show: true })
  })

  it('shows nothing when signed out', async () => {
    expect(await getDarkModeSuggestion()).toEqual({ show: false })
  })
})
