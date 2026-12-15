import { shiftISO, todayISO } from '@/lib/dates'
import { notify } from '../api/notify'
import type { ClientApprovalStatus, DemoDatabase, Issue, IssueStatus } from '../types'
import { projectRefOf } from '@/lib/projectRef'

/**
 * Client portal demo data on the Grace Fellowship project (P-1042): the owner
 * rep's login, a walk of items waiting on her sign off, a couple of past
 * decisions, shared messages and the documents marked for her. Fixed values
 * only (no shared random stream), so nothing generated before it shifts.
 */
export const CLIENT_USER_ID = 'u-renee-ellison'

type Approval = { status: ClientApprovalStatus; askedDaysAgo: number; ask: string; decidedDaysAgo?: number; decision?: string }
type Row = {
  room: string
  title: string
  description: string
  system: string
  activityArea: string
  status: IssueStatus
  punch: boolean
  clientVisible: boolean
  dueOffset: number | null
  approval?: Approval
  shared?: [who: 'pm' | 'client', daysAgo: number, body: string][]
}

const ROWS: Row[] = [
  {
    room: 'Main Auditorium',
    title: 'Under balcony fill speaker grilles painted to match ceiling',
    description: 'The eight under balcony fill grilles were factory white. They are now painted to the ceiling color your team picked.',
    system: 'PA / Loudspeakers',
    activityArea: 'Punch list',
    status: 'Complete',
    punch: true,
    clientVisible: true,
    dueOffset: -1,
    approval: { status: 'requested', askedDaysAgo: 2, ask: 'Paint is done on all eight grilles. Please confirm the color from the floor.' },
    shared: [['pm', 2, 'Painter finished this morning. Take a look from rows M to R, that is where they show most.']],
  },
  {
    room: 'Green Room',
    title: 'Green room confidence monitor mounted and centered',
    description: 'Confidence monitor moved to the center of the east wall per the walk with your production team.',
    system: 'Display Walls',
    activityArea: 'Punch list',
    status: 'Complete',
    punch: true,
    clientVisible: true,
    dueOffset: 0,
    approval: {
      status: 'requested',
      askedDaysAgo: 1,
      ask: 'Monitor is centered and the cable is in the wall. Please sign off when you have seen it.',
    },
  },
  {
    room: 'Youth Room',
    title: 'Youth room projector focus and keystone',
    description: 'Projector refocused and keystone removed by moving the mount 14 inches toward the screen.',
    system: 'Display Walls',
    activityArea: 'Punch list',
    status: 'Complete',
    punch: true,
    clientVisible: true,
    dueOffset: 1,
    approval: {
      status: 'requested',
      askedDaysAgo: 0,
      ask: 'Image is square and sharp edge to edge. Please check it before Wednesday night service.',
    },
  },
  {
    room: 'Main Auditorium',
    title: 'Choir mic approach for Sunday services',
    description:
      'We propose three hanging choir mics over the loft instead of floor stands. It keeps the platform clear and gives a more even pickup.',
    system: 'Audio DSP',
    activityArea: 'Client / Owner Coordination',
    status: 'Waiting on Info',
    punch: false,
    clientVisible: true,
    dueOffset: 3,
    approval: { status: 'requested', askedDaysAgo: 1, ask: 'Please approve the hanging mic approach so we can order the hardware this week.' },
    shared: [
      ['pm', 1, 'Attached the mic plan to the drawing set, sheet A-301. Happy to walk it with your worship leader on Sunday.'],
      ['client', 0, 'Our worship leader likes it. Checking with facilities on the ceiling access before I approve.'],
    ],
  },
  {
    room: 'Cafe',
    title: 'Cafe ceiling speaker volume labels on wall plate',
    description: 'Engraved labels added to the cafe volume wall plate.',
    system: 'Audio DSP',
    activityArea: 'Punch list',
    status: 'Complete',
    punch: true,
    clientVisible: true,
    dueOffset: -6,
    approval: { status: 'approved', askedDaysAgo: 7, ask: 'Labels are on. Please sign off.', decidedDaysAgo: 5, decision: 'Looks great, thank you.' },
  },
  {
    room: 'Classroom 204',
    title: 'Classroom 204 display wall plate label',
    description: 'Wall plate label for the classroom display input.',
    system: 'Control System',
    activityArea: 'Punch list',
    status: 'In Progress',
    punch: true,
    clientVisible: true,
    dueOffset: 2,
    approval: {
      status: 'rejected',
      askedDaysAgo: 6,
      ask: 'Label is fixed. Please sign off.',
      decidedDaysAgo: 4,
      decision: 'Label still says Room 203. Please correct it.',
    },
    shared: [['pm', 3, 'New engraved label is ordered and goes on Thursday.']],
  },
  {
    room: 'Stage',
    title: 'Stage pocket SP-14 lid does not sit flush',
    description: 'Lid on stage pocket SP-14 sits about an eighth of an inch proud. Replacement lid is on order.',
    system: 'Audio DSP',
    activityArea: 'Punch list',
    status: 'In Progress',
    punch: true,
    clientVisible: true,
    dueOffset: 5,
  },
  {
    room: 'FOH Booth',
    title: 'FOH console desk grommet missing',
    description: 'Internal item. Grommet missing on the FOH desk. Charge back to the millwork sub.',
    system: 'Audio DSP',
    activityArea: 'Punch list',
    status: 'Not Started',
    punch: true,
    clientVisible: false,
    dueOffset: 4,
  },
]

export function seedPortal(db: DemoDatabase) {
  const today = todayISO()
  const at = (daysAgo: number, hour: number) => `${shiftISO(today, -daysAgo)}T${String(hour).padStart(2, '0')}:20:00.000Z`
  const project = db.projects.find((p) => p.code === 'P-1042')
  if (!project) return
  const pmId = project.pmId
  const before = { notices: new Set(db.notifications.map((x) => x.id)), outbox: new Set(db.outbox.map((x) => x.id)) }

  db.users.push({
    id: CLIENT_USER_ID,
    name: 'Renee Ellison',
    email: 'renee.ellison@gracefellowship.example',
    title: 'Owner rep, Grace Fellowship Church',
    region: project.region,
    orgId: project.clientOrgId,
    appRole: 'member',
    holidaySet: 'US',
    skills: [],
    avatarColor: '#0762C8',
  })
  db.notificationPrefs.push(
    { userId: CLIENT_USER_ID, channel: 'inApp', frequency: 'instant' },
    { userId: CLIENT_USER_ID, channel: 'email', frequency: 'instant' },
    { userId: CLIENT_USER_ID, channel: 'teams', frequency: 'off' },
  )
  db.projectMembers.push({ projectId: project.id, userId: CLIENT_USER_ID, role: 'client' })

  // Documents the owner gets: drawings and submittals. Change orders stay internal (they carry values).
  db.documents
    .filter((d) => d.projectId === project.id && (d.type === 'Drawing Set' || d.type === 'Submittal'))
    .forEach((d) => (d.clientVisible = true))

  const rooms = db.locations.filter((l) => l.projectId === project.id)
  const lead = db.projectMembers.find((m) => m.projectId === project.id && m.role === 'lead')?.userId ?? pmId
  let seq = Math.max(0, ...db.issues.filter((i) => i.projectId === project.id).map((i) => i.seq))

  ROWS.forEach((row, n) => {
    seq++
    const id = `i-p-1042-${seq}`
    const created = at(8 + (n % 3), 9)
    const closed = row.status === 'Complete'
    const issue: Issue = {
      id,
      projectId: project.id,
      seq,
      title: row.title,
      description: row.description,
      activityArea: row.activityArea,
      system: row.system,
      reason: row.punch ? '' : 'Client Request',
      locationId: rooms.find((l) => l.room === row.room)?.id ?? null,
      priority: row.punch ? 'Medium' : 'High',
      status: row.status,
      startDate: shiftISO(today, -8 - (n % 3)),
      dueDate: row.dueOffset === null ? null : shiftISO(today, row.dueOffset),
      closedDate: closed ? shiftISO(today, -Math.max(1, (row.approval?.askedDaysAgo ?? 1) + 1)) : null,
      nextStep: row.punch ? '' : 'Client to approve the approach, then order the hanging hardware',
      ownerPmId: pmId,
      assigneeId: lead,
      meetingAgenda: !row.punch,
      clientVisible: row.clientVisible,
      tags: row.punch ? ['punch'] : [],
      documentRevisionId: null,
      blockedByIssueIds: [],
      createdAt: created,
      createdById: lead,
      updatedAt: at(row.approval?.decidedDaysAgo ?? row.approval?.askedDaysAgo ?? 3, 16),
      updatedById: pmId,
    }
    db.issues.push(issue)
    db.issuePeople.push({ issueId: id, personId: pmId, personKind: 'user', role: 'informComplete' })
    db.activity.push({ id: `a-${id}-c`, entity: 'issue', entityId: id, projectId: project.id, actorId: lead, action: 'created', at: created })

    row.shared?.forEach(([who, daysAgo, body], c) =>
      db.comments.push({
        id: `cm-${id}-s${c}`,
        issueId: id,
        authorId: who === 'pm' ? pmId : CLIENT_USER_ID,
        body,
        mentionIds: [],
        createdAt: at(daysAgo, 13 + c),
        clientVisible: true,
      }),
    )

    const a = row.approval
    if (!a) return
    const askedAt = at(a.askedDaysAgo, 11)
    const decidedAt = a.decidedDaysAgo === undefined ? null : at(a.decidedDaysAgo, 15)
    db.clientApprovals.push({
      id: `ca-${id}`,
      issueId: id,
      projectId: project.id,
      status: a.status,
      requestedById: pmId,
      requestedAt: askedAt,
      requestNote: a.ask,
      decidedById: decidedAt ? CLIENT_USER_ID : null,
      decidedAt,
      decisionNote: a.decision ?? '',
    })
    db.activity.push({
      id: `a-${id}-ca`,
      entity: 'issue',
      entityId: id,
      projectId: project.id,
      actorId: pmId,
      action: 'updated',
      field: 'clientApproval',
      oldValue: null,
      newValue: 'requested',
      at: askedAt,
    })
    notify(db, {
      event: 'client.approvalRequested',
      recipientIds: [CLIENT_USER_ID],
      actorId: pmId,
      title: `Please review T-${String(seq).padStart(4, '0')}: ${row.title}`,
      body: a.ask,
      link: `/portal/projects/${projectRefOf(project.id)}/items/${id}`,
      projectId: project.id,
      at: askedAt,
    })
    if (!decidedAt) return
    const verdict = a.status === 'approved' ? 'Signed off' : 'Sent back'
    db.comments.push({
      id: `cm-${id}-d`,
      issueId: id,
      authorId: CLIENT_USER_ID,
      body: `${verdict}: ${a.decision}`,
      mentionIds: [],
      createdAt: decidedAt,
      clientVisible: true,
    })
    db.activity.push({
      id: `a-${id}-cd`,
      entity: 'issue',
      entityId: id,
      projectId: project.id,
      actorId: CLIENT_USER_ID,
      action: 'updated',
      field: 'clientApproval',
      oldValue: 'requested',
      newValue: a.status,
      at: decidedAt,
    })
    notify(db, {
      event: a.status === 'approved' ? 'client.approved' : 'client.rejected',
      recipientIds: [pmId],
      actorId: CLIENT_USER_ID,
      title: `Renee Ellison ${a.status === 'approved' ? 'signed off on' : 'sent back'} P-1042 T-${String(seq).padStart(4, '0')}`,
      body: `${row.title}. "${a.decision}"`,
      link: `/projects/${projectRefOf(project.id)}/issues/${id}`,
      projectId: project.id,
      at: decidedAt,
    })
  })

  // Stable ids and order, like the rest of the seeded inbox. Decisions from days ago are already read.
  let n = 0
  db.notifications.forEach((x) => {
    if (before.notices.has(x.id)) return
    x.id = `n-portal-${++n}`
    x.read = x.event !== 'client.approvalRequested' && x.createdAt < at(2, 0)
  })
  db.notifications.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  let m = 0
  db.outbox.forEach((x) => {
    if (!before.outbox.has(x.id)) x.id = `ob-portal-${++m}`
  })
  db.outbox.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}
