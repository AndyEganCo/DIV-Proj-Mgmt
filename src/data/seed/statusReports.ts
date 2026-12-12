import { differenceInCalendarDays, parseISO } from 'date-fns'
import { shiftISO, todayISO } from '@/lib/dates'
import { buildStatusSnapshot, reportWeekOf } from '../api/statusReports'
import { seedProjectSchedules } from './projectSchedule'
import type { BillingLine, DemoDatabase, HealthStatus, Milestone, Project, ProjectStage, Region, StatusNarrative, StatusReport, User } from '../types'

/**
 * Status report data: the key people the report names (account execs,
 * coordinators, leadership, technical operations), contract values and the
 * billing log, schedule milestones, and three weeks of published reports.
 * Fixed values only, so nothing here shifts the random stream.
 */

const KEY_PEOPLE: { name: string; title: string; region: Region; key: 'leadership' | 'techOps' | 'accountExec' | 'coordinator'; phone: string }[] = [
  { name: 'Renee Caldwell', title: 'Vice President, Faith & Performance', region: 'Faith & Performance', key: 'leadership', phone: '(404) 555-0110' },
  { name: 'Grant Hollis', title: 'Vice President, Media & Entertainment', region: 'Media & Entertainment', key: 'leadership', phone: '(212) 555-0111' },
  { name: 'Simone Avery', title: 'Technical Operations Manager', region: 'Faith & Performance', key: 'techOps', phone: '(404) 555-0112' },
  { name: 'Derek Lowe', title: 'Technical Operations Manager', region: 'Media & Entertainment', key: 'techOps', phone: '(212) 555-0113' },
  { name: 'Colin Mercer', title: 'Account Executive', region: 'Faith & Performance', key: 'accountExec', phone: '(615) 555-0114' },
  { name: 'Tessa Grady', title: 'Account Executive', region: 'Media & Entertainment', key: 'accountExec', phone: '(310) 555-0115' },
  { name: 'Bianca Soto', title: 'Senior Project Coordinator', region: 'Faith & Performance', key: 'coordinator', phone: '(404) 555-0116' },
  { name: 'Owen Pratt', title: 'Project Coordinator', region: 'Media & Entertainment', key: 'coordinator', phone: '(212) 555-0117' },
]

/** Original contract values, before change orders */
const CONTRACT_VALUE: Record<string, number> = {
  'P-1042': 1284650.4,
  'P-1057': 2146300,
  'P-1063': 3480915.25,
  'P-1071': 612480.75,
  'P-1078': 948220.6,
  'P-1085': 1872400,
}

const STAGE_INDEX: Record<ProjectStage, number> = { handoff: 0, engineering: 1, procurement: 2, install: 3, commissioning: 4, closeout: 5 }

export const STANDARD_MILESTONES = [
  'Design completed and approved',
  'Equipment procurement and delivery',
  'On site installation',
  'On site commissioning',
  'Client training and turnover',
  'Punch list',
]

const cents = (n: number) => Math.round(n * 100) / 100

export function seedProjectStatus(db: DemoDatabase, today = todayISO()) {
  // ---------- Key people ----------
  const navyShades = ['#141A55', '#0762C8', '#3F7C99', '#5B4BD6']
  KEY_PEOPLE.forEach((p, i) => {
    const [first, last] = p.name.toLowerCase().split(' ')
    const user: User = {
      id: `u-${first}-${last}`,
      name: p.name,
      email: `${first}.${last}@onediversified.example`,
      title: p.title,
      region: p.region,
      orgId: 'org-div',
      appRole: 'member',
      holidaySet: 'US',
      skills: [],
      avatarColor: navyShades[i % navyShades.length],
      phone: p.phone,
    }
    if (db.users.some((u) => u.id === user.id)) return
    db.users.push(user)
    ;(['inApp', 'email', 'teams'] as const).forEach((channel) => db.notificationPrefs.push({ userId: user.id, channel, frequency: 'instant' }))
  })
  const keyFor = (key: (typeof KEY_PEOPLE)[number]['key'], region: Region) => {
    const p = KEY_PEOPLE.find((x) => x.key === key && x.region === region) ?? KEY_PEOPLE.find((x) => x.key === key)!
    const [first, last] = p.name.toLowerCase().split(' ')
    return `u-${first}-${last}`
  }

  // Work phones for everyone else, in the fictional 555-01xx range
  db.users.forEach((u, i) => {
    if (!u.phone && u.region !== 'GCC India') u.phone = `(${['404', '615', '214', '212'][i % 4]}) 555-01${String(20 + i).padStart(2, '0')}`
  })

  db.projects.forEach((project) => {
    const region = project.region === 'Media & Entertainment' ? 'Media & Entertainment' : 'Faith & Performance'
    project.leadershipId = keyFor('leadership', region)
    project.techOpsId = keyFor('techOps', region)
    project.accountExecId = keyFor('accountExec', region)
    project.coordinatorId = keyFor('coordinator', region)
    project.contractValue = CONTRACT_VALUE[project.code] ?? project.contractValue ?? 750000
    project.contractExecutedDate = shiftISO(project.startDate, -12)

    db.milestones.push(...buildMilestones(project, today))
    db.billingLines.push(...buildBillingLines(db, project))
  })

  // ---------- Project schedules, which roll up into the milestones above ----------
  seedProjectSchedules(db, today)

  // ---------- Three weeks of published reports ----------
  const thisWeek = reportWeekOf(today)
  db.projects
    .filter((p) => p.stage !== 'handoff')
    .forEach((project) => {
      ;[3, 2, 1].forEach((weeksAgo, k) => {
        const weekOf = shiftISO(thisWeek, -7 * weeksAgo)
        const friday = shiftISO(weekOf, 4)
        const narrative = narrativeFor(project, k)
        const health = healthFor(project, k)
        const publishedAt = `${friday}T21:30:00.000Z`
        const report: StatusReport = {
          id: `sr-${project.code.toLowerCase()}-${k}`,
          projectId: project.id,
          weekOf,
          status: 'published',
          health,
          estCompletion: project.substantialCompletion,
          narrative,
          snapshot: buildStatusSnapshot(db, project.id, friday),
          createdById: project.pmId,
          createdAt: `${shiftISO(friday, -1)}T15:00:00.000Z`,
          updatedAt: publishedAt,
          publishedById: project.pmId,
          publishedAt,
        }
        db.statusReports.push(report)
        db.activity.push({ id: `a-${report.id}-p`, entity: 'statusReport', entityId: report.id, projectId: project.id, actorId: project.pmId, action: 'published', at: publishedAt })
      })
    })
}

/** The standard six milestone schedule, placed between the project's start, install and completion dates. */
export function buildMilestones(project: Project, today: string): Milestone[] {
  const S = project.startDate
  const I = project.installDate
  const C = project.substantialCompletion
  const span = (a: string, b: string, f: number) => shiftISO(a, Math.round(differenceInCalendarDays(parseISO(b), parseISO(a)) * f))
  const ranges: [string, string][] = [
    [shiftISO(S, 7), span(S, I, 0.55)],
    [span(S, I, 0.45), shiftISO(I, -3)],
    [I, span(I, C, 0.6)],
    [span(I, C, 0.55), span(I, C, 0.85)],
    [span(I, C, 0.85), shiftISO(C, -3)],
    [shiftISO(C, -7), shiftISO(C, 14)],
  ]
  // Stage index at which each milestone is finished. Punch closes after closeout.
  const doneAt = [2, 3, 4, 5, 5, 99]
  const stage = STAGE_INDEX[project.stage]
  return ranges.map(([start, target], i) => {
    let pct = 0
    if (stage >= doneAt[i]) pct = 100
    else if (start <= today) {
      const total = Math.max(1, differenceInCalendarDays(parseISO(target), parseISO(start)))
      const gone = differenceInCalendarDays(parseISO(today), parseISO(start))
      pct = Math.min(95, Math.max(5, Math.round(((gone / total) * 100) / 5) * 5))
    }
    return { id: `ms-${project.code.toLowerCase()}-${i}`, projectId: project.id, name: STANDARD_MILESTONES[i], start, target, percentComplete: pct, sortOrder: i }
  })
}

function buildBillingLines(db: DemoDatabase, project: Project): BillingLine[] {
  const stage = STAGE_INDEX[project.stage]
  const contract = project.contractValue ?? 0
  const amount = (pct: number) => cents((contract * pct) / 100)
  const pc = project.code.toLowerCase()
  const line = (i: number, label: string, pct: number, status: BillingLine['contractStatus'], invoiced: boolean, paid: boolean): BillingLine => ({
    id: `bl-${pc}-${i}`,
    projectId: project.id,
    kind: 'milestone',
    label,
    percentOfContract: pct,
    documentId: null,
    contractStatus: status,
    invoiced: invoiced ? amount(pct) : 0,
    paid: paid ? amount(pct) : 0,
    sortOrder: i,
  })
  const lines: BillingLine[] = [
    line(0, '50% initial deposit', 50, 'Executed', true, stage >= 1),
    line(1, '40% progress payment', 40, stage >= 3 ? 'Executed' : stage === 2 ? 'Pending' : 'Not issued', stage >= 3, stage >= 4),
    line(2, '5% substantial completion', 5, stage >= 5 ? 'Executed' : stage === 4 ? 'Pending' : 'Not issued', stage >= 5, false),
    line(3, '5% final completion', 5, 'Not issued', false, false),
  ]
  db.documents
    // Declined or voided COs are off the log
    .filter((d) => d.projectId === project.id && d.type === 'Change Order' && db.revisions.find((r) => r.id === d.currentRevisionId)?.status !== 'void')
    .sort((a, b) => a.number.localeCompare(b.number))
    .forEach((d, i) => {
      const rev = db.revisions.find((r) => r.id === d.currentRevisionId)
      const value = rev?.value ?? 0
      const signed = rev?.purpose === 'Signed'
      const invoiced = signed && stage >= 3 ? value : 0
      lines.push({
        id: `bl-${pc}-co${i}`,
        projectId: project.id,
        kind: 'changeOrder',
        label: d.number,
        percentOfContract: null,
        documentId: d.id,
        contractStatus: signed ? 'Executed' : 'Pending',
        invoiced,
        paid: invoiced && stage >= 4 ? value : 0,
        sortOrder: 10 + i,
      })
    })
  return lines
}

function healthFor(project: Project, k: number): StatusReport['health'] {
  const on: HealthStatus = 'On track'
  // Grace Fellowship slipped last week on a late shipment (the demo story)
  if (project.code === 'P-1042' && k === 2) return { overall: 'Needs attention', schedule: 'Needs attention', budget: on }
  if (project.code === 'P-1063' && k >= 1) return { overall: 'Needs attention', schedule: 'Needs attention', budget: on }
  return { overall: on, schedule: on, budget: on }
}

type StageCopy = { summary: string[]; completed: string[][]; ahead: string[][]; risks: string[][]; need: string[][] }

const COPY: Partial<Record<ProjectStage, StageCopy>> = {
  engineering: {
    summary: [
      'Design intent review is complete. The team started IFC drawings for the production control room and replay room.',
      'IFC drawings are about half done. Fiber path coordination with the arena IT group continues.',
      'IFC drawings are in internal QC. Rigging data for the center hung display is still outstanding and is now the item to watch.',
    ],
    completed: [
      ['Design intent review with the owner team', 'Site survey of the TOC and fiber paths'],
      ['Rack elevations for the production control room', 'Signal flow for the replay room'],
      ['Internal QC pass on the IFC drawing set', 'BOM review with procurement'],
    ],
    ahead: [
      ['Finish rack elevations', 'Start replay room signal flow'],
      ['Finish IFC drawings', 'Internal QC of the drawing set'],
      ['Issue the IFC drawing set for review', 'Confirm rigging points with the structural engineer', 'Release long lead equipment for order'],
    ],
    risks: [[], ['Rigging load data for the center hung display is late from the structural engineer'], ['Rigging load data for the center hung display is late from the structural engineer. Release of the display order waits on it.']],
    need: [
      ['Confirm the broadcast network VLAN and IP scheme'],
      ['Confirm the broadcast network VLAN and IP scheme', 'Approve the replay room furniture layout'],
      ['Approve the replay room furniture layout', 'Share the structural engineer contact for rigging questions'],
    ],
  },
  procurement: {
    summary: [
      'Equipment orders are placed for all rooms. Most long lead items have ship dates.',
      'Gear is arriving at the warehouse. Rack builds for the sanctuary started.',
      'Sanctuary racks are built and tested in the shop. The team is planning the install mobilization.',
    ],
    completed: [
      ['Placed the remaining equipment orders', 'Confirmed ship dates for the LED processors'],
      ['Received the first loudspeaker shipment', 'Started sanctuary rack builds'],
      ['Finished sanctuary rack builds and shop testing', 'Install kickoff meeting with the GC'],
    ],
    ahead: [
      ['Receive the first loudspeaker shipment', 'Start rack builds'],
      ['Finish sanctuary rack builds', 'Shop test DSP and control programming'],
      ['Mobilize the install crew', 'Start cable pulls in the sanctuary', 'Deliver racks to site'],
    ],
    risks: [[], [], ['Two LED processors are on backorder. The vendor is checking stock at another warehouse.']],
    need: [
      ['Confirm the install start date with the GC schedule'],
      ['Confirm site storage for racks during install'],
      ['Confirm site storage for racks during install', 'Share the building access schedule for the install crew'],
    ],
  },
  install: {
    summary: [
      'Install started. Cable pulls are done in the arena and server room, and terminations are underway.',
      'Racks are set and powered in the server room. Display mounts are going up in the media labs.',
      'Install is on schedule. Shoutcast booth furniture arrived and the team is setting the production gear.',
    ],
    completed: [
      ['Cable pulls in the esports arena and server room', 'Set floor boxes for the player stations'],
      ['Set and powered racks in the server room', 'Mounted displays in Media Lab 1'],
      ['Mounted displays in Media Lab 2', 'Network switch configuration with campus IT', 'Set the shoutcast booth furniture'],
    ],
    ahead: [
      ['Terminations in the arena', 'Rack placement in the server room'],
      ['Finish display mounts', 'Start the shoutcast booth'],
      ['Start DSP and control programming on site', 'Pre commissioning walk with the design engineer'],
    ],
    risks: [[], [], []],
    need: [
      ['Confirm the server room access schedule'],
      ['Confirm the campus IT VLAN for the player stations'],
      ['Confirm the training dates for the student media staff'],
    ],
  },
}

/** Copy written for one project, in place of its stage's */
const COPY_BY_CODE: Record<string, StageCopy> = {
  'P-1042': {
    summary: [
      'Install is moving in the main rooms. Cable pulls are done in the worship center and terminations are underway.',
      'Terminations are complete in the main auditorium. Racks are set and powered in the FOH booth and broadcast control.',
      'Install continues in the student building. A late equipment shipment pushed broadcast control work out a week, and the team is resequencing to protect the commissioning date.',
    ],
    completed: [
      ['Finished cable pulls in the worship center', 'Set the stage boxes and floor pockets'],
      ['Terminations in the main auditorium', 'Set and powered racks in FOH and broadcast control', 'Hung the main PA'],
      ['Speaker aim and initial tuning in the main auditorium', 'Display mounts in the student building', 'Network switch configuration with church IT'],
    ],
    ahead: [
      ['Terminations in the main auditorium', 'Rack placement in FOH and broadcast control'],
      ['Start install in the student building', 'Hang and aim the main PA'],
      ['Receive the delayed shipment and finish broadcast control', 'Start DSP and control programming on site', 'Pre commissioning walk with the design engineer'],
    ],
    risks: [[], [], ['An equipment shipment for broadcast control is late. If it slips again, broadcast control commissioning moves out one week.']],
    need: [
      ['Confirm stage lift power circuit with the electrician'],
      ['Confirm the IT closet access for switch install'],
      ['Approve the confidence monitor change order', 'Confirm the training dates for the tech team'],
    ],
  },
}

const STAGE_COPY_REST: Partial<Record<ProjectStage, StageCopy>> = {
  commissioning: {
    summary: [
      'Commissioning started in the proscenium theater. Audio and video systems are tested and passing.',
      'Commissioning is complete in the main hall. The team moved to the black box and started training prep.',
      'All rooms are commissioned. Training is scheduled and the punch list walk is set for next week.',
    ],
    completed: [
      ['Audio system tuning in the proscenium theater', 'Video routing tests in the control booth'],
      ['Commissioning sign off for the main hall', 'Intercom tests across all stations'],
      ['Commissioning in the black box and rehearsal room', 'As Built redlines turned in to engineering'],
    ],
    ahead: [
      ['Finish main hall commissioning', 'Start black box commissioning'],
      ['Finish the black box', 'Prepare training materials'],
      ['Owner training sessions', 'Punch list walk with the owner', 'Issue As Built drawings'],
    ],
    risks: [[], [], []],
    need: [
      ['Schedule time in the theater for commissioning'],
      ['Confirm training attendees and dates'],
      ['Confirm training attendees and dates', 'Name who will walk the punch list for the owner'],
    ],
  },
}

function narrativeFor(project: Project, k: number): StatusNarrative {
  const copy = COPY_BY_CODE[project.code] ?? COPY[project.stage] ?? STAGE_COPY_REST[project.stage] ?? COPY.install!
  return {
    summary: copy.summary[k],
    completed: [...copy.completed[k]],
    lookingAhead: [...copy.ahead[k]],
    risks: [...copy.risks[k]],
    needFromClient: [...copy.need[k]],
  }
}
