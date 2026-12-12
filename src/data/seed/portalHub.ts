import { shiftISO } from '@/lib/dates'
import type { DemoDatabase, Issue, PortalInvite, PortalResource } from '../types'
import { CLIENT_USER_ID } from './portal'

/**
 * Client portal hub on Grace Fellowship (P-1042): portal invites (accepted,
 * open, expired, and one the owner rep asked for), an invited electrical
 * contractor with two items assigned, the project conversation, the training
 * library and planned warranties. Fixed values only, so nothing else shifts.
 */
export const CONTRACTOR_USER_ID = 'u-tasha-greene'
export const CONTRACTOR_ORG_ID = 'org-ridgeline-electric'

const at = (today: string, daysAgo: number, hour: number, min = 10) => `${shiftISO(today, -daysAgo)}T${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}:00.000Z`

const LIBRARY: [kind: PortalResource['kind'], title: string, system: string, length: number, sharedDaysAgo: number | null, description: string][] = [
  ['quick start', 'Main auditorium quick start card', 'Control System', 2, 6, 'Power on, pick a scene, and shut down. Laminated copies go in the booth at turnover.'],
  ['video', 'Sunday morning startup', 'Control System', 6, 6, 'Bianca walks the startup from the booth: rack power, the touch panel, and the stage boxes.'],
  ['guide', 'System overview and who to call', 'All systems', 6, 13, 'One page per room: what is installed, what each button does, and the service line.'],
  ['video', 'Using the auditorium touch panel', 'Control System', 9, 2, 'Scenes for worship, conference and rehearsal, and how to bring the screens down.'],
  ['video', 'Mixing console basics for volunteers', 'Audio DSP', 14, null, 'Recorded at your audio training. Covers scenes, the choir mics and safe gain.'],
  ['video', 'Running the live stream', 'Broadcast', 12, null, 'Recorded at your broadcast training. Cameras, graphics and going live.'],
  ['guide', 'Operations and maintenance manual', 'All systems', 84, null, 'Equipment list, cut sheets, settings and maintenance. Delivered with the closeout package.'],
  ['guide', 'As Built drawings', 'All systems', 46, null, 'Final drawings with field changes. Delivered with the closeout package.'],
]

const MESSAGES: [who: 'client' | 'pm' | 'coordinator' | 'contractor', daysAgo: number, hour: number, body: string][] = [
  ['pm', 9, 14, 'Welcome to the portal, Renee. Everything we track for Grace Fellowship is here: the schedule, sign offs, photos from the site and the training videos as we record them.'],
  ['client', 8, 15, 'This is great. Can our facilities manager Derek see this too? He is the one who will call when something breaks.'],
  ['pm', 8, 16, 'Yes. I sent Derek an invite this afternoon. He gets a code by email, no password to remember.'],
  ['contractor', 5, 13, 'Ridgeline here. The two rack circuits in the AV room are pulled and landed. Waiting on the inspector Thursday.'],
  ['client', 3, 18, 'Wednesday night service is the 17th. Will the youth room projector be ready by then?'],
  ['coordinator', 3, 19, 'It will. Wes has it on the plan for Tuesday and we asked you to sign off on the focus once you have seen it.'],
  ['pm', 1, 15, 'Training dates are on the schedule tab. We will record each session and post it under Training so new volunteers can watch later.'],
]

const INVITES: [
  key: string,
  name: string,
  email: string,
  company: string,
  audience: PortalInvite['audience'],
  status: PortalInvite['status'],
  invitedDaysAgo: number,
  extra: Partial<PortalInvite>,
][] = [
  ['renee', 'Renee Ellison', 'renee.ellison@gracefellowship.example', 'Grace Fellowship Church', 'client', 'accepted', 10, { acceptedAt: null }],
  ['tasha', 'Tasha Greene', 'tgreene@ridgelineelectric.example', 'Ridgeline Electric', 'contractor', 'accepted', 7, { acceptedAt: null }],
  ['derek', 'Derek Lam', 'dlam@gracefellowship.example', 'Grace Fellowship Church', 'client', 'pending', 8, { message: 'Derek, this is where you will report anything that needs service after we hand over.' }],
  ['kayla', 'Kayla Brooks', 'kbrooks@gracefellowship.example', 'Grace Fellowship Church', 'client', 'requested', 1, { message: 'Kayla runs our media team and should see the training videos.' }],
  ['carla', 'Carla Mendes', 'cmendes@brightbuild.example', 'BrightBuild Construction', 'contractor', 'pending', 20, { message: 'For ceiling access dates and the lift schedule.' }],
]

export function seedPortalHub(db: DemoDatabase, today: string) {
  const project = db.projects.find((p) => p.id === 'p-p-1042')
  if (!project) return
  const pmId = project.pmId
  const coordinatorId = project.coordinatorId ?? pmId

  // ---------- The invited contractor ----------
  db.organizations.push({ id: CONTRACTOR_ORG_ID, name: 'Ridgeline Electric', kind: 'subcontractor' })
  db.users.push({
    id: CONTRACTOR_USER_ID,
    name: 'Tasha Greene',
    email: 'tgreene@ridgelineelectric.example',
    title: 'Foreman, Ridgeline Electric',
    region: project.region,
    orgId: CONTRACTOR_ORG_ID,
    appRole: 'member',
    holidaySet: 'US',
    skills: [],
    avatarColor: '#3F7C99',
  })
  db.notificationPrefs.push(
    { userId: CONTRACTOR_USER_ID, channel: 'inApp', frequency: 'instant' },
    { userId: CONTRACTOR_USER_ID, channel: 'email', frequency: 'instant' },
    { userId: CONTRACTOR_USER_ID, channel: 'teams', frequency: 'off' },
  )
  db.projectMembers.push({ projectId: project.id, userId: CONTRACTOR_USER_ID, role: 'contractor' })

  // Two items the electrician owns, cloned from the shape of an existing issue
  const template = db.issues.find((i) => i.projectId === project.id)
  if (template) {
    let seq = Math.max(...db.issues.filter((i) => i.projectId === project.id).map((i) => i.seq))
    const room = (name: string) => db.locations.find((l) => l.projectId === project.id && l.room === name)?.id ?? null
    const items: [title: string, description: string, room: string, status: Issue['status'], due: number][] = [
      ['Dedicated 20A circuits for racks R1 and R2 in broadcast control', 'Two dedicated circuits with isolated ground, per RFI-04. Inspection booked for Thursday.', 'Broadcast Control', 'In Progress', 2],
      ['Power for the stage left video wall', 'Quad receptacle behind the stage left video wall, 84 inches above finished floor.', 'Main Auditorium', 'Not Started', 6],
    ]
    items.forEach(([title, description, roomName, status, due]) => {
      seq++
      db.issues.push({
        ...template,
        id: `i-p-1042-${seq}`,
        seq,
        title,
        description,
        activityArea: 'Electrical',
        system: 'Power',
        reason: 'Coordination',
        locationId: room(roomName),
        priority: 'High',
        status,
        startDate: shiftISO(today, -4),
        dueDate: shiftISO(today, due),
        closedDate: null,
        assigneeId: CONTRACTOR_USER_ID,
        ownerPmId: pmId,
        tags: [],
        clientVisible: false,
        createdAt: at(today, 6, 14),
        createdById: pmId,
        updatedAt: at(today, 2, 11),
        updatedById: pmId,
      })
    })
  }

  // ---------- Invites ----------
  INVITES.forEach(([key, name, email, company, audience, status, daysAgo, extra]) => {
    const invitedAt = at(today, daysAgo, 15)
    const userId = key === 'renee' ? CLIENT_USER_ID : key === 'tasha' ? CONTRACTOR_USER_ID : null
    db.portalInvites.push({
      id: `inv-p-1042-${key}`,
      token: `demo-${key}-p1042`,
      email,
      name,
      company,
      orgId: audience === 'client' ? project.clientOrgId : key === 'tasha' ? CONTRACTOR_ORG_ID : null,
      audience,
      projectIds: [project.id],
      message: '',
      invitedById: pmId,
      requestedById: status === 'requested' ? CLIENT_USER_ID : null,
      invitedAt,
      // Carla's invite ran out before she used it
      expiresAt: key === 'carla' ? at(today, 6, 15) : at(today, daysAgo - 14, 15),
      status,
      code: null,
      acceptedAt: status === 'accepted' ? at(today, daysAgo - 1, 9) : null,
      userId,
      ...extra,
      ...(status === 'accepted' ? { acceptedAt: at(today, daysAgo - 1, 9) } : {}),
    })
  })

  // ---------- Project conversation ----------
  const author = { client: CLIENT_USER_ID, pm: pmId, coordinator: coordinatorId, contractor: CONTRACTOR_USER_ID }
  MESSAGES.forEach(([who, daysAgo, hour, body], n) =>
    db.portalMessages.push({ id: `pm-p-1042-${n + 1}`, projectId: project.id, authorId: author[who], body, createdAt: at(today, daysAgo, hour, 5 + n) }),
  )

  // ---------- Training and turnover library ----------
  LIBRARY.forEach(([kind, title, system, length, shared, description], n) =>
    db.portalResources.push({
      id: `res-p-1042-${n + 1}`,
      projectId: project.id,
      kind,
      title,
      system,
      length,
      sharedAt: shared === null ? null : shiftISO(today, -shared),
      description,
    }),
  )

  // ---------- Planned warranties: they start at substantial completion ----------
  if (!db.warranties.some((w) => w.projectId === project.id)) {
    const start = project.substantialCompletion
    const plus = (years: number) => `${Number(start.slice(0, 4)) + years}${start.slice(4)}`
    db.warranties.push(
      { id: 'w-p-1042-labor', projectId: project.id, system: 'All systems', coverage: 'Diversified labor', provider: 'Diversified', start, end: plus(1), terms: 'Parts and labor on the installed systems for one year from substantial completion.' },
      { id: 'w-p-1042-display', projectId: project.id, system: 'Display Walls', coverage: 'Manufacturer', provider: 'Panel manufacturer', start, end: plus(3), terms: 'Advance replacement on LED and LCD panels. Diversified files the claim.' },
      { id: 'w-p-1042-audio', projectId: project.id, system: 'PA / Loudspeakers', coverage: 'Manufacturer', provider: 'Loudspeaker manufacturer', start, end: plus(5), terms: 'Drivers and enclosures. Amplifiers carry three years.' },
    )
  }
}
