import { daysPast, now, shiftISO, todayISO } from '@/lib/dates'
import { latency, read } from '../store'
import type {
  ActivityEntry,
  Contact,
  DemoDatabase,
  Id,
  Issue,
  IssuePriority,
  IssueStatus,
  Organization,
  Project,
  ProjectRole,
  ProjectStage,
  User,
} from '../types'
import { ISSUE_STATUSES } from '../types'
import { isClosed, issueNumber } from './issues'

/**
 * Everything the project overview screen shows, computed in the api layer so a
 * Supabase view (or a few views) can replace it later without touching the UI.
 */
export interface ProjectOverview {
  project: Project
  client: Organization
  pm: User | null
  stageIndex: number
  keyDates: KeyDate[]
  stats: OverviewStats
  statusCounts: { status: IssueStatus; count: number }[]
  topPastDue: PastDueItem[]
  team: TeamMember[]
  contacts: Contact[]
  recentActivity: ActivityItem[]
  d365: D365SyncInfo
  sharePoint: SharePointFolderSummary
  shipping: ShippingSlot
  documents: DocumentsSlot
}

export interface KeyDate {
  key: 'start' | 'install' | 'substantialCompletion'
  label: string
  date: string
  /** Positive when the date is ahead, negative when it has passed, 0 today. */
  daysToGo: number
}

export interface OverviewStats {
  open: number
  pastDue: number
  /** Open issues at Critical priority */
  critical: number
  /** Issues closed in the last 7 days, today included */
  closedThisWeek: number
  total: number
}

export interface PastDueItem {
  id: Id
  number: string
  title: string
  priority: IssuePriority
  status: IssueStatus
  dueDate: string
  daysPastDue: number
  assignee: User | null
}

export interface TeamMember {
  user: User
  role: ProjectRole
}

export interface ActivityItem {
  id: Id
  at: string
  actor: User | null
  /** Plain sentence, e.g. "closed T-0004 Rack 2 door will not close" */
  summary: string
  issueId: Id | null
  issueNumber: string | null
  issueTitle: string | null
  kind: 'created' | 'status' | 'updated' | 'commented'
}

export interface D365SyncInfo {
  projectNumber: string
  client: string
  site: string
  region: string
  lastSyncedAt: string
}

export interface SharePointFile {
  name: string
  modifiedAt: string
  modifiedBy: string
}

export interface SharePointFolder {
  name: 'Drawings' | 'Submittals' | 'As Builts'
  files: SharePointFile[]
}

export interface SharePointFolderSummary {
  url: string
  folders: SharePointFolder[]
}

export interface ShippingSlot {
  purchaseOrders: number
  open: number
  delayed: number
  received: number
  nextEta: string | null
}

export interface DocumentsSlot {
  total: number
  current: number
  unsignedChangeOrders: number
}

/** Display order for the team list: PM first, client and viewers last. */
const ROLE_ORDER: ProjectRole[] = ['pm', 'de', 'programmer', 'lead', 'installer', 'client', 'viewer']

const STAGE_ORDER: ProjectStage[] = ['handoff', 'engineering', 'procurement', 'install', 'commissioning', 'closeout']

export async function getProjectOverview(projectId: Id): Promise<ProjectOverview | null> {
  await latency()
  const db = read()
  const project = db.projects.find((p) => p.id === projectId)
  if (!project) return null
  return buildOverview(db, project, todayISO())
}

/** Pure calculation, exported for tests. */
export function buildOverview(db: DemoDatabase, project: Project, today: string): ProjectOverview {
  const userById = (id: Id | null | undefined) => (id ? (db.users.find((u) => u.id === id) ?? null) : null)
  const client = db.organizations.find((o) => o.id === project.clientOrgId) ?? { id: project.clientOrgId, name: 'Unknown client', kind: 'client' as const }
  const issues = db.issues.filter((i) => i.projectId === project.id)
  const open = issues.filter((i) => !isClosed(i.status))
  const isPastDue = (i: Issue) => !!i.dueDate && daysPast(i.dueDate, today) > 0
  const weekStart = shiftISO(today, -6)

  const stats: OverviewStats = {
    open: open.length,
    pastDue: open.filter(isPastDue).length,
    critical: open.filter((i) => i.priority === 'Critical').length,
    closedThisWeek: issues.filter((i) => i.status === 'Complete' && i.closedDate && i.closedDate >= weekStart && i.closedDate <= today).length,
    total: issues.length,
  }

  const topPastDue: PastDueItem[] = open
    .filter(isPastDue)
    .map((i) => ({
      id: i.id,
      number: issueNumber(i.seq),
      title: i.title,
      priority: i.priority,
      status: i.status,
      dueDate: i.dueDate!,
      daysPastDue: daysPast(i.dueDate!, today),
      assignee: userById(i.assigneeId),
    }))
    .sort((a, b) => b.daysPastDue - a.daysPastDue || a.number.localeCompare(b.number))
    .slice(0, 5)

  const keyDates: KeyDate[] = [
    { key: 'start', label: 'Project start', date: project.startDate },
    { key: 'install', label: 'Install start', date: project.installDate },
    { key: 'substantialCompletion', label: 'Substantial completion', date: project.substantialCompletion },
  ].map((d) => ({ ...(d as Omit<KeyDate, 'daysToGo'>), daysToGo: 0 - daysPast(d.date, today) }))

  const team: TeamMember[] = db.projectMembers
    .filter((m) => m.projectId === project.id)
    .map((m) => ({ user: userById(m.userId), role: m.role }))
    .filter((m): m is TeamMember => !!m.user)
    .sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || a.user.name.localeCompare(b.user.name))

  const issueIds = new Set(issues.map((i) => i.id))
  const linkedContactIds = new Set(db.issuePeople.filter((p) => p.personKind === 'contact' && issueIds.has(p.issueId)).map((p) => p.personId))
  const contacts = db.contacts
    .filter((c) => c.company === client.name || linkedContactIds.has(c.id))
    .sort((a, b) => Number(b.company === client.name) - Number(a.company === client.name) || a.name.localeCompare(b.name))

  return {
    project,
    client,
    pm: userById(project.pmId),
    stageIndex: STAGE_ORDER.indexOf(project.stage),
    keyDates,
    stats,
    statusCounts: ISSUE_STATUSES.map((status) => ({ status, count: issues.filter((i) => i.status === status).length })),
    topPastDue,
    team,
    contacts,
    recentActivity: recentActivity(db, issues, userById),
    d365: syncFromD365(project, client, db.d365Projects.find((h) => h.projectId === project.id)?.lastSyncedAt),
    sharePoint: listSharePointFolders(db, project),
    shipping: shippingSlot(db, project, today),
    documents: documentsSlot(db, project),
  }
}

function recentActivity(db: DemoDatabase, issues: Issue[], userById: (id: Id) => User | null, limit = 8): ActivityItem[] {
  const byId = new Map(issues.map((i) => [i.id, i]))
  const describe = (a: ActivityEntry, issue: Issue): Pick<ActivityItem, 'summary' | 'kind'> => {
    const ref = issueNumber(issue.seq)
    if (a.action === 'created') return { kind: 'created', summary: `logged ${ref}` }
    if (a.field === 'status') {
      if (a.newValue === 'Complete') return { kind: 'status', summary: `closed ${ref}` }
      if (a.newValue === 'Cancelled') return { kind: 'status', summary: `cancelled ${ref}` }
      return { kind: 'status', summary: `moved ${ref} to ${a.newValue}` }
    }
    if (a.field) return { kind: 'updated', summary: `changed ${a.field} on ${ref}` }
    return { kind: 'updated', summary: `updated ${ref}` }
  }
  const fromActivity: ActivityItem[] = db.activity
    .filter((a) => a.entity === 'issue' && byId.has(a.entityId))
    .map((a) => {
      const issue = byId.get(a.entityId)!
      return { id: a.id, at: a.at, actor: userById(a.actorId), issueId: issue.id, issueNumber: issueNumber(issue.seq), issueTitle: issue.title, ...describe(a, issue) }
    })
  const fromComments: ActivityItem[] = db.comments
    .filter((c) => byId.has(c.issueId))
    .map((c) => {
      const issue = byId.get(c.issueId)!
      return {
        id: c.id,
        at: c.createdAt,
        actor: userById(c.authorId),
        issueId: issue.id,
        issueNumber: issueNumber(issue.seq),
        issueTitle: issue.title,
        kind: 'commented' as const,
        summary: `commented on ${issueNumber(issue.seq)}`,
      }
    })
  // Seed timestamps can land later today than the clock; never show the future.
  const cutoff = now().toISOString()
  return [...fromActivity, ...fromComments]
    .filter((a) => a.at <= cutoff)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, limit)
}

/**
 * Mock of the D365 project record sync. The real version reads the project
 * entity from Dynamics; today it echoes the seeded project and stamps a recent sync.
 */
export function syncFromD365(project: Project, client: Organization, lastSyncedAt?: string): D365SyncInfo {
  const synced = lastSyncedAt ? new Date(lastSyncedAt) : new Date(now().getTime() - 17 * 60 * 1000)
  return {
    projectNumber: project.number,
    client: client.name,
    site: project.siteAddress,
    region: project.region,
    lastSyncedAt: synced.toISOString(),
  }
}

/**
 * Mock of the SharePoint project folder. The real version lists the DPC site's
 * Drawings, Submittals and As Builts libraries through Microsoft Graph.
 */
export function listSharePointFolders(db: DemoDatabase, project: Project): SharePointFolderSummary {
  const docs = db.documents.filter((d) => d.projectId === project.id)
  const name = (id: Id) => db.users.find((u) => u.id === id)?.name ?? 'Unknown'
  const drawings: SharePointFile[] = db.revisions
    .filter((r) => docs.some((d) => d.id === r.documentId && d.type === 'Drawing Set') && r.status !== 'void')
    .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt))
    .map((r) => ({ name: `${project.code}-AV ${r.label}.pdf`, modifiedAt: r.issuedAt, modifiedBy: name(r.issuedById) }))

  const bom = docs.find((d) => d.type === 'BOM')
  const bomRev = db.revisions.find((r) => r.id === bom?.currentRevisionId)
  const parts = [...new Map((bomRev?.bomLines ?? []).map((l) => [l.partNumber, l])).values()]
  const submittals: SharePointFile[] = parts
    .slice(0, 6)
    .map((l) => ({ name: `${l.manufacturer} ${l.partNumber} data sheet.pdf`, modifiedAt: bomRev!.issuedAt, modifiedBy: name(bomRev!.issuedById) }))

  const stage = STAGE_ORDER.indexOf(project.stage)
  const currentDwg = drawings[0]
  const asBuilts: SharePointFile[] =
    stage >= STAGE_ORDER.indexOf('install') && currentDwg
      ? [
          { name: `${project.code}-AV redlines from field.pdf`, modifiedAt: currentDwg.modifiedAt, modifiedBy: currentDwg.modifiedBy },
          ...(stage >= STAGE_ORDER.indexOf('commissioning')
            ? [{ name: `${project.code}-AV As Built draft.pdf`, modifiedAt: currentDwg.modifiedAt, modifiedBy: currentDwg.modifiedBy }]
            : []),
        ]
      : []

  return {
    url: project.sharePointUrl,
    folders: [
      { name: 'Drawings', files: drawings },
      { name: 'Submittals', files: submittals },
      { name: 'As Builts', files: asBuilts },
    ],
  }
}

function shippingSlot(db: DemoDatabase, project: Project, today: string): ShippingSlot {
  const pos = db.purchaseOrders.filter((p) => p.projectId === project.id)
  const poIds = new Set(pos.map((p) => p.id))
  const shipments = db.shipments.filter((s) => poIds.has(s.poId))
  const pending = shipments.filter((s) => s.status !== 'Delivered' && s.status !== 'Received')
  const etas = pending.map((s) => s.eta).filter((d): d is string => !!d && d >= today).sort()
  return {
    purchaseOrders: pos.length,
    open: pending.length,
    delayed: pending.filter((s) => s.status === 'Delayed').length,
    received: shipments.filter((s) => s.status === 'Received').length,
    nextEta: etas[0] ?? null,
  }
}

function documentsSlot(db: DemoDatabase, project: Project): DocumentsSlot {
  const docs = db.documents.filter((d) => d.projectId === project.id)
  const current = docs.filter((d) => d.currentRevisionId)
  const unsigned = docs.filter((d) => d.type === 'Change Order' && db.revisions.find((r) => r.id === d.currentRevisionId)?.purpose !== 'Signed')
  return { total: docs.length, current: current.length, unsignedChangeOrders: unsigned.length }
}
