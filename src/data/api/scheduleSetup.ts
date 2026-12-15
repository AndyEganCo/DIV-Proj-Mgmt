import { latency, newId, read, write } from '../store'
import { callCloudFunction, cloudConfigured } from '../cloud/sync'
import type { Id, Region, Team, User } from '../types'
import { requireAdmin } from './session'

/**
 * Setting up the team schedule (admins): engineering teams and their leads, and the people on
 * the schedule with their title, team and holiday calendar. On the beta a new person gets an
 * account that cannot sign in until an admin turns sign in on (Edge Function schedule-people),
 * so putting someone on the schedule never emails them or gives them access.
 */

export const STAFF_DOMAIN = '@onediversified.com'

export interface ScheduleSetup {
  teams: (Team & { members: number })[]
  people: User[]
}

export async function getScheduleSetup(): Promise<ScheduleSetup> {
  await latency()
  const db = read()
  const teams = [...db.teams]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((t) => ({ ...t, members: db.users.filter((u) => u.teamId === t.id && !u.deactivated).length }))
  const people = db.users.filter((u) => !u.deactivated && (u.orgId === 'org-div' || u.email.endsWith(STAFF_DOMAIN))).sort((a, b) => a.name.localeCompare(b.name))
  return { teams, people }
}

export interface TeamInput {
  name: string
  focus: string
  leadId: Id | null
}

function cleanTeam(input: TeamInput): TeamInput {
  const name = input.name.trim()
  if (!name) throw new Error('Enter a team name')
  if (name.length > 80) throw new Error('Keep the team name under 80 characters')
  return { name, focus: input.focus.trim().slice(0, 200), leadId: input.leadId || null }
}

export async function createTeam(input: TeamInput): Promise<Team> {
  await latency()
  requireAdmin()
  const t = cleanTeam(input)
  return write((db) => {
    if (db.teams.some((x) => x.name.toLowerCase() === t.name.toLowerCase())) throw new Error('A team with that name exists')
    if (t.leadId && !db.users.some((u) => u.id === t.leadId)) throw new Error('Pick a lead from the list')
    const team: Team = { id: newId('team'), ...t, sortOrder: Math.max(-1, ...db.teams.map((x) => x.sortOrder)) + 1 }
    db.teams.push(team)
    // The lead is on the team they lead
    const lead = t.leadId ? db.users.find((u) => u.id === t.leadId) : undefined
    if (lead && !lead.teamId) lead.teamId = team.id
    return { ...team }
  })
}

export async function updateTeam(id: Id, input: TeamInput): Promise<Team> {
  await latency()
  requireAdmin()
  const t = cleanTeam(input)
  return write((db) => {
    const team = db.teams.find((x) => x.id === id)
    if (!team) throw new Error('Team not found')
    if (db.teams.some((x) => x.id !== id && x.name.toLowerCase() === t.name.toLowerCase())) throw new Error('A team with that name exists')
    if (t.leadId && !db.users.some((u) => u.id === t.leadId)) throw new Error('Pick a lead from the list')
    Object.assign(team, t)
    const lead = t.leadId ? db.users.find((u) => u.id === t.leadId) : undefined
    if (lead && !lead.teamId) lead.teamId = team.id
    return { ...team }
  })
}

/** Moves a team up or down the schedule */
export async function moveTeam(id: Id, direction: -1 | 1): Promise<void> {
  await latency()
  requireAdmin()
  write((db) => {
    const sorted = [...db.teams].sort((a, b) => a.sortOrder - b.sortOrder)
    const i = sorted.findIndex((t) => t.id === id)
    const j = i + direction
    if (i < 0 || j < 0 || j >= sorted.length) return
    ;[sorted[i], sorted[j]] = [sorted[j], sorted[i]]
    sorted.forEach((t, n) => {
      if (t.sortOrder !== n) t.sortOrder = n
    })
  })
}

/** Puts the teams in this order on the schedule. Teams left out keep their place after the listed ones. */
export async function reorderTeams(ids: Id[]): Promise<void> {
  await latency()
  requireAdmin()
  write((db) => {
    const sorted = [...db.teams].sort((a, b) => a.sortOrder - b.sortOrder)
    const listed = ids.map((id) => sorted.find((t) => t.id === id)).filter((t): t is Team => !!t)
    const order = [...new Set([...listed, ...sorted])].map((t) => t.id)
    // New objects, so the screens see the change
    db.teams = db.teams.map((t) => (t.sortOrder === order.indexOf(t.id) ? t : { ...t, sortOrder: order.indexOf(t.id) }))
  })
}

/** Sets the order of the people on a team, for everyone who sees the schedule */
export async function setTeamMemberOrder(teamId: Id, ids: Id[]): Promise<void> {
  await latency()
  requireAdmin()
  write((db) => {
    const i = db.teams.findIndex((t) => t.id === teamId)
    if (i === -1) throw new Error('Team not found')
    const members = new Set(db.users.filter((u) => u.teamId === teamId).map((u) => u.id))
    db.teams[i] = { ...db.teams[i], memberOrder: [...new Set(ids)].filter((id) => members.has(id)) }
  })
}

/** Removes an empty team. Move its people first, so nobody drops off the schedule by accident. */
export async function deleteTeam(id: Id): Promise<void> {
  await latency()
  requireAdmin()
  write((db) => {
    const members = db.users.filter((u) => u.teamId === id && !u.deactivated).length
    if (members) throw new Error(`Move the ${members === 1 ? 'person' : `${members} people`} on this team first`)
    const i = db.teams.findIndex((t) => t.id === id)
    if (i === -1) throw new Error('Team not found')
    db.teams.splice(i, 1)
  })
}

export interface SchedulePersonPatch {
  name?: string
  title?: string
  teamId?: Id | null
  departmentId?: Id | null
  divisionId?: Id | null
  holidaySet?: User['holidaySet']
  region?: Region
  location?: string
}

export async function updateSchedulePerson(id: Id, patch: SchedulePersonPatch): Promise<User> {
  await latency()
  requireAdmin()
  return write((db) => {
    const u = db.users.find((x) => x.id === id)
    if (!u) throw new Error('Person not found')
    if (patch.name !== undefined) {
      const name = patch.name.trim()
      if (!name) throw new Error('Enter a name')
      u.name = name.slice(0, 120)
    }
    if (patch.title !== undefined) u.title = patch.title.trim().slice(0, 120)
    if (patch.teamId !== undefined) {
      if (patch.teamId && !db.teams.some((t) => t.id === patch.teamId)) throw new Error('Team not found')
      u.teamId = patch.teamId || null
    }
    if (patch.departmentId !== undefined) {
      if (patch.departmentId && !db.lookups.some((l) => l.id === patch.departmentId && l.list === 'department' && !l.hidden)) throw new Error('Department not found')
      u.departmentId = patch.departmentId || null
    }
    if (patch.divisionId !== undefined) {
      if (patch.divisionId && !db.lookups.some((l) => l.id === patch.divisionId && l.list === 'division' && !l.hidden)) throw new Error('Division not found')
      u.divisionId = patch.divisionId || null
    }
    if (patch.holidaySet) u.holidaySet = patch.holidaySet
    if (patch.region) u.region = patch.region
    if (patch.location !== undefined) {
      const location = patch.location.trim().slice(0, 80)
      if (location) u.location = location
      else delete u.location
    }
    return { ...u }
  })
}

export interface NewPersonInput {
  name: string
  email: string
  title: string
  teamId: Id | null
  /** Saved right after the account is made */
  departmentId?: Id | null
  divisionId?: Id | null
  holidaySet: User['holidaySet']
  region: Region
}

export function validateNewPerson(input: NewPersonInput, users: Pick<User, 'email'>[]): string | null {
  const email = input.email.trim().toLowerCase()
  if (!input.name.trim()) return 'Enter a name'
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'Enter a full email address'
  if (!email.endsWith(STAFF_DOMAIN)) return `Use a ${STAFF_DOMAIN} email`
  if (users.some((u) => u.email.toLowerCase() === email)) return 'That person is already on the schedule'
  return null
}

/** Adds a Diversified person to the schedule, with sign in off. */
export async function addSchedulePerson(input: NewPersonInput): Promise<User> {
  await latency()
  requireAdmin()
  const problem = validateNewPerson(input, read().users)
  if (problem) throw new Error(problem)
  const { departmentId, divisionId, ...rest } = input
  const clean = { ...rest, name: input.name.trim(), email: input.email.trim().toLowerCase(), title: input.title.trim() }
  let id: Id = newId('u')
  if (cloudConfigured()) {
    const made = await callCloudFunction<{ id: Id }>('schedule-people', { action: 'add', ...clean })
    id = made.id
  }
  const made = write((db) => {
    const user: User = {
      id,
      name: clean.name,
      email: clean.email,
      title: clean.title,
      region: clean.region,
      orgId: 'org-div',
      appRole: 'member',
      holidaySet: clean.holidaySet,
      skills: [],
      avatarColor: '#141A55',
      teamId: clean.teamId,
      signInOff: true,
    }
    db.users.push(user)
    return { ...user }
  })
  return departmentId || divisionId ? updateSchedulePerson(made.id, { departmentId, divisionId }) : made
}

/** Lets a person sign in (they ask for a link on the sign in page), or stops them signing in. */
export async function setScheduleSignIn(userId: Id, on: boolean): Promise<User> {
  await latency()
  const me = requireAdmin()
  if (userId === me.id) throw new Error('You cannot change your own sign in')
  if (on && read().users.find((u) => u.id === userId)?.deactivated) throw new Error('Reactivate them first')
  if (cloudConfigured()) await callCloudFunction('schedule-people', { action: 'signIn', userId, on })
  return write((db) => {
    const u = db.users.find((x) => x.id === userId)
    if (!u) throw new Error('Person not found')
    u.signInOff = !on
    return { ...u }
  })
}

/**
 * Adds the email of someone who came onto the schedule without one (a schedule import). Sign in
 * stays off, and nothing is sent: the email is written straight to their account.
 */
export async function setPersonEmail(userId: Id, email: string): Promise<User> {
  await latency()
  requireAdmin()
  const clean = email.trim().toLowerCase()
  const db0 = read()
  const person = db0.users.find((u) => u.id === userId)
  if (!person) throw new Error('Person not found')
  if (person.email) throw new Error('This person already has an email')
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) throw new Error('Enter a full email address')
  if (!clean.endsWith(STAFF_DOMAIN)) throw new Error(`Use a ${STAFF_DOMAIN} email`)
  if (db0.users.some((u) => u.email.toLowerCase() === clean)) throw new Error('Someone already has that email')
  if (cloudConfigured()) await callCloudFunction('schedule-people', { action: 'setEmail', userId, email: clean })
  return write((db) => {
    const u = db.users.find((x) => x.id === userId)
    if (!u) throw new Error('Person not found')
    u.email = clean
    u.signInOff = true
    return { ...u }
  })
}
