import {
  addSchedulePerson,
  bookableProjects,
  createTeam,
  deleteTeam,
  getScheduleBoard,
  getScheduleSetup,
  moveTeam,
  reorderTeams,
  setTeamMemberOrder,
  projectRef,
  setScheduleSignIn,
  signInAs,
  updateSchedulePerson,
  updateTeam,
  validateNewPerson,
} from '../api'
import { sprintNumberFor, sprintsAround } from '../api/scheduleMath'
import { read, resetDemo, write } from '../store'

const ANDY = 'u-andy-egan'
const DANA = 'u-dana-whitfield'

const person = {
  name: 'Ravi Kumar',
  email: 'Ravi.Kumar@onediversified.com',
  title: 'Design Engineer',
  teamId: null,
  holidaySet: 'IN' as const,
  region: 'GCC India' as const,
}

describe('team schedule setup', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs(ANDY)
  })

  it('adds a person with sign in off, and they show on the board once on a team', async () => {
    const before = (await getScheduleBoard()).people.length
    const u = await addSchedulePerson(person)
    expect(u).toMatchObject({ email: 'ravi.kumar@onediversified.com', signInOff: true, appRole: 'member', holidaySet: 'IN' })
    expect((await getScheduleBoard()).people).toHaveLength(before)
    const team = read().teams[0]
    await updateSchedulePerson(u.id, { teamId: team.id })
    expect((await getScheduleBoard()).people.map((p) => p.id)).toContain(u.id)
  })

  it('only takes Diversified emails, once', async () => {
    expect(validateNewPerson({ ...person, email: 'ravi@gmail.com' }, [])).toBe('Use a @onediversified.com email')
    expect(validateNewPerson({ ...person, name: ' ' }, [])).toBe('Enter a name')
    await addSchedulePerson(person)
    await expect(addSchedulePerson(person)).rejects.toThrow('already on the schedule')
  })

  it('turns sign in on and off, but never your own', async () => {
    const u = await addSchedulePerson(person)
    expect((await setScheduleSignIn(u.id, true)).signInOff).toBe(false)
    expect((await setScheduleSignIn(u.id, false)).signInOff).toBe(true)
    await expect(setScheduleSignIn(ANDY, false)).rejects.toThrow('your own sign in')
  })

  it('creates, renames, orders and removes teams; the lead joins their team', async () => {
    const lead = await addSchedulePerson(person)
    const t = await createTeam({ name: 'GCC India DE', focus: 'DI support', leadId: lead.id })
    expect(read().users.find((u) => u.id === lead.id)!.teamId).toBe(t.id)
    await expect(createTeam({ name: 'gcc india de', focus: '', leadId: null })).rejects.toThrow('exists')
    await updateTeam(t.id, { name: 'GCC India', focus: '', leadId: lead.id })
    const setup = await getScheduleSetup()
    const at = setup.teams.findIndex((x) => x.id === t.id)
    expect(setup.teams[at]).toMatchObject({ name: 'GCC India', members: 1 })
    await moveTeam(t.id, -1)
    expect((await getScheduleSetup()).teams.findIndex((x) => x.id === t.id)).toBe(at - 1)
    await expect(deleteTeam(t.id)).rejects.toThrow('Move the person on this team first')
    await updateSchedulePerson(lead.id, { teamId: null })
    await deleteTeam(t.id)
    expect(read().teams.some((x) => x.id === t.id)).toBe(false)
  })

  it('reorders teams and the people on a team for everyone', async () => {
    const teams = (await getScheduleSetup()).teams.map((t) => t.id)
    const last = teams[teams.length - 1]
    await reorderTeams([last, teams[0]])
    const after = (await getScheduleSetup()).teams.map((t) => t.id)
    expect(after.slice(0, 2)).toEqual([last, teams[0]])
    expect(after).toHaveLength(teams.length)

    const team = read().teams[0]
    const members = read().users.filter((u) => u.teamId === team.id).map((u) => u.id)
    const reversed = [...members].reverse()
    await setTeamMemberOrder(team.id, [...reversed, 'u-not-on-team', reversed[0]])
    expect(read().teams.find((t) => t.id === team.id)?.memberOrder).toEqual(reversed)
    expect((await getScheduleBoard()).teams.find((t) => t.id === team.id)?.memberOrder).toEqual(reversed)

    await signInAs(DANA)
    await expect(reorderTeams(teams)).rejects.toThrow('Only admins')
    await expect(setTeamMemberOrder(team.id, members)).rejects.toThrow('Only admins')
  })

  it('is admin only', async () => {
    await signInAs(DANA)
    await expect(addSchedulePerson(person)).rejects.toThrow('Only admins')
    await expect(createTeam({ name: 'X', focus: '', leadId: null })).rejects.toThrow('Only admins')
    await expect(updateSchedulePerson(DANA, { title: 'VP' })).rejects.toThrow('Only admins')
  })
})

describe('project directory on the schedule', () => {
  beforeEach(() => resetDemo())

  it('names projects the person is not on, and offers them for booking', () => {
    write((db) => db.projectDirectory.push({ id: 'p-far', number: 'HOWATLAN-0020999', name: 'Chapel', clientName: 'Grace' }))
    const db = read()
    expect(projectRef(db, 'p-far')).toMatchObject({ code: 'HOWATLAN-0020999', name: 'Chapel', directoryOnly: true })
    expect(projectRef(db, db.projects[0].id)?.directoryOnly).toBeUndefined()
    expect(projectRef(db, null)).toBeNull()
    const ids = bookableProjects(db).map((p) => p.id)
    expect(ids).toContain('p-far')
    expect(new Set(ids).size).toBe(ids.length)
  })
})

describe('sprint calendar', () => {
  it('runs half a year back and a year ahead on the two week cadence', () => {
    const s = sprintsAround('2026-12-14')
    expect(s).toHaveLength(40)
    const now = s.find((x) => x.start <= '2026-12-14' && '2026-12-14' <= x.end)!
    expect(now).toMatchObject({ start: '2026-12-07', end: '2026-12-18', number: 25 })
    expect(s[0].start < '2026-07-01').toBe(true)
    expect(s.at(-1)!.start > '2027-12-01').toBe(true)
    expect(sprintNumberFor(s.find((x) => x.start.startsWith('2027-01'))!.start)).toBe(1)
  })
})
