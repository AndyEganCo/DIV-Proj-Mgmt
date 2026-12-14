import { shiftISO } from '@/lib/dates'
import { durationDays, SPRINT_DAYS, sprintNumberFor, sprintStartFor, taskTitle, workdaysBetween } from '../api/scheduleMath'
import type { Assignment, DemoDatabase, ISODate, Project, ProjectRole, Team, User, WorkType } from '../types'
import { createRandom } from './random'

/**
 * The team schedule, modeled on the FP Engineering Schedule Smartsheet:
 * two week sprints, people grouped by team, and one row per task named
 * "Project - work type" with a duration, dates, an assignee and percent complete.
 * Everyone here is fictional except Andy Egan.
 */

export const TEAMS: (Omit<Team, 'leadId'> & { lead: string; members: string[] })[] = [
  { id: 't-sa', name: 'Solutions Architects', focus: 'System architecture and pre sales design', sortOrder: 0, lead: 'Olivia Grant', members: ['Olivia Grant', 'Elliot Vance'] },
  { id: 't-green', name: 'Green Team', focus: 'Design engineering and commissioning', sortOrder: 1, lead: 'Jordan Pike', members: ['Jordan Pike', 'Sam Rivera', 'Theo Marsh', 'Ryan Feld'] },
  { id: 't-red', name: 'Red Team', focus: 'Design engineering and commissioning', sortOrder: 2, lead: 'Hannah Cho', members: ['Hannah Cho', 'Ben Archer', 'Caleb Turner', 'Diego Santos'] },
  { id: 't-blue', name: 'Blue Team', focus: 'Design engineering and commissioning', sortOrder: 3, lead: 'Victor Huang', members: ['Victor Huang', 'Maya Brooks', 'Kofi Mensah', 'Aisha Morgan', 'Grace Liu'] },
  { id: 't-infra', name: 'Infrastructure Design Team', focus: 'Floor plans, power, conduit and structural', sortOrder: 4, lead: 'Arjun Mehta', members: ['Arjun Mehta', 'Vikram Rao', 'Laura Kessler'] },
  { id: 't-sales', name: 'Sales Support Team', focus: 'Bid designs and pricing support', sortOrder: 5, lead: 'Simone Adair', members: ['Simone Adair', 'Grant Holloway'] },
  { id: 't-cad', name: 'CAD Support Team', focus: 'Redlines, As Builts and drawing updates', sortOrder: 6, lead: 'Rohan Das', members: ['Rohan Das', 'Andy Egan', 'Sneha Kulkarni', 'Meera Nair', 'Kavya Iyer'] },
  { id: 't-field', name: 'Field Commissioning Team', focus: 'On site commissioning and punch', sortOrder: 7, lead: 'Nina Petrov', members: ['Nina Petrov', 'Owen Pratt'] },
]

/** People who only show up on the schedule and project teams. */
export const SCHEDULE_PEOPLE: Pick<User, 'name' | 'title' | 'region' | 'skills'>[] = [
  { name: 'Elliot Vance', title: 'Solutions Architect', region: 'Faith & Performance', skills: ['CD DI', 'BOM Review', 'Sales Support'] },
  { name: 'Theo Marsh', title: 'Design Engineer', region: 'Faith & Performance', skills: ['CD DI', 'CD IFC', 'Commissioning'] },
  { name: 'Kofi Mensah', title: 'Design Engineer', region: 'Media & Entertainment', skills: ['CD DI', 'CD IFC', 'Site Visit'] },
  { name: 'Laura Kessler', title: 'Infrastructure Designer', region: 'Faith & Performance', skills: ['FP DI', 'FP IFC'] },
  { name: 'Simone Adair', title: 'Sales Engineer', region: 'Media & Entertainment', skills: ['Sales Support', 'CD DI'] },
  { name: 'Grant Holloway', title: 'Sales Engineer', region: 'Faith & Performance', skills: ['Sales Support', 'BOM Review'] },
  { name: 'Owen Pratt', title: 'Field Engineer', region: 'Faith & Performance', skills: ['Commissioning', 'On Site', 'Punch List'] },
  { name: 'Ray Dominguez', title: 'Install Lead', region: 'Faith & Performance', skills: ['On Site'] },
  { name: 'Carla Jennings', title: 'Install Lead', region: 'Media & Entertainment', skills: ['On Site'] },
  { name: 'Matt Kowalski', title: 'Installer', region: 'Faith & Performance', skills: ['On Site'] },
  { name: 'Jesse Tran', title: 'Installer', region: 'Media & Entertainment', skills: ['On Site'] },
  { name: 'Andre Willis', title: 'Installer', region: 'Faith & Performance', skills: ['On Site'] },
  { name: 'Brooke Hale', title: 'Installer', region: 'Media & Entertainment', skills: ['On Site'] },
]

/** Projects that are on the schedule but early, so they have no issues logged yet. Offsets are days from today. */
const SCHEDULE_PROJECTS = [
  { code: 'P-1090', number: 'HOWATLAN-0021190', name: 'Celebration Hill Church Expansion', client: 'Celebration Hill Church', site: '1200 Celebration Ave, Orlando, FL', region: 'Faith & Performance', stage: 'engineering', start: -75, install: 60, done: 130, pm: 'Marcus Bell', color: '#3451B2', lead: 'Ray Dominguez', installers: ['Matt Kowalski', 'Andre Willis'] },
  { code: 'P-1093', number: 'HOWATLAN-0021193', name: 'Keystone Community Theater', client: 'Keystone Theater Trust', site: '45 Market St, Lancaster, PA', region: 'Faith & Performance', stage: 'commissioning', start: -200, install: -40, done: 10, pm: 'Erin Castillo', color: '#0E7C86', lead: 'Wes Harlan', installers: ['Luis Ortega', 'Matt Kowalski'] },
  { code: 'P-1096', number: 'HOWATLAN-0021196', name: 'Menlo Ridge Chapel', client: 'Menlo Ridge School', site: '300 Ridge Rd, Menlo Park, CA', region: 'Faith & Performance', stage: 'engineering', start: -50, install: 85, done: 150, pm: 'Erin Castillo', color: '#5B4FC7', lead: 'Carla Jennings', installers: ['Brooke Hale'] },
  { code: 'P-1101', number: 'HOWATLAN-0021201', name: 'Emporium Music Hall', client: 'Emporium Live', site: '2100 Blake St, Denver, CO', region: 'Media & Entertainment', stage: 'install', start: -150, install: -14, done: 40, pm: 'Tom Okafor', color: '#3D8B5A', lead: 'Tasha King', installers: ['Kyle Dempsey', 'Jesse Tran'] },
  { code: 'P-1104', number: 'HOWATLAN-0021204', name: 'Bayfront Convention Center Ballrooms', client: 'Bayfront Convention Authority', site: '900 Bayfront Blvd, Miami, FL', region: 'Media & Entertainment', stage: 'procurement', start: -100, install: 21, done: 90, pm: 'Priya Raman', color: '#8A6D3B', lead: 'Carla Jennings', installers: ['Jesse Tran', 'Brooke Hale'] },
  { code: 'P-1108', number: 'HOWATLAN-0021208', name: 'Cedar Hills Church Broadcast', client: 'Cedar Hills Church', site: '77 Cedar Hills Pkwy, Plano, TX', region: 'Faith & Performance', stage: 'handoff', start: -10, install: 110, done: 180, pm: 'Marcus Bell', color: '#7A4EAB', lead: 'Ray Dominguez', installers: ['Andre Willis'] },
] as const

/** Bids the sales support team works on. No project exists until the job is won. */
const BIDS = [
  'Macon Civic Arena AV bid',
  'Hobby Hall FOH upgrade bid',
  'Westlake Academy chapel bid',
  'Pier 9 studio budget',
  'Summit Ballroom refresh bid',
  'Ridgeview church budgetary',
]

const TRAINING = ['Q-SYS Level 2 training', 'Dante Level 3 training', 'L-Acoustics Soundvision training', 'ETC Eos training', 'Crestron 3 Series training']

const TEAM_WORK: Record<string, WorkType[]> = {
  't-sa': ['CD DI', 'BOM Review', 'Change Order', 'Site Visit'],
  't-green': ['CD DI', 'CD IFC', 'BOM Review', 'Change Order', 'Commissioning', 'Site Visit'],
  't-red': ['CD DI', 'CD IFC', 'BOM Review', 'Change Order', 'Commissioning', 'Punch List'],
  't-blue': ['CD DI', 'CD IFC', 'BOM Review', 'Commissioning', 'Site Visit', 'Change Order'],
  't-infra': ['FP DI', 'FP IFC', 'FP DI', 'Change Order', 'Redlines'],
  't-cad': ['Redlines', 'As Built', 'ETC Updates', 'Redlines', 'CD IFC'],
  't-field': ['Commissioning', 'On Site', 'Punch List', 'Commissioning'],
}
const PROGRAMMER_WORK: WorkType[] = ['Programming', 'Programming', 'Commissioning', 'On Site']

const FIELD: WorkType[] = ['Commissioning', 'On Site', 'Punch List', 'Programming', 'Site Visit']
const DESIGN: WorkType[] = ['CD DI', 'FP DI', 'CD IFC', 'FP IFC', 'BOM Review', 'Change Order']
const DOCS: WorkType[] = ['Redlines', 'As Built', 'ETC Updates']

/** Which projects make sense for a kind of work. */
function fits(p: Project, w: WorkType) {
  if (FIELD.includes(w)) return p.stage === 'install' || p.stage === 'commissioning' || (w === 'Site Visit' && p.stage !== 'closeout')
  if (DOCS.includes(w)) return p.stage === 'install' || p.stage === 'commissioning' || p.stage === 'closeout'
  if (DESIGN.includes(w)) return p.stage === 'handoff' || p.stage === 'engineering' || p.stage === 'procurement' || w === 'Change Order'
  return true
}

/** Ways to split a sprint's ten working days into tasks. */
const SPLITS = [[10], [10], [5, 5], [5, 5], [3, 2, 5], [2, 3, 5], [4, 6], [5, 3, 2], [8, 2], [6, 4]]

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')

/**
 * Seeds teams, sprints, PTO and the schedule. People and projects that only
 * exist for the schedule are added by the returned finish() at the end of the
 * seed, so the loops in between (documents, POs) see the same projects as before.
 */
export function seedSchedule(db: DemoDatabase, today: ISODate, avatarColors: string[]) {
  const r = createRandom(25120)
  const newUsers: User[] = []
  const newProjects: Project[] = []
  const newOrgs: DemoDatabase['organizations'] = []
  const newMembers: DemoDatabase['projectMembers'] = []
  const users = () => [...db.users, ...newUsers]
  const projects = () => [...db.projects, ...newProjects]

  // ---------- People and teams ----------
  for (const p of SCHEDULE_PEOPLE) {
    const [first, last] = p.name.toLowerCase().split(' ')
    newUsers.push({
      id: `u-${slug(p.name)}`,
      name: p.name,
      email: `${first}.${last}@onediversified.example`,
      title: p.title,
      region: p.region,
      orgId: 'org-div',
      appRole: 'member',
      holidaySet: 'US',
      skills: [...p.skills],
      avatarColor: avatarColors[(db.users.length + newUsers.length) % avatarColors.length],
    })
  }
  const byName = (name: string) => {
    const u = users().find((x) => x.name === name)
    if (!u) throw new Error(`Seed: unknown person ${name}`)
    return u
  }
  for (const t of TEAMS) {
    db.teams.push({ id: t.id, name: t.name, focus: t.focus, sortOrder: t.sortOrder, leadId: byName(t.lead).id })
    for (const m of t.members) byName(m).teamId = t.id
  }

  // ---------- Early projects ----------
  for (const pf of SCHEDULE_PROJECTS) {
    let org = db.organizations.find((o) => o.name === pf.client)
    if (!org) {
      org = { id: `org-${slug(pf.client)}`, name: pf.client, kind: 'client' }
      newOrgs.push(org)
    }
    const id = `p-${pf.code.toLowerCase()}`
    newProjects.push({
      id,
      number: pf.number,
      code: pf.code,
      name: pf.name,
      clientOrgId: org.id,
      siteAddress: pf.site,
      region: pf.region,
      stage: pf.stage,
      startDate: shiftISO(today, pf.start),
      installDate: shiftISO(today, pf.install),
      substantialCompletion: shiftISO(today, pf.done),
      pmId: byName(pf.pm).id,
      sharePointUrl: `https://diversified.sharepoint.example/sites/DPC/Projects/${pf.number}`,
      color: pf.color,
    })
    const add = (name: string, role: ProjectRole) => {
      const userId = byName(name).id
      if (!newMembers.some((m) => m.projectId === id && m.userId === userId)) newMembers.push({ projectId: id, userId, role })
    }
    add(pf.pm, 'pm')
    add(pf.lead, 'lead')
    pf.installers.forEach((n) => add(n, 'installer'))
    add('Andy Egan', 'viewer')
    add('Dana Whitfield', 'viewer')
  }
  // Give the new leads and installers some of the older jobs too, so the Teams view shows overlap
  const extraCrew: [string, string, ProjectRole][] = [
    ['p-p-1042', 'Ray Dominguez', 'installer'],
    ['p-p-1042', 'Andre Willis', 'installer'],
    ['p-p-1078', 'Jesse Tran', 'installer'],
    ['p-p-1057', 'Owen Pratt', 'programmer'],
  ]
  for (const [projectId, name, role] of extraCrew) {
    const userId = byName(name).id
    if (db.projects.some((p) => p.id === projectId) && !db.projectMembers.some((m) => m.projectId === projectId && m.userId === userId))
      newMembers.push({ projectId, userId, role })
  }

  // ---------- Sprints: 6 back, the current one, 19 ahead ----------
  const current = sprintStartFor(today)
  for (let i = -6; i < 20; i++) {
    const start = shiftISO(current, i * SPRINT_DAYS)
    db.sprints.push({ id: `s-${i + 7}`, number: sprintNumberFor(start), start, end: shiftISO(start, 11) })
  }

  // ---------- PTO ----------
  const engineers = users().filter((u) => u.teamId)
  const pto = (u: User, start: ISODate, end: ISODate, label = 'PTO', type: 'PTO' | 'Comp' = 'PTO') =>
    db.timeOff.push({ id: `pto-${u.id}-${start}-${db.timeOff.length}`, userId: u.id, holidaySet: null, type, label, start, end })
  for (const u of engineers) {
    // One or two short breaks across the visible half year
    const count = r.int(1, 2)
    for (let i = 0; i < count; i++) {
      const sprint = db.sprints[r.int(0, 12)]
      const days = workdaysBetween(sprint.start, sprint.end)
      const from = r.int(0, days.length - 3)
      const len = r.pick([1, 1, 2, 3, 5])
      pto(u, days[from], days[Math.min(days.length - 1, from + len - 1)], r.chance(0.15) ? 'Comp time' : 'PTO', r.chance(0.15) ? 'Comp' : 'PTO')
    }
  }
  // The holiday sprint: most people out between Christmas and New Year
  const xmasYear = today.slice(5, 7) === '01' ? Number(today.slice(0, 4)) - 1 : Number(today.slice(0, 4))
  const xmasEve = `${xmasYear}-12-24`
  if (db.sprints.some((s) => s.start <= xmasEve && xmasEve <= s.end))
    for (const u of engineers) {
      if (r.chance(0.25)) continue
      const start = r.pick([`${xmasYear}-12-21`, `${xmasYear}-12-23`, xmasEve, xmasEve])
      pto(u, start, `${xmasYear + 1}-01-01`, r.chance(0.3) ? 'Expected PTO' : 'PTO')
    }

  // ---------- Tasks ----------
  const ptoDays = (u: User) => db.timeOff.filter((t) => t.userId === u.id)
  const holidayDays = (u: User) => db.timeOff.filter((t) => t.userId === null && t.holidaySet === u.holidaySet)
  const isOut = (u: User, d: ISODate) => [...ptoDays(u), ...holidayDays(u)].some((t) => t.start <= d && d <= t.end)
  const currentIdx = db.sprints.findIndex((s) => s.start === current)
  const lastPlanned = currentIdx + 3
  let n = 0

  const projectsFor = (w: WorkType, region: string) => {
    const list = projects().filter((p) => fits(p, w))
    const local = list.filter((p) => p.region === region)
    return local.length && r.chance(0.75) ? local : list
  }

  for (const u of engineers) {
    const team = u.teamId!
    const isProgrammer = u.title.includes('Programmer')
    const pool = isProgrammer ? PROGRAMMER_WORK : (TEAM_WORK[team] ?? ['Support'])
    // An epic: one project and work type carried across several sprints, "(2 of 3)"
    let epic: { project: Project; workType: WorkType; total: number; done: number } | null = null

    for (let si = 0; si <= lastPlanned; si++) {
      const sprint = db.sprints[si]
      const ahead = si - currentIdx
      const fill = ahead < 0 ? 0.95 : ahead === 0 ? 0.9 : ahead === 1 ? 0.8 : ahead === 2 ? 0.55 : 0.3
      const days = workdaysBetween(sprint.start, sprint.end)
      const split = r.pick(SPLITS)
      let cursor = 0

      for (const len of split) {
        const segDays = days.slice(cursor, cursor + len)
        cursor += len
        if (!segDays.length || !r.chance(fill)) continue

        let title: string
        let workType: WorkType
        let project: Project | null = null
        let allocation = 100

        if (team === 't-sales') {
          workType = 'Sales Support'
          const bid = BIDS[(si + u.name.length) % BIDS.length]
          const due = shiftISO(sprint.end, 4 + (si % 3) * 7)
          title = `${bid} (due ${Number(due.slice(5, 7))}/${Number(due.slice(8))})`
        } else if (r.chance(0.06)) {
          workType = 'Training'
          title = r.pick(TRAINING)
        } else if (team === 't-sa' && r.chance(0.35)) {
          workType = 'Sales Support'
          title = `Support ${r.pick(['Simone', 'Grant'])} on ${BIDS[si % BIDS.length].replace(/ (bid|budget|budgetary)$/, '')}`
          allocation = 50
        } else {
          if (!epic || epic.done >= epic.total) {
            const w = r.pick(pool)
            const options = projectsFor(w, u.region)
            epic = { project: r.pick(options), workType: w, total: DESIGN.includes(w) ? r.int(2, 4) : 1, done: 0 }
          }
          // Design epics take the first slot; other slots are short pieces of other jobs
          if (cursor - len === 0 || DOCS.includes(epic.workType)) {
            epic.done++
            project = epic.project
            workType = epic.workType
            const last = epic.total > 1 && epic.done === epic.total
            title = taskTitle(project, workType, epic.total > 1 ? `(${epic.done} of ${epic.total})${last ? ' deliverable' : ''}` : undefined)
          } else {
            workType = r.pick(pool)
            const options = projectsFor(workType, u.region)
            project = r.pick(options)
            title = taskTitle(project, workType)
          }
        }

        // Skip days the person is out, and split the task around them
        const runs: ISODate[][] = []
        for (const d of segDays) {
          if (isOut(u, d)) runs.push([])
          else if (runs.length && runs.at(-1)!.length) runs.at(-1)!.push(d)
          else runs.push([d])
        }
        for (const run of runs.filter((x) => x.length)) {
          const start = run[0]
          const end = run.at(-1)!
          const status: Assignment['status'] = end < today ? 'Complete' : start <= today ? 'In Progress' : 'Planned'
          const elapsed = status === 'In Progress' ? workdaysBetween(start, today).length : 0
          db.assignments.push({
            id: `as-${++n}`,
            userId: u.id,
            projectId: project?.id ?? null,
            title,
            workType,
            start,
            end,
            allocation,
            onSite: FIELD.includes(workType) && workType !== 'Programming',
            status,
            percentComplete: status === 'Complete' ? 100 : status === 'In Progress' ? Math.min(90, Math.round((elapsed / durationDays({ start, end })) * 100)) : 0,
            notes: project && r.chance(0.15) ? project.number : '',
            requestedById: project?.pmId ?? null,
            approvedById: 'u-dana-whitfield',
          })
        }
      }
    }
  }

  // ---------- Hand placed demo beats ----------
  const sprintNow = db.sprints[currentIdx]
  const next = db.sprints[currentIdx + 1]
  const p1057 = db.projects.find((p) => p.id === 'p-p-1057') ?? db.projects[0]
  const p1042 = db.projects.find((p) => p.id === 'p-p-1042') ?? db.projects[0]
  // Sam is double booked this sprint: a site visit lands on top of full time work
  const sam = byName('Sam Rivera')
  const upcoming = workdaysBetween(sprintNow.start, next.end).filter((d) => d > today)
  const visitDay =
    upcoming.find((d) => db.assignments.some((a) => a.userId === sam.id && a.allocation === 100 && a.start <= d && d <= a.end)) ?? upcoming[0] ?? sprintNow.end
  if (!db.assignments.some((a) => a.userId === sam.id && a.start <= visitDay && visitDay <= a.end))
    db.assignments.push({
      id: 'as-demo-base',
      userId: sam.id,
      projectId: p1042.id,
      title: taskTitle(p1042, 'Commissioning'),
      workType: 'Commissioning',
      start: visitDay,
      // Stay inside the visit's sprint: tasks never span two sprints
      end: workdaysBetween(visitDay, shiftISO(visitDay, 6)).filter((d) => d <= (db.sprints.find((sp) => sp.start <= visitDay && visitDay <= sp.end)?.end ?? d)).at(-1) ?? visitDay,
      allocation: 100,
      onSite: true,
      status: 'Planned',
      percentComplete: 0,
      notes: '',
      requestedById: p1042.pmId,
      approvedById: 'u-dana-whitfield',
    })
  db.assignments.push({
    id: 'as-demo-overbook',
    userId: sam.id,
    projectId: p1057.id,
    title: taskTitle(p1057, 'Site Visit', 'with owner rep'),
    workType: 'Site Visit',
    start: visitDay,
    end: visitDay,
    allocation: 100,
    onSite: true,
    status: 'Planned',
    percentComplete: 0,
    notes: 'Owner asked for a walk of the amp room before closeout',
    requestedById: p1057.pmId,
    approvedById: 'u-dana-whitfield',
  })
  // Caleb has PTO next sprint and was booked straight through it
  const caleb = byName('Caleb Turner')
  const nextDays = workdaysBetween(next.start, next.end)
  db.assignments = db.assignments.filter((a) => !(a.userId === caleb.id && a.start <= nextDays[4] && nextDays[0] <= a.end))
  db.timeOff = db.timeOff.filter((t) => !(t.userId === caleb.id && t.start <= next.end && next.start <= t.end))
  db.timeOff.push({ id: `pto-${caleb.id}-demo`, userId: caleb.id, holidaySet: null, type: 'PTO', label: 'PTO', start: nextDays[1], end: nextDays[2] })
  db.assignments.push({
    id: 'as-demo-pto',
    userId: caleb.id,
    projectId: p1042.id,
    title: taskTitle(p1042, 'Punch List'),
    workType: 'Punch List',
    start: nextDays[0],
    end: nextDays[4],
    allocation: 100,
    onSite: true,
    status: 'Planned',
    percentComplete: 0,
    notes: 'Punch walk with the GC',
    requestedById: p1042.pmId,
    approvedById: 'u-dana-whitfield',
  })
  // Recurring support that gets copied forward every sprint
  const grace = byName('Grace Liu')
  const p1078 = db.projects.find((p) => p.id === 'p-p-1078') ?? db.projects[0]
  for (let si = currentIdx - 2; si <= currentIdx; si++) {
    const s = db.sprints[si]
    db.assignments.push({
      id: `as-support-${si}`,
      userId: grace.id,
      projectId: p1078.id,
      title: taskTitle(p1078, 'Support'),
      workType: 'Support',
      start: s.start,
      end: s.end,
      allocation: 25,
      onSite: false,
      status: s.end < today ? 'Complete' : 'In Progress',
      percentComplete: s.end < today ? 100 : 50,
      notes: 'Standing support for the esports control room',
      requestedById: p1078.pmId,
      approvedById: 'u-dana-whitfield',
    })
  }

  return function finish() {
    db.users.push(...newUsers)
    db.organizations.push(...newOrgs)
    db.projects.push(...newProjects)
    db.projectMembers.push(...newMembers)
    // Leads usually arrive a few days early on a job they know is tight
    for (const m of db.projectMembers) {
      const p = db.projects.find((x) => x.id === m.projectId)
      if (p && m.role === 'lead' && p.stage === 'install') m.start = shiftISO(p.installDate, -10)
    }
  }
}
