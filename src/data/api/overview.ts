import { daysPast, now, shiftISO, todayISO } from '@/lib/dates'
import { dpcFolderUrl, dpcPath, findDpcFolder, issuedSetFileName, redlineFileName } from '@/lib/dpcFolders'
import { latency, read } from '../store'
import type {
  ActivityEntry,
  Contact,
  DemoDatabase,
  DocumentRevision,
  Id,
  Issue,
  IssuePriority,
  IssueStatus,
  Organization,
  Project,
  ProjectDocument,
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
/** A CO document still waiting on a signature: a live draft, not a signed or voided one */
const isUnsignedCo = (r: { purpose: string; status: string } | undefined) => !!r && r.purpose !== 'Signed' && r.status !== 'void'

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
  /** Div team and key people, one row per person, plus client side contacts */
  people: ProjectPeople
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
  /** Engineer of record */
  eor?: boolean
}

/** A role someone plays on the project. Team roles come from project members, key roles from the project record (D365). */
export type PersonRole = ProjectRole | 'leadership' | 'techOps' | 'accountExec' | 'coordinator'

export const PERSON_ROLE_LABEL: Record<PersonRole, string> = {
  leadership: 'Leadership',
  accountExec: 'Account executive',
  pm: 'Project manager',
  coordinator: 'Coordinator',
  pc: 'Project coordinator',
  techOps: 'Technical operations',
  de: 'Design engineer',
  programmer: 'Programmer',
  lead: 'Install lead',
  installer: 'Installer',
  viewer: 'Viewer',
  client: 'Client',
  contractor: 'Contractor',
}

const PERSON_ROLE_ORDER: PersonRole[] = ['pm', 'accountExec', 'coordinator', 'pc', 'de', 'programmer', 'lead', 'installer', 'leadership', 'techOps', 'viewer']

export interface ProjectPerson {
  user: User
  /** Every role this person has here, most important first. A person shows once. */
  roles: PersonRole[]
}

export interface ClientContactPerson {
  id: Id
  name: string
  role: string
  company: string
  email: string
  phone: string | null
  /** Has a client portal login */
  portal: boolean
}

export interface ProjectPeople {
  team: ProjectPerson[]
  clientContacts: ClientContactPerson[]
}

/**
 * Everyone on the project in two lists: the Div team and key people (members
 * plus the account exec, coordinator, leadership and tech ops from the project
 * record), merged so each person appears once with all their roles; and the
 * client side (portal users and outside contacts: owner rep, GC, facilities).
 */
export function buildProjectPeople(db: DemoDatabase, project: Project, contacts: Contact[]): ProjectPeople {
  const byUser = new Map<Id, Set<PersonRole>>()
  const add = (userId: Id | null | undefined, role: PersonRole) => {
    if (!userId || !db.users.some((u) => u.id === userId)) return
    if (!byUser.has(userId)) byUser.set(userId, new Set())
    byUser.get(userId)!.add(role)
  }
  const clientUsers: User[] = []
  db.projectMembers
    .filter((m) => m.projectId === project.id)
    .forEach((m) => {
      if (m.role === 'client' || m.role === 'contractor') {
        const u = db.users.find((x) => x.id === m.userId)
        if (u) clientUsers.push(u)
      } else add(m.userId, m.role)
    })
  add(project.accountExecId, 'accountExec')
  add(project.coordinatorId, 'coordinator')
  add(project.leadershipId, 'leadership')
  add(project.techOpsId, 'techOps')

  const rank = (r: PersonRole) => PERSON_ROLE_ORDER.indexOf(r)
  const team = [...byUser.entries()]
    .map(([userId, roles]) => {
      const sorted = [...roles].sort((a, b) => rank(a) - rank(b))
      // Viewer means "can see the project". Drop it when the person has a real role.
      return { user: db.users.find((u) => u.id === userId)!, roles: sorted.length > 1 ? sorted.filter((r) => r !== 'viewer') : sorted }
    })
    .sort((a, b) => rank(a.roles[0]) - rank(b.roles[0]) || a.user.name.localeCompare(b.user.name))

  const orgName = (orgId: Id) => db.organizations.find((o) => o.id === orgId)?.name ?? ''
  const clientContacts: ClientContactPerson[] = [
    ...clientUsers.map((u) => ({ id: u.id, name: u.name, role: u.title, company: orgName(u.orgId), email: u.email, phone: u.phone ?? null, portal: true })),
    ...contacts
      .filter((c) => !clientUsers.some((u) => u.email.toLowerCase() === c.email.toLowerCase() || u.name === c.name))
      .map((c) => ({ id: c.id, name: c.name, role: c.role, company: c.company, email: c.email, phone: null, portal: false })),
  ]
  return { team, clientContacts }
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
  /** DPC folder name, for example 4200-IFC */
  name: string
  /** Plain label, for example Issued for construction */
  label: string
  /** Path inside the Project library */
  path: string
  url: string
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
const ROLE_ORDER: ProjectRole[] = ['pm', 'pc', 'de', 'programmer', 'lead', 'installer', 'client', 'contractor', 'viewer']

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
    .map((m) => ({ user: userById(m.userId), role: m.role, ...(m.eor ? { eor: true } : {}) }))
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
    people: buildProjectPeople(db, project, contacts),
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
    if (a.action === 'restored') return { kind: 'updated', summary: `restored ${ref}` }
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
 * Mock of the project SharePoint site. The real version lists these DPC folders in the
 * site's Project library through Microsoft Graph (see docs/sharepoint-folders.md).
 * File names follow the DPC naming rules.
 */
export function listSharePointFolders(db: DemoDatabase, project: Project): SharePointFolderSummary {
  const docs = db.documents.filter((d) => d.projectId === project.id)
  const name = (id: Id) => db.users.find((u) => u.id === id)?.name ?? 'Unknown'
  const revsOf = (type: ProjectDocument['type']) =>
    db.revisions
      .filter((r) => docs.some((d) => d.id === r.documentId && d.type === type) && r.status !== 'void')
      .sort((a, b) => a.issuedAt.localeCompare(b.issuedAt))
  const file = (fileName: string, r: DocumentRevision): SharePointFile => ({ name: fileName, modifiedAt: r.issuedAt, modifiedBy: name(r.issuedById) })
  const newestFirst = (files: SharePointFile[]) => files.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt))

  const drawingRevs = revsOf('Drawing Set')
  const ifcRevs = drawingRevs.filter((r) => r.purpose === 'IFC')
  // Only the current IFC set sits in 4200-IFC. Older issues are in 4290-Archive.
  const currentIfc = ifcRevs.at(-1)
  const ifc = currentIfc ? [file(issuedSetFileName(project.number, project.name, 'IFC', ifcRevs.length - 1 || undefined), currentIfc)] : []

  const submittals = newestFirst([
    ...drawingRevs.filter((r) => r.purpose === 'For Review').map((r) => file(issuedSetFileName(project.number, project.name, r.label), r)),
    ...docs
      .filter((d) => d.type === 'Submittal')
      .flatMap((d) => revsOf('Submittal').filter((r) => r.documentId === d.id && r.status === 'current').map((r) => file(`${d.number} ${d.title} ${r.label}.pdf`, r))),
  ])

  const changeOrders = newestFirst(
    docs
      .filter((d) => d.type === 'Change Order')
      .flatMap((d) => {
        const r = db.revisions.find((x) => x.id === d.currentRevisionId)
        return r ? [file(`${d.number} ${d.title}${r.purpose === 'Signed' ? ' - signed' : ''}.pdf`, r)] : []
      }),
  )

  const stage = STAGE_ORDER.indexOf(project.stage)
  const redlines = stage >= STAGE_ORDER.indexOf('install') && currentIfc ? [file(redlineFileName(project.number, currentIfc.issuedAt.slice(0, 10)), currentIfc)] : []
  const asBuilts =
    stage >= STAGE_ORDER.indexOf('commissioning') && currentIfc ? [file(issuedSetFileName(project.number, project.name, 'As Built DRAFT'), currentIfc)] : []

  const folder = (code: string, label: string, files: SharePointFile[]): SharePointFolder => ({
    name: findDpcFolder(code)!.name,
    label,
    path: dpcPath(code),
    url: dpcFolderUrl(project.sharePointUrl, code),
    files,
  })

  return {
    url: project.sharePointUrl,
    folders: [
      folder('4200', 'Issued for construction', ifc),
      folder('4100', 'Submittals', submittals),
      folder('1600', 'Change orders', changeOrders),
      folder('2250', 'Field redlines', redlines),
      folder('4310', 'As Built drawings', asBuilts),
    ],
  }
}

function shippingSlot(db: DemoDatabase, project: Project, today: string): ShippingSlot {
  const pos = db.purchaseOrders.filter((p) => p.projectId === project.id)
  const poIds = new Set(pos.map((p) => p.id))
  const shipments = db.shipments.filter((s) => (s.poId ? poIds.has(s.poId) : s.projectId === project.id))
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
  const unsigned = docs.filter((d) => d.type === 'Change Order' && isUnsignedCo(db.revisions.find((r) => r.id === d.currentRevisionId)))
  return { total: docs.length, current: current.length, unsignedChangeOrders: unsigned.length }
}
