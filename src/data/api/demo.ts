import { todayISO } from '@/lib/dates'
import { latency, read } from '../store'
import type { DemoDatabase, Id, ISODate } from '../types'
import { isClosed, issueNumber } from './issues'
import { computeWeekLoad, timeOffFor, weeksBetween } from './scheduling'
import { shipmentLateness } from './shipping'
import { projectRefOf } from '@/lib/projectRef'

/**
 * The pitch: roadmap content for /about and the three moments the demo script
 * leans on. The story is read live from the data, so if someone fixes the late
 * shipment during a demo, the roadmap page says so instead of lying.
 */

// ---------- Roadmap ----------

/** live: clickable in this demo (to, when set, is where). it: built, waits on IT approval for real data. planned: later phase. */
export type RoadmapStatus = 'live' | 'it' | 'planned'

export interface RoadmapItem {
  label: string
  status: RoadmapStatus
  /** Where to click in the demo, when live */
  to?: string
}

export interface RoadmapPhase {
  number: number
  name: string
  summary: string
  items: RoadmapItem[]
}

export interface Integration {
  name: string
  today: string
  withApproval: string
}

export const ROADMAP: RoadmapPhase[] = [
  {
    number: 1,
    name: 'Issue tracker',
    summary: 'Replace the Excel tracker. Every change notifies the right people on its own.',
    items: [
      { label: 'Log an issue from a phone with photos', status: 'live', to: '/issues' },
      { label: 'List, board and filters across every project', status: 'live', to: '/issues' },
      { label: 'Issue detail with updates, @mentions and full history', status: 'live', to: '/issues' },
      { label: 'Teams and email alerts on create, assign, update and close', status: 'live', to: '/outbox' },
      { label: 'Meeting agenda view, export to PDF and Excel', status: 'live', to: '/projects/p-p-1042/meeting' },
      { label: 'Import an existing Excel tracker', status: 'live', to: '/projects/p-p-1042/issues' },
      { label: 'Search everything with Ctrl K', status: 'live' },
      { label: 'Daily reminders, past due escalation and a weekly digest', status: 'live', to: '/notifications' },
      { label: 'Sign in with your Diversified Microsoft account', status: 'it' },
    ],
  },
  {
    number: 2,
    name: 'People and field',
    summary: 'A live team schedule that replaces the engineering Smartsheet, then checklists and punch in the field.',
    items: [
      { label: 'Team schedule by sprint and team, with PTO, holidays and live utilization', status: 'live', to: '/schedule' },
      { label: 'Project teams by role: PMs, onsite leads and installers over time', status: 'live', to: '/schedule/teams' },
      { label: 'Drag to book, capacity heat map and find who is free', status: 'live', to: '/schedule/capacity' },
      { label: 'Booking requests from PMs, approved by the director', status: 'live', to: '/schedule/requests' },
      { label: 'Punch walk mode and punch report', status: 'live', to: '/projects/p-p-1042/punch' },
      { label: 'Daily site logs from a phone: crew hours, work by room, delays, deliveries and sign off', status: 'live', to: '/projects/p-p-1042/logs' },
      { label: 'DPC commissioning checklists by discipline, a problem goes to the punch list', status: 'live', to: '/projects/p-p-1057/checklists' },
      { label: 'Install on a phone home screen, dark mode for the field', status: 'live' },
      { label: 'Log issues with no signal, sync when back online', status: 'planned' },
    ],
  },
  {
    number: 3,
    name: 'Project hub',
    summary: 'One page per project: documents, revisions, POs and shipping in one place.',
    items: [
      { label: 'Project overview with D365 dates and numbers', status: 'live', to: '/projects/p-p-1042' },
      { label: 'Drawing, BOM, CO and submittal revisions with BOM compare', status: 'live', to: '/projects/p-p-1042/documents' },
      { label: 'Forward a ship notice email, get a tracked shipment', status: 'live', to: '/shipping' },
      { label: 'Receive gear by room in the field', status: 'live', to: '/projects/p-p-1042/shipping' },
      { label: 'Files read and written in the project SharePoint site', status: 'it' },
    ],
  },
  {
    number: 4,
    name: 'Full lifecycle',
    summary: 'Sales handoff to closeout, D365 data, leadership dashboards and a client login.',
    items: [
      { label: 'Leadership dashboard across all projects', status: 'live', to: '/dashboard' },
      { label: 'Client portal: progress, decisions, site photos, training, service and messages', status: 'live' },
      { label: 'Invite only access for clients and contractors, email code sign in', status: 'live' },
      { label: 'Live D365 projects, POs and change orders', status: 'it' },
      { label: 'Sales handoff and closeout packages', status: 'planned' },
    ],
  },
  {
    number: 5,
    name: 'AI help',
    summary: 'Less typing for everyone.',
    items: [
      { label: 'Write an issue from a photo', status: 'planned' },
      { label: 'Summarize a project before a meeting', status: 'planned' },
      { label: 'Draft the weekly client update', status: 'planned' },
    ],
  },
]

export const INTEGRATIONS: Integration[] = [
  { name: 'Microsoft sign in', today: 'Pick a person on the sign in screen', withApproval: 'Your normal Diversified account, no new password' },
  { name: 'Teams', today: 'Messages queue in Email and Teams so you can see them', withApproval: 'Posted to the person and the project channel' },
  { name: 'Outlook email', today: 'Emails queue in Email and Teams', withApproval: 'Sent from a Diversified mailbox' },
  { name: 'SharePoint', today: 'Realistic file links and versions', withApproval: 'The project DPC site, read and written in place' },
  { name: 'D365', today: 'Projects, POs and COs from demo data', withApproval: 'Synced from D365 every hour' },
  { name: 'Carrier tracking', today: 'Realistic tracking events', withApproval: 'Live UPS, FedEx and freight status' },
]

export interface RoadmapSummary {
  live: number
  it: number
  planned: number
}

export function summarizeRoadmap(phases: RoadmapPhase[] = ROADMAP): RoadmapSummary {
  const all = phases.flatMap((p) => p.items)
  return {
    live: all.filter((i) => i.status === 'live').length,
    it: all.filter((i) => i.status === 'it').length,
    planned: all.filter((i) => i.status === 'planned').length,
  }
}

export async function getRoadmap() {
  await latency()
  return { phases: ROADMAP, integrations: INTEGRATIONS, summary: summarizeRoadmap() }
}

// ---------- Demo story ----------

export const STORY_PROJECT_ID = 'p-p-1042'

export interface StoryBeat {
  key: 'late-shipment' | 'overbooked' | 'superseded-drawing'
  title: string
  detail: string
  to: string
  /** False once someone has dealt with it during the demo */
  active: boolean
}

/** Shipments on Grace Fellowship that will miss their needed by date, worst first. */
export function findLateShipments(db: DemoDatabase, projectId: Id = STORY_PROJECT_ID, today: ISODate = todayISO()) {
  return db.purchaseOrders
    .filter((po) => po.projectId === projectId)
    .flatMap((po) =>
      db.shipments.filter((s) => s.poId === po.id).map((s) => ({ shipment: s, po, lateness: shipmentLateness(s, po.neededBy, today) })),
    )
    .filter((x) => x.lateness.late)
    .sort((a, b) => b.lateness.daysLate - a.lateness.daysLate)
}

/** The first sprint that starts after today. */
export function nextSprint(db: DemoDatabase, today: ISODate = todayISO()) {
  return [...db.sprints].sort((a, b) => a.start.localeCompare(b.start)).find((s) => s.start > today) ?? null
}

/** People booked over 100 percent in some week of the next sprint, most loaded first. */
export function findOverbookedNextSprint(db: DemoDatabase, today: ISODate = todayISO()) {
  const sprint = nextSprint(db, today)
  if (!sprint) return { sprint, people: [] }
  const weeks = weeksBetween(sprint)
  const people = db.users
    .map((u) => {
      const mine = db.assignments.filter((a) => a.userId === u.id)
      if (!mine.length) return null
      const off = timeOffFor(u, db.timeOff)
      const peak = weeks.map((w) => computeWeekLoad(u, w, mine, off)).sort((a, b) => b.loadPct - a.loadPct)[0]
      return peak && peak.loadPct > 100 ? { user: u, load: peak } : null
    })
    .filter((x) => x !== null)
    .sort((a, b) => b.load.loadPct - a.load.loadPct)
  return { sprint, people }
}

/** Open issues logged against a drawing revision that has since been superseded. */
export function findIssuesOnSupersededDrawings(db: DemoDatabase, projectId: Id = STORY_PROJECT_ID) {
  return db.issues
    .filter((i) => i.projectId === projectId && !isClosed(i.status) && i.documentRevisionId)
    .map((issue) => {
      const revision = db.revisions.find((r) => r.id === issue.documentRevisionId)
      const document = revision && db.documents.find((d) => d.id === revision.documentId)
      return revision && document ? { issue, revision, document } : null
    })
    .filter((x) => x !== null)
    .filter((x) => x.revision.status === 'superseded' && x.document.type === 'Drawing Set')
}

export function buildDemoStory(db: DemoDatabase, today: ISODate = todayISO()): StoryBeat[] {
  const project = db.projects.find((p) => p.id === STORY_PROJECT_ID)
  const name = project?.name ?? 'Grace Fellowship'

  const late = findLateShipments(db, STORY_PROJECT_ID, today)[0]
  const over = findOverbookedNextSprint(db, today)
  const busiest = over.people[0]
  const drawing = findIssuesOnSupersededDrawings(db)[0]

  return [
    {
      key: 'late-shipment',
      title: 'A late shipment',
      detail: late
        ? `${late.po.number} from ${late.po.vendor} for ${name} lands ${late.lateness.daysLate || 'some'} days after it is needed.`
        : `Every ${name} shipment is on time now.`,
      to: `/projects/${projectRefOf(STORY_PROJECT_ID)}/shipping`,
      active: !!late,
    },
    {
      key: 'overbooked',
      title: 'An over booked engineer',
      detail: busiest
        ? `${busiest.user.name} is booked at ${busiest.load.loadPct}% in sprint ${over.sprint!.number}.`
        : 'Nobody is over booked next sprint.',
      to: '/schedule/capacity',
      active: !!busiest,
    },
    {
      key: 'superseded-drawing',
      title: 'An issue on a superseded drawing',
      detail: drawing
        ? `${issueNumber(drawing.issue.seq)} is still open against ${drawing.document.number} ${drawing.revision.label}, which has been replaced.`
        : 'No open issues point at an old drawing.',
      to: drawing ? `/projects/${projectRefOf(STORY_PROJECT_ID)}/issues/${drawing.issue.id}` : `/projects/${projectRefOf(STORY_PROJECT_ID)}/documents`,
      active: !!drawing,
    },
  ]
}

export async function getDemoStory(): Promise<StoryBeat[]> {
  await latency()
  return buildDemoStory(read())
}
