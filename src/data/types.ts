/**
 * Domain model. Mirrors the plan's data model sketch so the Supabase schema
 * (supabase/migrations) and the demo store share one shape.
 * Ids are strings. Dates are ISO strings (date only: YYYY-MM-DD, timestamps: full ISO).
 */

export type Id = string
export type ISODate = string
export type ISODateTime = string

// ---------- People and orgs ----------

export type OrgKind = 'diversified' | 'client' | 'subcontractor'
export interface Organization {
  id: Id
  name: string
  kind: OrgKind
}

export type Region = 'Faith & Performance' | 'Media & Entertainment' | 'Corporate' | 'GCC India'
export type AppRole = 'admin' | 'member'

export interface User {
  id: Id
  name: string
  email: string
  title: string
  region: Region
  orgId: Id
  appRole: AppRole
  /** Home holiday calendar for scheduling */
  holidaySet: 'US' | 'IN'
  skills: WorkType[]
  avatarColor: string
  /** Engineering team on the schedule. Unset for people who are not on one (PMs, installers). */
  teamId?: Id | null
  /** Department or group (Engineers, Project Managers ...), a company list admins keep. Grants nothing. */
  departmentId?: Id | null
  /** Division (Sports, Media, Faith and Performance ...), the level above departments. Admin set. Grants nothing. */
  divisionId?: Id | null
  /** Work phone, shown on status reports and contact cards */
  phone?: string
  /** Where they work from, as Teams shows it (US-TN-virtual, US-GA-Atlanta). Admin set. */
  location?: string
  /** Beta: added for the schedule by an admin and cannot sign in until an admin turns it on */
  signInOff?: boolean
  /** Left the company. Kept for history; hidden from pickers, teams and the schedule. */
  deactivated?: boolean
  /** Demo only: which issue emails they get. The beta keeps this in notification_prefs. */
  emailPrefs?: { email: Record<string, boolean> }
  /**
   * Profile photo. On the beta with Supabase, a file in the private avatars bucket at
   * "{user id}/{file}.jpg"; in the demo and local beta, a small JPEG data URL.
   */
  photoPath?: string | null
}

/** Outside people with no login yet: owner rep, GC PM, facilities. */
export interface Contact {
  id: Id
  name: string
  email: string
  company: string
  role: string
  /** Created from a name an import could not match. Someone should confirm who this is. */
  needsReview?: boolean
}

/** client: the owner's people. contractor: an invited outside firm (low voltage sub, electrician, GC). Both use the portal. */
/** pc: project coordinator. */
export type ProjectRole = 'pm' | 'pc' | 'de' | 'lead' | 'installer' | 'programmer' | 'viewer' | 'client' | 'contractor'

export interface ProjectMember {
  projectId: Id
  userId: Id
  role: ProjectRole
  /** Engineer of record: the one DE who owns the design. At most one per project. */
  eor?: boolean
  /** How they joined: by hand (unset), a D365 import, or older auto adds (schedule, issue) that no longer happen */
  source?: string
  /** Expected first and last day on the job. Unset means the role's default span from the project dates. */
  start?: ISODate
  end?: ISODate
}

// ---------- Projects ----------

export type ProjectStage =
  | 'handoff'
  | 'engineering'
  | 'procurement'
  | 'install'
  | 'commissioning'
  | 'closeout'

export interface Project {
  id: Id
  /** D365 Project ID, e.g. HOWATLAN-0021142: team prefix, a dash, then a 7 digit number. See D365ProjectHeader. */
  number: string
  /**
   * What people see as the project's number in issue refs, titles and lists.
   * Equals the D365 Project ID (HOWATLAN-0021142). Never show `key`.
   */
  code: string
  /** Internal short key the demo seed was built on (P-1042). Ids derive from it. Hidden. */
  key?: string
  name: string
  clientOrgId: Id
  siteAddress: string
  region: Region
  stage: ProjectStage
  startDate: ISODate
  installDate: ISODate
  substantialCompletion: ISODate
  pmId: Id
  /** Mock SharePoint folder URL */
  sharePointUrl: string
  color: string
  /** Key people named on the status report. Set from D365 later. */
  accountExecId?: Id | null
  coordinatorId?: Id | null
  /** Business unit leadership, e.g. the region VP */
  leadershipId?: Id | null
  techOpsId?: Id | null
  /** Original signed contract value in USD, before change orders (D365) */
  contractValue?: number
  contractExecutedDate?: ISODate | null
  /** Header fields from the last D365 Projects export an admin imported. Read only: D365 is the source of truth. */
  d365?: ProjectD365Info
}

/**
 * What the hub keeps from a D365 Projects list export (Projects > All projects > Export to
 * Excel). Contract values are left out on purpose: they stay in D365.
 */
export interface ProjectD365Info {
  /** D365 Project Status, e.g. Integration */
  status: string | null
  /** D365 Project stage (accounting), e.g. In process */
  stage: string | null
  projectType: string | null
  legalEntity: string | null
  contractId: string | null
  customerName: string | null
  salesEngineer: string | null
  coordinator: string | null
  programManager: string | null
  /** D365 Project manager, put on the team as PM. Only when the export has that column. */
  projectManager?: string | null
  /** D365 Design engineer, read as the engineer of record. Only when the export has that column. */
  designEngineer?: string | null
  actualStart: ISODate | null
  actualEnd: ISODate | null
  /** When an admin last imported this project from an export */
  importedAt: ISODateTime
}

export interface Location {
  id: Id
  projectId: Id
  building: string
  floor: string
  room: string
}

// ---------- Lookups ----------

export type LookupListName = 'activityArea' | 'system' | 'reason'
/** Departments are a company wide list kept with the pick lists, but people use them, not issues */
export type LookupStoreList = LookupListName | 'department' | 'division'
export interface LookupValue {
  id: Id
  list: LookupStoreList
  value: string
  sortOrder: number
  /** null means company wide */
  projectId: Id | null
  /** Hidden values stay on existing issues but are not offered for new ones */
  hidden?: boolean
  /** Departments only: its people always show on the engineering team schedule (scheduleMode 'always') */
  onSchedule?: boolean
  /** Departments only: always on the team schedule, only when booked, or never. Falls back to onSchedule. */
  scheduleMode?: 'always' | 'booked' | 'off'
  /** Departments only: its people show on the schedule's Project teams tab (PMs, PCs) */
  projectTeams?: boolean
  /** Divisions only: D365 business unit codes (HOW, SLE, MaE) whose projects belong to it */
  units?: string[]
}

// ---------- Issues (Phase 1) ----------

export const ISSUE_STATUSES = [
  'Not Started',
  'In Progress',
  'Waiting on Info',
  'On Hold',
  'Complete',
  'Cancelled',
] as const
export type IssueStatus = (typeof ISSUE_STATUSES)[number]

export const ISSUE_PRIORITIES = ['Critical', 'High', 'Medium', 'Low'] as const
export type IssuePriority = (typeof ISSUE_PRIORITIES)[number]

export interface Issue {
  id: Id
  projectId: Id
  /** Permanent per project sequence. Display as T-0001 */
  seq: number
  title: string
  description: string
  activityArea: string
  system: string
  reason: string
  locationId: Id | null
  priority: IssuePriority
  status: IssueStatus
  startDate: ISODate | null
  dueDate: ISODate | null
  /** Set automatically when status moves to Complete or Cancelled */
  closedDate: ISODate | null
  nextStep: string
  ownerPmId: Id
  assigneeId: Id | null
  meetingAgenda: boolean
  clientVisible: boolean
  tags: string[]
  /** Linked document revision the issue was found on, if any */
  documentRevisionId: Id | null
  blockedByIssueIds: Id[]
  /** Set when the issue was logged from a failed checklist line */
  checklistSource?: { checklistId: Id; itemId: Id } | null
  createdAt: ISODateTime
  createdById: Id
  updatedAt: ISODateTime
  updatedById: Id
}

export type IssuePersonRole = 'responsible' | 'consulted' | 'informComplete' | 'watcher'
export interface IssuePerson {
  issueId: Id
  /** A user id or a contact id */
  personId: Id
  personKind: 'user' | 'contact'
  role: IssuePersonRole
}

export interface IssueComment {
  id: Id
  issueId: Id
  authorId: Id
  body: string
  mentionIds: Id[]
  createdAt: ISODateTime
  /** Shown in the client portal. Internal notes leave this unset. */
  clientVisible?: boolean
  /** Set on a reply: the top level update it answers. Replies never nest deeper. */
  parentId?: Id
}

export interface ActivityEntry {
  id: Id
  entity: 'issue' | 'assignment' | 'document' | 'shipment' | 'checklist' | 'drawings' | 'milestone' | 'statusReport' | 'viewScope' | 'timeOff' | 'timesheet' | 'rfi' | 'submittal' | 'risk' | 'minutes' | 'expense' | 'conversion' | 'service' | 'changeOrder' | 'siteLog' | 'scheduleTask' | 'generatedDocument' | 'purchaseOrder' | 'invite' | 'closeout'
  entityId: Id
  projectId: Id | null
  actorId: Id
  /** 'created' | 'updated' | 'commented' | 'closed' etc. */
  action: string
  field?: string
  oldValue?: string | null
  newValue?: string | null
  at: ISODateTime
}

/** An issue moved to Deleted issues. It keeps its number until it is deleted for good. */
export interface DeletedIssue {
  issue: Issue
  deletedAt: ISODateTime
  deletedById: Id
  people: IssuePerson[]
  comments: IssueComment[]
  attachments: Attachment[]
}

export interface Attachment {
  id: Id
  issueId: Id
  name: string
  kind: 'photo' | 'file'
  /** data: URL or public path in the demo. On the beta a blob: URL filled in when listed. */
  url: string
  /** Beta: where the photo is in Supabase Storage, {project}/{issue}/{id}.jpg (set by the server) */
  path?: string
  uploadedById: Id
  uploadedAt: ISODateTime
}

// ---------- Notifications ----------

export type NotificationEvent =
  | 'issue.created'
  | 'issue.assigned'
  | 'issue.changed'
  | 'issue.commented'
  | 'issue.mentioned'
  | 'issue.replied'
  | 'issue.closed'
  | 'issue.dueSoon'
  | 'issue.pastDue'
  | 'assignment.booked'
  | 'assignment.changed'
  | 'assignment.removed'
  | 'document.revised'
  | 'shipment.late'
  | 'shipment.delivered'
  | 'meeting.digest'
  | 'request.created'
  | 'request.approved'
  | 'request.declined'
  | 'timeOff.added'
  | 'schedule.summary'
  | 'checklist.failed'
  | 'checklist.signedOff'
  | 'client.approvalRequested'
  | 'client.approved'
  | 'client.rejected'
  | 'client.commented'
  | 'portal.invited'
  | 'portal.inviteAccepted'
  | 'portal.inviteRequested'
  | 'feature.status'
  | 'feature.commented'
  | 'portal.message'
  | 'portal.serviceRequested'
  | 'project.converted'
  | 'project.roleAssigned'
  | 'statusReport.published'
  | 'schedule.slipped'
  | 'siteLog.submitted'
  | 'rfi.sent'
  | 'rfi.answered'
  | 'rfi.closed'
  | 'submittal.submitted'
  | 'submittal.returned'
  | 'risk.assigned'
  | 'minutes.published'
  | 'expense.submitted'
  | 'expense.approved'
  | 'expense.rejected'
  | 'client.weeklyUpdate'
  | 'service.handoff'
  | 'service.ticket'
  | 'timesheet.submitted'
  | 'timesheet.approved'
  | 'timesheet.returned'
  | 'timesheet.reminder'
  | 'drawings.phase'
  | 'changeOrder.submitted'
  | 'changeOrder.approved'
  | 'changeOrder.rejected'
  | 'changeOrder.sent'
  | 'changeOrder.signed'
  | 'changeOrder.declined'
  | 'closeout.signoffRequested'
  | 'closeout.signed'
  | 'closeout.closed'

export type NotificationChannel = 'inApp' | 'email' | 'teams'
export type NotificationFrequency = 'instant' | 'daily' | 'off'

export interface Notification {
  id: Id
  userId: Id
  event: NotificationEvent
  title: string
  body: string
  /** What someone wrote (a mention, reply or update), or the dates of a booking. Beta only. */
  detail?: string
  /** The project it is about, as people say it. Beta only. */
  context?: string
  /** In app route, e.g. /projects/p1/tasks/i9 */
  link: string
  projectId: Id | null
  read: boolean
  createdAt: ISODateTime
}

/** Mock outbound email and Teams posts. The demo shows these in an Outbox page. */
export interface OutboxMessage {
  id: Id
  channel: 'email' | 'teams'
  to: string[]
  subject: string
  body: string
  link: string
  event: NotificationEvent
  createdAt: ISODateTime
  /** Set on a digest: the notices or agenda items it rolls up */
  digestItems?: { title: string; link: string; meta?: string }[]
  /** Which digest this is. Missing on a digest means the daily one. */
  digestKind?: 'daily' | 'meeting'
}

/**
 * One run of the overnight reminder job (Supabase cron plus an Edge Function
 * later). sentKeys records every reminder and digest it sent, so a rerun on the
 * same day never sends the same thing twice.
 */
export interface JobRun {
  id: Id
  job: 'daily'
  /** The day the job ran for */
  date: ISODate
  ranAt: ISODateTime
  trigger: 'auto' | 'manual'
  /** Who pressed the button, for a manual run */
  ranById: Id | null
  summary: { dueSoon: number; pastDue: number; dailyDigests: number; meetingDigests: number }
  sentKeys: string[]
}

export interface NotificationPref {
  userId: Id
  channel: NotificationChannel
  frequency: NotificationFrequency
}

// ---------- People scheduling (Phase 2) ----------

/**
 * Engineering work types, as the FP Engineering Schedule names them. A task
 * reads "Project - work type", for example "Harbor Point - CD DI".
 * CD is the control and signal design set, FP the floor plan and power set.
 */
export const WORK_TYPES = [
  'CD DI',
  'FP DI',
  'CD IFC',
  'FP IFC',
  'BOM Review',
  'Change Order',
  'Redlines',
  'As Built',
  'ETC Updates',
  'Site Visit',
  'On Site',
  'Commissioning',
  'Punch List',
  'Programming',
  'Training',
  'Support',
  'Sales Support',
  'No Travel',
] as const
export type WorkType = (typeof WORK_TYPES)[number]

/** How the schedule groups work types for color and rollups. */
export type WorkTypeGroup = 'Design' | 'Documentation' | 'Field' | 'Internal'
export const WORK_TYPE_GROUP: Record<WorkType, WorkTypeGroup> = {
  'CD DI': 'Design',
  'FP DI': 'Design',
  'CD IFC': 'Design',
  'FP IFC': 'Design',
  'BOM Review': 'Design',
  'Change Order': 'Design',
  Redlines: 'Documentation',
  'As Built': 'Documentation',
  'ETC Updates': 'Documentation',
  'Site Visit': 'Field',
  'On Site': 'Field',
  Commissioning: 'Field',
  'Punch List': 'Field',
  Programming: 'Field',
  Training: 'Internal',
  Support: 'Internal',
  'Sales Support': 'Internal',
  'No Travel': 'Internal',
}

/**
 * "No Travel" is a marker, not work: the person is around but can't go on
 * site. It draws like time off and never counts toward % booked.
 */
export const NO_TRAVEL: WorkType = 'No Travel'

/** Engineering teams, the way the schedule groups people inside a sprint. */
/** A project as the schedule knows it when the person is not on the project */
export interface ProjectDirectoryEntry {
  id: Id
  number: string
  name: string
  clientName: string | null
}

export interface Team {
  id: Id
  name: string
  /** One line on what the team does */
  focus: string
  leadId: Id | null
  sortOrder: number
  /** Order of people on the schedule, set by an admin. People not listed follow, lead first, then by name. */
  memberOrder?: Id[]
}

export interface Sprint {
  id: Id
  number: number
  start: ISODate
  end: ISODate
}

export type AssignmentStatus = 'Planned' | 'In Progress' | 'Complete'
export interface Assignment {
  id: Id
  userId: Id
  /** null for internal work: training, bid support, sales support */
  projectId: Id | null
  title: string
  workType: WorkType
  start: ISODate
  end: ISODate
  /** 0 to 100 */
  allocation: number
  onSite: boolean
  status: AssignmentStatus
  percentComplete: number
  notes: string
  requestedById: Id | null
  approvedById: Id | null
}

export type AssignmentRequestStatus = 'Pending' | 'Approved' | 'Declined'
/**
 * Someone asks to move their own booking. Only a manager can move a booking,
 * so the person proposes new dates and a manager approves, edits or declines.
 */
export interface MoveRequest {
  id: Id
  assignmentId: Id
  /** The person on the booking */
  userId: Id
  requestedById: Id
  /** The booking's dates when the request was sent */
  fromStart: ISODate
  fromEnd: ISODate
  start: ISODate
  end: ISODate
  note: string
  status: AssignmentRequestStatus
  createdAt: ISODateTime
  decidedById?: Id | null
  decidedAt?: ISODateTime | null
  decisionNote?: string
}

export interface AssignmentRequest {
  id: Id
  projectId: Id
  requestedById: Id
  workType: WorkType
  /** The booked dates. null until the approver books it (older requests carried the PM's dates here) */
  start: ISODate | null
  end: ISODate | null
  /** When the PM needs the work finished, if they said */
  dueBy?: ISODate | null
  /** Working days the PM expects the work to take */
  daysNeeded?: number | null
  allocation: number
  notes: string
  status: AssignmentRequestStatus
  createdAt: ISODateTime
  /** Set when a director approves or declines */
  decidedById?: Id | null
  decidedAt?: ISODateTime | null
  /** The person booked and the assignment created on approval */
  assignedUserId?: Id | null
  assignmentId?: Id | null
  /** Reason given on decline, or a note on approval */
  decisionNote?: string
  /** What the approver changed before approving, in plain words */
  changes?: string[]
}

/**
 * How much of the team schedule someone sees when they open it. Admins set a
 * default per role and can override it per person.
 */
export const VIEW_SCOPES = ['everyone', 'myTeams', 'myTeam', 'myProjects', 'justMe'] as const
export type ViewScope = (typeof VIEW_SCOPES)[number]
/** Roles for view defaults, worked out from title, team and projects */
export const VIEW_ROLES = ['leader', 'teamLead', 'engineer', 'pm', 'field'] as const
export type ViewRole = (typeof VIEW_ROLES)[number]
export interface ViewScopeRule {
  id: Id
  /** A rule is for a role or for one person. A person rule wins. */
  role: ViewRole | null
  userId: Id | null
  scope: ViewScope
  /** Can switch to everyone from the schedule */
  canSeeAll: boolean
  updatedById?: Id | null
  updatedAt?: ISODateTime | null
}

export type TimeOffType = 'PTO' | 'Holiday' | 'Comp'
export interface TimeOff {
  id: Id
  /** null for a holiday that applies to a whole holiday set */
  userId: Id | null
  holidaySet: 'US' | 'IN' | null
  type: TimeOffType
  label: string
  start: ISODate
  end: ISODate
}

/** Layers of a person's schedule that can go to their own calendar app. */
export const CALENDAR_CATEGORIES = ['travel', 'projects', 'jobInfo', 'sprints', 'timeOff'] as const
export type CalendarCategory = (typeof CALENDAR_CATEGORIES)[number]

/** One calendar the person subscribes to: any mix of categories. */
export interface PersonalCalendar {
  id: Id
  name: string
  categories: CalendarCategory[]
}

/** One person's calendar sync setup and the secret token in their subscribe links. */
export interface CalendarFeedSetting {
  userId: Id
  /** Secret in the subscribe URLs. Resetting it breaks old links. */
  token: string
  calendars: PersonalCalendar[]
  updatedAt: string
}

// ---------- Documents (Phase 3) ----------

export type DocumentType = 'BOM' | 'Change Order' | 'Drawing Set' | 'Submittal'
export interface ProjectDocument {
  id: Id
  projectId: Id
  type: DocumentType
  number: string
  title: string
  /** Mock SharePoint item id */
  sharePointItemId: string
  currentRevisionId: Id | null
  /** Shared with the client in the portal. Costs never show there. */
  clientVisible?: boolean
}

export type RevisionPurpose = 'For Review' | 'IFC' | 'As Built' | 'Draft' | 'Signed'
export type RevisionStatus = 'current' | 'superseded' | 'void'
export interface DocumentRevision {
  id: Id
  documentId: Id
  label: string
  purpose: RevisionPurpose
  status: RevisionStatus
  issuedById: Id
  issuedAt: ISODateTime
  changeSummary: string
  /** Mock SharePoint version id */
  sharePointVersionId: string
  /** BOM lines, for BOM documents only */
  bomLines?: BomLine[]
  /** Change order value in USD, for change orders only */
  value?: number
  /** File uploaded with the revision (mock SharePoint upload) */
  fileName?: string
}

export interface BomLine {
  partNumber: string
  manufacturer: string
  description: string
  qty: number
  room: string
}

export interface Transmittal {
  id: Id
  documentId: Id
  revisionId: Id
  sentTo: string[]
  sentById: Id
  sentAt: ISODateTime
  note: string
}

// ---------- Shipping (Phase 3) ----------

export interface PurchaseOrder {
  id: Id
  projectId: Id
  /** D365 PO number */
  number: string
  vendor: string
  orderedAt: ISODate
  neededBy: ISODate
  /** Built from the D365 Items Required. Hub only POs (none in production) leave it unset. */
  fromIr?: boolean
  /** D365 PO status. Hand entered POs on the beta keep it here until D365 is connected. Unset reads as Open order. */
  status?: ItemPoLineStatus
  notes?: string
  createdById?: Id
}

export interface PoLine {
  id: Id
  poId: Id
  partNumber: string
  description: string
  qty: number
  receivedQty: number
  room: string
  /** The Items Required line this PO line buys. Unset when the line is not on the IR. */
  irLineId?: Id | null
}

export type ShipmentStatus = 'Ordered' | 'Shipped' | 'In Transit' | 'Delayed' | 'Delivered' | 'Received'
export interface Shipment {
  id: Id
  /** Null for tracking added with no PO (beta): it then belongs to projectId until linked */
  poId: Id | null
  /** Set on tracking added on the beta. Shipments on a PO take the PO's project. */
  projectId?: Id
  carrier: string
  trackingNumber: string
  shipDate: ISODate | null
  eta: ISODate | null
  deliveredDate: ISODate | null
  status: ShipmentStatus
  lineIds: Id[]
  receivedById: Id | null
  sourceEmailId: Id | null
  /** Check ins in the field, oldest first. Missing on shipments nobody has received yet. */
  receipts?: ShipmentReceipt[]
  note?: string
  createdById?: Id
}

export type ReceivingProblemKind = 'shortage' | 'damage'

export interface ShipmentReceipt {
  id: Id
  receivedById: Id
  receivedAt: ISODateTime
  /** Packing slip photo as a data: URL in the demo */
  packingSlip: { name: string; url: string } | null
  lines: { lineId: Id; qty: number; damaged: number }[]
  /** Issues logged from this receipt, one per line and kind */
  issues: { lineId: Id; kind: ReceivingProblemKind; issueId: Id }[]
}

export type InboundReviewStatus = 'matched' | 'needs review' | 'ignored'
export interface InboundEmail {
  id: Id
  from: string
  subject: string
  body: string
  receivedAt: ISODateTime
  extracted: {
    poNumber?: string
    vendor?: string
    carrier?: string
    trackingNumber?: string
    shipDate?: string
    eta?: string
  }
  matchedPoId: Id | null
  reviewStatus: InboundReviewStatus
}

// ---------- Imports ----------

/** One Excel tracker import. Undo removes exactly what it created. */
export interface ImportBatch {
  id: Id
  projectId: Id
  fileName: string
  sheetName: string
  importedById: Id
  importedAt: ISODateTime
  issueIds: Id[]
  /** Outside contacts this import created for names it could not match */
  contactIds: Id[]
  /** Rows left out: blank, the template example, or rows with errors */
  skippedRows: number
  undoneAt: ISODateTime | null
  undoneById: Id | null
}

// ---------- Checklists (Phase 2) ----------

export const CHECKLIST_CATEGORIES = ['Pre-commissioning', 'Network', 'Video', 'Audio', 'Lighting', 'Control', 'Computer setup', 'Installer punch list'] as const
export type ChecklistCategory = (typeof CHECKLIST_CATEGORIES)[number]

/** Stored as pass, fail, na. Shown as Done, Problem, N/A to match the Div sheet's Complete column. */
export type ChecklistResult = 'pass' | 'fail' | 'na'
/** Who signs a checklist, in order: install lead, then DE, then PM */
export type ChecklistSignoffRole = 'lead' | 'de' | 'pm'

/** Who a line is assigned to: a Div person, or an outside party such as the client or a subcontractor. */
export interface ChecklistAssignee {
  userId: Id | null
  name: string
}

export interface ChecklistTemplateLine {
  id: Id
  text: string
  /** How to check it, shown under the line */
  hint?: string
}

export interface ChecklistTemplateSection {
  id: Id
  title: string
  lines: ChecklistTemplateLine[]
}

/** A DPC checklist template. Real ones live in the SharePoint DPC site. */
export interface ChecklistTemplate {
  id: Id
  name: string
  category: ChecklistCategory
  description: string
  /** Default system for issues logged from this checklist */
  system: string
  activityArea: string
  /** Mock SharePoint path of the source template */
  sharePointPath: string
  /** DPC site folder where config files from this work are saved, e.g. 3200-VIDEO */
  dpcFolder: string
  sections: ChecklistTemplateSection[]
}

export interface ChecklistItem {
  /** Template line id, unique within the checklist */
  id: Id
  sectionId: Id
  sectionTitle: string
  text: string
  hint?: string
  result: ChecklistResult | null
  note: string
  photo: { name: string; url: string } | null
  issueId: Id | null
  assignee: ChecklistAssignee | null
  /** Added on site, not from the template. Can be removed. */
  custom?: boolean
  updatedAt: ISODateTime | null
  updatedById: Id | null
  /** Revision the server counts up on each change (beta). Lets two people work one checklist at once. */
  rev?: number
}

export interface ChecklistSignoff {
  role: ChecklistSignoffRole
  userId: Id
  at: ISODateTime
}

/** A template applied to one room or system on a project. Lines are copied so later template edits do not change it. */
export interface Checklist {
  id: Id
  projectId: Id
  templateId: Id
  name: string
  category: ChecklistCategory
  /** null means the whole site, which is how most discipline checklists run */
  locationId: Id | null
  /** Optional system or equipment name, e.g. Main campus or ENG PC 1 */
  scope: string
  items: ChecklistItem[]
  signoffs: ChecklistSignoff[]
  /** Tasks added on site that were removed since the last save (beta). The server clears it. */
  removedItemIds?: Id[]
  /** Order revision the server counts up when lines are reordered (beta) */
  orderRev?: number
  createdAt: ISODateTime
  createdById: Id
  updatedAt: ISODateTime
}

// ---------- Client portal ----------

export type ClientApprovalStatus = 'requested' | 'approved' | 'rejected'

/** A request for the client to sign off on an item. The newest row per issue is current. */
export interface ClientApproval {
  id: Id
  issueId: Id
  projectId: Id
  status: ClientApprovalStatus
  requestedById: Id
  requestedAt: ISODateTime
  /** What the PM asked the client to sign off on */
  requestNote: string
  decidedById: Id | null
  decidedAt: ISODateTime | null
  decisionNote: string
}

// ---------- Project status reports ----------

/** Schedule milestones shown on the project page and the status report. MS Project or D365 later. */
export interface Milestone {
  id: Id
  projectId: Id
  name: string
  start: ISODate
  target: ISODate
  /** 0 to 100 */
  percentComplete: number
  sortOrder: number
  /** Target in the approved baseline. Set when the project schedule rolls up into this milestone. */
  baselineTarget?: ISODate
}

export type BillingContractStatus = 'Executed' | 'Pending' | 'Not issued'

/**
 * One line of the project financial log: a billing milestone (deposit,
 * progress, completion) or a change order. Change order lines link the CO
 * document, which supplies the value and the contract status.
 */
export interface BillingLine {
  id: Id
  projectId: Id
  kind: 'milestone' | 'changeOrder'
  label: string
  /** Share of the original contract, for milestone lines */
  percentOfContract: number | null
  documentId: Id | null
  /** For milestone lines. Change order lines take it from the CO document. */
  contractStatus: BillingContractStatus
  invoiced: number
  paid: number
  sortOrder: number
}

export const HEALTH_STATUSES = ['On track', 'Needs attention', 'At risk'] as const
export type HealthStatus = (typeof HEALTH_STATUSES)[number]

export interface StatusHealth {
  overall: HealthStatus
  schedule: HealthStatus
  budget: HealthStatus
}

/** The parts of a status report the PM writes. Lists hold one item per line. */
export interface StatusNarrative {
  summary: string
  completed: string[]
  lookingAhead: string[]
  risks: string[]
  needFromClient: string[]
}

export type KeyRole = 'leadership' | 'techOps' | 'accountExec' | 'pm' | 'coordinator' | 'designEngineer' | 'siteLead'
export type MilestoneState = 'Complete' | 'In progress' | 'Behind' | 'Not started'
export type PaymentStatus = 'Paid' | 'Invoiced' | 'Partly paid' | 'Not invoiced'

/** A key date row the PM types on the report */
export interface ReportMilestone {
  name: string
  start: ISODate
  target: ISODate
  percentComplete: number
}

/** The generated sections of a status report, frozen when it is published. */
export interface StatusReportSnapshot {
  asOf: ISODate
  project: { name: string; number: string; code: string; client: string; siteAddress: string }
  team: { role: KeyRole; userId: Id; name: string; title: string; email: string; phone: string }[]
  /** Client facing phase, 0 to 4 */
  phaseIndex: number
  phaseEstCompletion: ISODate | null
  milestones: {
    name: string
    start: ISODate
    target: ISODate
    percentComplete: number
    state: MilestoneState
    /** Days the target sits past the baseline. Missing on reports published before the project schedule. */
    slipDays?: number
  }[]
  /** Open client action items and RFIs. issueId holds the RFI id on an RFI row (older snapshots have issues only). */
  actionItems: { issueId: Id; number: string; title: string; assignedTo: string; dueDate: ISODate | null; pastDue: boolean; kind?: 'issue' | 'rfi'; link?: string }[]
  financials: {
    originalContract: number
    executedDate: ISODate | null
    lines: { label: string; value: number; contractStatus: BillingContractStatus; invoiced: number; paid: number; payment: PaymentStatus }[]
    totals: { contract: number; invoiced: number; paid: number; remaining: number }
  }
  /** Site activity for the report week, from the signed daily logs. Missing on reports published before daily logs. */
  siteActivity?: { daysLogged: number; crewHours: number; delayHours: number; topDelayCause: string | null; deliveries: number }
}

export interface StatusReport {
  id: Id
  projectId: Id
  /** Monday of the reporting week */
  weekOf: ISODate
  status: 'draft' | 'published'
  health: StatusHealth
  estCompletion: ISODate
  narrative: StatusNarrative
  /** Set on publish. A draft always shows live project data. */
  snapshot: StatusReportSnapshot | null
  /**
   * Client phase (0 to 4) the PM picked for the journey strip. Missing: from the project stage.
   * The beta has no D365 stage yet, so the PM sets it here.
   */
  phaseIndex?: number
  /**
   * Key dates the PM keeps on the report itself, for a project with no project schedule (the
   * beta). Each new report carries them over. Missing or empty: the project schedule.
   */
  schedule?: ReportMilestone[]
  createdById: Id
  createdAt: ISODateTime
  updatedAt: ISODateTime
  publishedById: Id | null
  publishedAt: ISODateTime | null
}

// ---------- Generated documents (Div templates) ----------

/** Div document templates the app fills from project data. See docs/document-templates.md. */
export type GeneratedDocKind = 'changeOrder' | 'rfi' | 'transmittal' | 'kickoff'

/** One equipment or labor line on a change order. Price = cost / (1 - margin), as in the Div template. */
export interface CoFormLine {
  manufacturer: string
  model: string
  description: string
  /** Negative for a credit */
  qty: number
  unitCost: number
  /** 0 to 1, for example 0.2 */
  margin: number
  notes: string
}

/** The Div "Contract modification" change order template (Change Order Template.xlsx). */
export interface ChangeOrderForm {
  kind: 'changeOrder'
  number: string
  title: string
  narrative: string
  client: { name: string; attn: string; address1: string; address2: string }
  clientName: string
  projectNumber: string
  projectManager: string
  accountManager: string
  submissionDate: ISODate
  writtenBy: string
  impact: { schedule: boolean; equipment: boolean; services: boolean; other: boolean }
  reason: 'clientRequest' | 'scopeChange'
  shipTo: 'norcross' | 'clientSite' | 'other'
  shipToOther: string
  terms: 'billComplete' | '50/40/10' | 'other'
  termsOther: string
  equipment: CoFormLine[]
  services: CoFormLine[]
  baseContractValue: number
  priorModificationsValue: number
  completionBefore: ISODate | null
  completionAfter: ISODate | null
  /** Linked RFI number, for example RFI-05, when the CO comes from an RFI response */
  rfiRef: string
}

/** The Diversified RFI form (Diversified RFI-NN <project #> <name>.docx). */
export interface RfiForm {
  kind: 'rfi'
  number: string
  title: string
  date: ISODate
  neededBy: ISODate
  submittedTo: string
  submittedByCompany: string
  submittedByPerson: string
  projectName: string
  projectNumber: string
  /** Opening line, then one numbered question per item */
  intro: string
  items: { question: string; proposal: string; reference: string }[]
  closing: string
  attachments: string
  response: string
  responseBy: string
  responseDate: ISODate | null
}

/** Submittal transmittal cover, in the layout the GC's submittal transmittal uses. */
export interface TransmittalForm {
  kind: 'transmittal'
  number: string
  date: ISODate
  projectName: string
  projectNumber: string
  to: { company: string; address: string; attn: string }
  re: string
  sending: 'Product Data' | 'Shop Drawings' | 'Samples' | 'Drawings' | 'Other'
  submittedFor: 'Review and Approval' | 'Information' | 'Record' | 'Construction'
  dueDate: ISODate | null
  items: { number: string; name: string; revision: string; type: string; copies: number }[]
  remarks: string
  cc: string
  fromName: string
}

/** Implementation Kickoff and Turnover form (v1 2.2023), saved in 1500-SCHEDULE. */
export interface KickoffForm {
  kind: 'kickoff'
  number: string
  createdDate: ISODate
  modifiedDate: ISODate
  info: {
    customer: string
    projectName: string
    salesExec: string
    projectNumber: string
    projectManager: string
    projectValue: number
    coordinator: string
    shopLocation: string
    engineer: string
    deliveryLocation: string
    purchasingRep: string
    fullHeightRacks: number
    programManager: string
    smallRacks: number
    fabManager: string
    systems: number
  }
  hours: { fabrication: number; control: number; dsp: number; shopTesting: number; fieldCommissioning: number }
  dates: { rackShip: ISODate | null; rackTest: ISODate | null; clientTurnover: ISODate | null; firstOperations: ISODate | null }
  deliverables: { label: string; date: ISODate | null; notes: string }[]
  questions: { section: string; question: string; answer: string; notes: string }[]
  scope: string
}

export type GeneratedForm = ChangeOrderForm | RfiForm | TransmittalForm | KickoffForm

/** Where a generated document's data came from, so the app can link back to it. */
export interface GeneratedSource {
  kind: 'issue' | 'document' | 'transmittal' | 'rfi' | 'submittal' | 'changeOrder' | 'project'
  id: Id
  label: string
}

export interface GeneratedDocument {
  id: Id
  projectId: Id
  kind: GeneratedDocKind
  /** CO-03, RFI-05, 274116-01, KO-01 */
  number: string
  title: string
  status: 'draft' | 'filed'
  form: GeneratedForm
  source: GeneratedSource | null
  createdById: Id
  createdAt: ISODateTime
  updatedAt: ISODateTime
  /** Set when filed to SharePoint (mock): the files and their folder path in the Project library */
  fileNames: string[]
  folderPath: string | null
  sharePointUrl: string | null
  filedById: Id | null
  filedAt: ISODateTime | null
  /** Bumped on each filing; older copies go to the folder's Archive */
  version: number
}

// ---------- Project schedule (Gantt) ----------

export type ScheduleTaskKind = 'task' | 'milestone'

/**
 * One bar or milestone on a project's Gantt. Dependencies are finish to start:
 * a task starts the day after its last predecessor finishes. MS Project or
 * D365 project operations later.
 */
export interface ScheduleTask {
  id: Id
  projectId: Id
  phase: ProjectStage
  name: string
  kind: ScheduleTaskKind
  /** The approved plan. Moves only when the PM rebaselines. */
  baselineStart: ISODate
  baselineFinish: ISODate
  /** The current forecast */
  start: ISODate
  finish: ISODate
  actualStart: ISODate | null
  actualFinish: ISODate | null
  /** 0 to 100 */
  percentComplete: number
  /** Finish to start predecessors */
  dependsOn: Id[]
  ownerId: Id | null
  /** The status report milestone this task rolls into */
  milestoneId: Id | null
  /** Why the forecast moved, shown on slipping tasks */
  note: string
  sortOrder: number
}

// ---------- Change orders ----------

/**
 * Where a change order stands. requested: logged, not priced. pricing: scope and
 * lines being built. review: internal approval. approved: ready to send.
 * sent: with the client in the portal. signed: the client signed. declined: the
 * client said no. void: withdrawn.
 */
export const CHANGE_ORDER_STATUSES = ['requested', 'pricing', 'review', 'approved', 'sent', 'signed', 'declined', 'void'] as const
export type ChangeOrderStatus = (typeof CHANGE_ORDER_STATUSES)[number]

export type ChangeOrderReason = 'Owner request' | 'Unforeseen condition' | 'Design change' | 'Code or AHJ' | 'Owner furnished equipment'
export type ChangeOrderSourceKind = 'issue' | 'rfi' | 'field' | 'client'

export interface ChangeOrderSource {
  kind: ChangeOrderSourceKind
  issueId?: Id | null
  /** db.rfis row the CO came from */
  rfiId?: Id | null
  /** Display reference, e.g. RFI-012 or a field note */
  ref?: string | null
}

export type ChangeOrderLineKind = 'labor' | 'equipment' | 'other'
/** Service roles on the Div CO form: install tech, install lead, programming, engineering, PM, PC */
export type LaborRole = 'Install tech' | 'Install lead' | 'Programmer' | 'Engineering' | 'Project management' | 'Project coordination'

export interface ChangeOrderLine {
  id: Id
  kind: ChangeOrderLineKind
  description: string
  /** Labor lines only */
  laborRole?: LaborRole | null
  manufacturer?: string | null
  partNumber?: string | null
  qty: number
  /** hr for labor, ea for equipment, lot for other */
  unit: 'hr' | 'ea' | 'lot'
  unitCost: number
  unitPrice: number
  /** D365 Items Required line this equipment adds to or replaces (ItemRequirement.id) */
  irLineId?: Id | null
}

export type ChangeOrderApprovalStep = 'engineering' | 'director'
export interface ChangeOrderApproval {
  step: ChangeOrderApprovalStep
  /** Which submission this decision belongs to. A resubmit starts a new round. */
  round: number
  decision: 'approved' | 'rejected'
  byId: Id
  at: ISODateTime
  note: string
}

export interface ChangeOrder {
  id: Id
  projectId: Id
  /** CO-001, per project */
  number: string
  title: string
  /** Scope of work, in plain words. The client sees this. */
  scope: string
  reason: ChangeOrderReason
  source: ChangeOrderSource
  status: ChangeOrderStatus
  /** Working days the change adds to the schedule */
  scheduleDays: number
  lines: ChangeOrderLine[]
  requestedById: Id
  requestedAt: ISODateTime
  /** Current submission round for internal approval, 0 until first submitted */
  round: number
  approvals: ChangeOrderApproval[]
  /** The CO document in SharePoint, created when it first goes to the client */
  documentId: Id | null
  sentAt: ISODateTime | null
  sentById: Id | null
  /** Client decision in the portal */
  clientDecidedAt: ISODateTime | null
  clientDecidedById: Id | null
  /** Typed signature on approval */
  signatureName: string | null
  declineReason: string | null
  /** Mock D365 project contract line, set by syncChangeOrderToD365 */
  d365: { number: string; syncedAt: ISODateTime; syncedById: Id } | null
  updatedAt: ISODateTime
}

// ---------- RFIs and submittals ----------

/** A Div user or an outside contact (architect, GC, owner rep). */
export interface PartyRef {
  kind: 'user' | 'contact'
  id: Id
}

export const RFI_STATUSES = ['Draft', 'Open', 'Answered', 'Closed', 'Void'] as const
export type RfiStatus = (typeof RFI_STATUSES)[number]
export type RfiImpact = 'None' | 'Yes' | 'TBD'

/** A request for information sent to the architect, engineer, GC or owner. Display as RFI-001. */
export interface Rfi {
  id: Id
  projectId: Id
  /** Permanent per project sequence */
  seq: number
  subject: string
  question: string
  /** What Div proposes, so the reviewer can just say yes */
  proposal: string
  /** CSI spec section, e.g. 27 41 16 */
  specSection: string
  /** Sheet or detail, e.g. AV-501 detail 3 */
  drawingRef: string
  /** Drawing set and revision the question is about */
  documentId: Id | null
  revisionId: Id | null
  /** Issue the RFI came from, if any */
  issueId: Id | null
  status: RfiStatus
  /** Who has to act next. null when closed or void. */
  ballInCourt: PartyRef | null
  /** Who must answer */
  assignedTo: PartyRef
  /** Div person who wrote and owns the RFI */
  authorId: Id
  /** Copied on every send and answer */
  distribution: PartyRef[]
  costImpact: RfiImpact
  scheduleImpact: RfiImpact
  dueDate: ISODate | null
  sentAt: ISODateTime | null
  answeredAt: ISODateTime | null
  closedAt: ISODateTime | null
  /** Shown on the client status report RFI log */
  clientVisible: boolean
  createdAt: ISODateTime
  updatedAt: ISODateTime
}

export const SUBMITTAL_STATUSES = ['Draft', 'Submitted', 'Returned', 'Closed'] as const
export type SubmittalStatus = (typeof SUBMITTAL_STATUSES)[number]
export const SUBMITTAL_ACTIONS = ['Approved', 'Approved as noted', 'Revise and resubmit', 'Rejected'] as const
export type SubmittalAction = (typeof SUBMITTAL_ACTIONS)[number]
export const SUBMITTAL_TYPES = ['Product data', 'Shop drawings', 'Samples', 'Mockup', 'O&M manuals', 'Warranty'] as const
export type SubmittalType = (typeof SUBMITTAL_TYPES)[number]

/** A package sent for review and approval before Div orders or installs. Display as SUB-001 Rev 0. */
export interface Submittal {
  id: Id
  projectId: Id
  seq: number
  /** 0 for the first submission, +1 for each resubmittal */
  revision: number
  title: string
  type: SubmittalType
  specSection: string
  /** Submittal document in Documents, if the package lives there */
  documentId: Id | null
  /** Document revision sent with the current submission */
  revisionId: Id | null
  status: SubmittalStatus
  /** The reviewer's action on the latest return */
  action: SubmittalAction | null
  ballInCourt: PartyRef | null
  /** Architect or engineer who reviews it */
  reviewer: PartyRef
  /** Div person who prepares it */
  preparedById: Id
  distribution: PartyRef[]
  dueDate: ISODate | null
  /** Date the gear has to be on site, which drives the order date */
  requiredOnSite: ISODate | null
  leadTimeDays: number | null
  submittedAt: ISODateTime | null
  returnedAt: ISODateTime | null
  closedAt: ISODateTime | null
  createdAt: ISODateTime
  updatedAt: ISODateTime
}

export type WorkflowMessageKind = 'question' | 'response' | 'answer' | 'submitted' | 'review' | 'note'

/** One entry in an RFI or submittal thread, with any attachments. */
export interface WorkflowMessage {
  id: Id
  itemKind: 'rfi' | 'submittal'
  itemId: Id
  author: PartyRef
  /** Div person who logged it, when it came in by email from an outside party */
  loggedById: Id | null
  kind: WorkflowMessageKind
  body: string
  /** Reviewer action, on a submittal review */
  action?: SubmittalAction
  /** Submittal revision this entry belongs to */
  revision?: number
  attachments: { name: string; url: string }[]
  createdAt: ISODateTime
}

// ---------- D365 project record (header and Items Required) ----------

/** D365 "Project status" field: where the job is in the delivery lifecycle. */
export const D365_PROJECT_STATUSES = ['New', 'Planning', 'Integration', 'Close-out', 'Complete', 'Canceled'] as const
export type D365ProjectStatus = (typeof D365_PROJECT_STATUSES)[number]
/** D365 "Project stage" field: accounting stage, not the delivery stage. */
export type D365ProjectStage = 'In process' | 'Cost Complete'
export type D365ProjectType = 'Fixed-price' | 'Time and material' | 'Internal'
export type D365WbsStatus = 'Currently published' | 'Draft'

/**
 * A person named on the D365 record. D365 stores workers by name; userId links
 * the hub user when one matches (sales, accounting and coordinators have no login).
 */
export interface D365Worker {
  name: string
  userId: Id | null
}

/**
 * The D365 project header (Projects > General). One row per project, keyed by
 * projectId. Field names follow the D365 labels; docs/d365-mapping.md lists each one.
 * Read only in the hub: D365 is the source of truth and the sync overwrites it.
 */
export interface D365ProjectHeader {
  projectId: Id
  // Project
  /** D365 Project ID, same as Project.number */
  d365ProjectId: string
  /** Team and office prefix of the Project ID, e.g. HOWATLAN. See PROJECT_ID_PREFIXES. */
  idPrefix: string
  projectName: string
  projectType: D365ProjectType
  /** Project group, e.g. FPP (fixed price project) */
  projectGroup: string
  legalEntity: string
  // Customer
  projectStage: D365ProjectStage
  /** Customer account, e.g. C009709 */
  customerAccount: string
  customerName: string
  /** Project contract ID, e.g. CNTR-000061541 */
  contractId: string
  defaultInvoiceAccount: string | null
  /** Customer contact email on the record */
  customerEmail: string | null
  /** Customer PO number. Often a note such as "Signed Contract" */
  customerPoNumber: string | null
  /** Free-form text: risk tier and converted contract value notes */
  freeFormText: string
  projectStatus: D365ProjectStatus
  projectReviewNotes: string | null
  // Responsible
  accountExecutive: D365Worker | null
  projectManager: D365Worker | null
  projectController: D365Worker | null
  buyer: D365Worker | null
  designEngineer: D365Worker | null
  salesEngineer: D365Worker | null
  projectCoordinator: D365Worker | null
  programManager: D365Worker | null
  // Contract vehicle and dates
  contractVehicle: string | null
  createdDate: ISODate
  projectedStartDate: ISODate
  projectedEndDate: ISODate
  extensionDate: ISODate | null
  actualStartDate: ISODate | null
  actualEndDate: ISODate | null
  /** "Date project was set to finished" */
  finishedDate: ISODate | null
  integrationSource: string | null
  // CRM and WBS
  certifiedPayroll: boolean
  crmOpportunityId: string
  crmQuotationId: string
  crmParentQuotationId: string | null
  boxSale: boolean
  overrideWbs: boolean
  /** WBS version, e.g. 45.00 */
  versionId: number
  wbsStatus: D365WbsStatus
  createdWithProject20: boolean
  // Money (Projects list view)
  contractValue: number
  serviceProjectValue: number
  // Hypercare and service project
  hypercareAmbassador: D365Worker | null
  originalProjectId: string | null
  serviceProjectId: string | null
  serviceStartDate: ISODate | null
  serviceEndDate: ISODate | null
  /** When the mock sync last pulled this record */
  lastSyncedAt: ISODateTime
}

export type ItemLineStatus = 'Open order' | 'Invoiced' | 'Canceled'
export type ItemPoLineStatus = 'Open order' | 'Received' | 'Invoiced' | 'Canceled'
export type ItemCategory = 'Equipment' | 'Material' | 'Manufacturer Services' | 'Labor'

/**
 * One D365 Items Required (IR) line: the project order line that procurement buys
 * from. Every column of the D365 "Order lines" export is here; docs/d365-mapping.md maps them.
 * Money is USD. Costs never show in the client portal.
 */
export interface ItemRequirement {
  id: Id
  projectId: Id
  lineNumber: number
  /** WBS task the line is budgeted under, e.g. 3 Video System */
  wbsId: string
  task: string
  /** D365 item number, e.g. DIV-A50536102. DIV-A50000001/2 are the TBD equipment and material buckets. */
  itemNumber: string
  /** Owner furnished equipment */
  ofe: boolean
  releasedToOrder: boolean
  notes: string | null
  engineeringNotes: string | null
  manufacturer: string
  partNumber: string
  description: string
  qty: number
  unitCost: number
  extCost: number
  unitPrice: number
  extPrice: number
  requestedShipDate: ISODate | null
  vendorQuote: string | null
  /** D365 PO number, e.g. PO-4501. Links PurchaseOrder.number. */
  poNumber: string | null
  eta: ISODate | null
  poConfirmedDeliveryDate: ISODate | null
  poTrackingNumber: string | null
  poReceiptDate: ISODate | null
  receivedQty: number
  reservationQty: number
  deliverRemainder: number
  wbsNotes: string | null
  lineStatus: ItemLineStatus
  poLineStatus: ItemPoLineStatus | null
  poVendorName: string | null
  poVendorAccount: string | null
  vspVendorAccount: string | null
  rma: { open: boolean; consumed: boolean; returnedQty: number; replacement: boolean; qtyConsumed: number; nonConsumed: boolean; qtyNonConsumed: number }
  originalQty: number
  netQty: number
  /** CRM system (the quote section), or CO-01 for change order lines */
  crmSystem: string | null
  lineProperty: string
  category: ItemCategory
  activityNumber: string
  /** Misc. / Freeform */
  freeform: string | null
  modifiedBy: string
  modifiedAt: ISODateTime
}

// ---------- Daily site logs ----------

export const SITE_WEATHER = ['Clear', 'Cloudy', 'Rain', 'Snow', 'Hot', 'Cold', 'Windy', 'Indoors only'] as const
export type SiteWeather = (typeof SITE_WEATHER)[number]

export const DELAY_CAUSES = [
  'Waiting on GC',
  'Other trades in the way',
  'Material not on site',
  'Site access',
  'Power or network not ready',
  'Owner change',
  'Design question or RFI',
  'Weather',
  'Crew short',
] as const
export type DelayCause = (typeof DELAY_CAUSES)[number]

/** One person on site. Div staff link a user; subs are typed in with their company. */
export interface SiteLogCrew {
  id: Id
  userId: Id | null
  name: string
  company: string
  hours: number
}

/** Work done in one room or on one system */
export interface SiteLogWork {
  id: Id
  /** Room or system name as the crew calls it */
  area: string
  locationId: Id | null
  description: string
}

export interface SiteLogDelay {
  id: Id
  cause: DelayCause
  /** Crew hours lost */
  hoursLost: number
  description: string
}

export type DeliveryCondition = 'Good' | 'Damaged' | 'Short'

/** Gear that showed up on site, tied to the PO and shipment where we have one */
export interface SiteLogDelivery {
  id: Id
  shipmentId: Id | null
  poNumber: string
  description: string
  condition: DeliveryCondition
  note: string
}

export interface SiteLogPhoto {
  id: Id
  name: string
  /** data: URL or public path in the demo */
  url: string
  caption: string
}

export interface SiteLogSafety {
  toolboxTalk: string
  incidents: number
  notes: string
}

/** The install lead's report for one project on one day. Signed logs are locked. */
export interface SiteLog {
  id: Id
  projectId: Id
  date: ISODate
  status: 'draft' | 'signed'
  weather: SiteWeather | ''
  crew: SiteLogCrew[]
  work: SiteLogWork[]
  delays: SiteLogDelay[]
  deliveries: SiteLogDelivery[]
  safety: SiteLogSafety
  photos: SiteLogPhoto[]
  notes: string
  authorId: Id
  signedById: Id | null
  signedAt: ISODateTime | null
  createdAt: ISODateTime
  updatedAt: ISODateTime
}

// ---------- The whole demo database ----------

// ---------- Sales handoff: projects converted in D365 ----------

/** Handoff steps a new project works through before engineering starts. 'team' is derived from the PM, DE and lead. */
export const HANDOFF_STEPS = ['kickoff', 'team', 'bom', 'toldVsSold'] as const
export type HandoffStep = (typeof HANDOFF_STEPS)[number]
/** The roles every new project needs filled before it leaves handoff. */
export const HANDOFF_ROLES = ['pm', 'de', 'lead'] as const
export type HandoffRole = (typeof HANDOFF_ROLES)[number]

export interface HandoffCheck {
  doneAt: ISODateTime
  doneById: Id
}

/**
 * A won opportunity that D365 converted to a project. Synced by syncConversionsFromD365()
 * (a mock of the D365 integration). One per project.
 */
export interface ProjectConversion {
  id: Id
  projectId: Id
  /** D365 opportunity id, e.g. OPP-25-0418 */
  opportunityNumber: string
  /** D365 quote the contract was sold from */
  quoteNumber: string
  convertedAt: ISODateTime
  /** Contract value in USD */
  contractValue: number
  /** Sales has no login, so the rep is a name and email from D365 */
  salesRep: { name: string; email: string }
  syncedAt: ISODateTime
  kickoffDate: ISODate | null
  /** Manual handoff checks. Team is derived from project members. */
  checks: { kickoff: HandoffCheck | null; bom: HandoffCheck | null; toldVsSold: HandoffCheck | null }
}

export interface DemoDatabase {
  version: number
  organizations: Organization[]
  users: User[]
  contacts: Contact[]
  projects: Project[]
  /**
   * Every project's number and name, for the team schedule. On the beta the server keeps it
   * (people only load the projects they are on). The demo leaves it empty: every project is loaded.
   */
  projectDirectory: ProjectDirectoryEntry[]
  projectMembers: ProjectMember[]
  locations: Location[]
  lookups: LookupValue[]
  issues: Issue[]
  issuePeople: IssuePerson[]
  comments: IssueComment[]
  activity: ActivityEntry[]
  attachments: Attachment[]
  /** Deleted issues, with what hung off them, until restored or deleted for good (demo store; the beta keeps them in Supabase) */
  deletedIssues: DeletedIssue[]
  notifications: Notification[]
  /** Feature requests board (demo store; the beta keeps them in Supabase, outside the store sync) */
  featureRequests: FeatureRequest[]
  featureVotes: FeatureVote[]
  featureComments: FeatureComment[]
  outbox: OutboxMessage[]
  notificationPrefs: NotificationPref[]
  sprints: Sprint[]
  teams: Team[]
  assignments: Assignment[]
  assignmentRequests: AssignmentRequest[]
  moveRequests: MoveRequest[]
  timeOff: TimeOff[]
  documents: ProjectDocument[]
  revisions: DocumentRevision[]
  transmittals: Transmittal[]
  purchaseOrders: PurchaseOrder[]
  poLines: PoLine[]
  shipments: Shipment[]
  inboundEmails: InboundEmail[]
  imports: ImportBatch[]
  checklistTemplates: ChecklistTemplate[]
  checklists: Checklist[]
  jobRuns: JobRun[]
  clientApprovals: ClientApproval[]
  calendarFeeds: CalendarFeedSetting[]
  conversions: ProjectConversion[]
  milestones: Milestone[]
  billingLines: BillingLine[]
  statusReports: StatusReport[]
  generatedDocuments: GeneratedDocument[]
  scheduleTasks: ScheduleTask[]
  viewScopes: ViewScopeRule[]
  rfis: Rfi[]
  submittals: Submittal[]
  workflowMessages: WorkflowMessage[]
  d365Projects: D365ProjectHeader[]
  itemRequirements: ItemRequirement[]
  risks: Risk[]
  minutes: MeetingMinutes[]
  racks: Rack[]
  timesheets: Timesheet[]
  designCategories: DesignCategory[]
  designDefaults: DesignDefault[]
  drawingItems: DrawingItem[]
  drawingStatus: DrawingStatus[]
  changeOrders: ChangeOrder[]
  expenses: Expense[]
  clientUpdates: ClientUpdate[]
  warranties: Warranty[]
  serviceHandoffs: ServiceHandoff[]
  serviceTickets: ServiceTicket[]
  lessons: Lesson[]
  projectTemplates: ProjectTemplate[]
  issuePins: IssuePin[]
  siteLogs: SiteLog[]
  projectBudgets: ProjectBudget[]
  closeouts: ProjectCloseout[]
  portalInvites: PortalInvite[]
  portalMessages: PortalMessage[]
  portalResources: PortalResource[]
  /** Open one time sign in codes for returning outside users */
  portalSignInCodes: { email: string; code: string; at: ISODateTime }[]
}

// ---------- Risk register ----------

export type RiskStatus = 'Open' | 'Mitigating' | 'Closed'
export const RISK_STATUSES: RiskStatus[] = ['Open', 'Mitigating', 'Closed']
export type RiskCategory = 'Schedule' | 'Cost' | 'Technical' | 'Site' | 'Client' | 'Supply chain'
export const RISK_CATEGORIES: RiskCategory[] = ['Schedule', 'Cost', 'Technical', 'Site', 'Client', 'Supply chain']

export interface Risk {
  id: Id
  projectId: Id
  /** Per project number, shown as R-01 */
  seq: number
  title: string
  description: string
  category: RiskCategory
  /** 1 (rare) to 5 (almost certain) */
  likelihood: number
  /** 1 (minor) to 5 (severe) */
  impact: number
  ownerId: Id
  mitigation: string
  status: RiskStatus
  /** Date the mitigation should be in place */
  dueDate: ISODate | null
  createdAt: ISODateTime
  createdById: Id
  updatedAt: ISODateTime
}

// ---------- Meeting minutes ----------

export interface ActionItem {
  id: Id
  text: string
  ownerId: Id | null
  dueDate: ISODate | null
  /** Set once the action item was turned into an issue */
  issueId: Id | null
  done: boolean
}

export interface MeetingMinutes {
  id: Id
  projectId: Id
  title: string
  date: ISODate
  attendeeIds: Id[]
  /** People outside the team, typed in, e.g. "GC superintendent" */
  guests: string[]
  notes: string
  decisions: string[]
  actionItems: ActionItem[]
  status: 'draft' | 'published'
  publishedAt: ISODateTime | null
  createdById: Id
  createdAt: ISODateTime
  updatedAt: ISODateTime
}

// ---------- Racks (QR labels) ----------

/** An equipment rack in a room. Racks and rooms carry QR labels that open their issues, checklists and gear. */
export interface Rack {
  id: Id
  projectId: Id
  locationId: Id
  /** Label name from the drawings, e.g. AR-1 */
  name: string
  description: string
  /** Rack units, e.g. 42 */
  units: number
  /** Part numbers from the BOM that mount in this rack */
  parts: string[]
}

// ---------- Time entry (Phase 2) ----------

/** What an hour was spent on: the board's work types plus PM, travel and internal time. */
export type TimeCategory = Exclude<WorkType, 'No Travel'> | 'Project management' | 'Travel' | 'Internal'
export const TIME_CATEGORIES: readonly TimeCategory[] = [
  ...WORK_TYPES.filter((w): w is Exclude<WorkType, 'No Travel'> => w !== 'No Travel'),
  'Project management',
  'Travel',
  'Internal',
]

export type TimesheetStatus = 'Draft' | 'Submitted' | 'Approved' | 'Returned'

export interface TimesheetRow {
  id: Id
  /** null for internal time (training, meetings, PTO paperwork) */
  projectId: Id | null
  category: TimeCategory
  /** Seven values, Monday to Sunday */
  hours: number[]
  note: string
  /** The booking this row was prefilled from, if any */
  assignmentId?: Id | null
}

export interface Timesheet {
  id: Id
  userId: Id
  /** Monday of the week */
  weekStart: ISODate
  status: TimesheetStatus
  rows: TimesheetRow[]
  updatedAt: ISODateTime
  submittedAt: ISODateTime | null
  decidedById: Id | null
  decidedAt: ISODateTime | null
  /** Why it was returned, or an approver's comment */
  decisionNote: string
}

// ---------- Drawings (DE design and drawing QC) ----------

/** Where the drawing set is, from the DE receiving the handoff to As Built. */
export const DRAWING_PHASES = ['received', 'in_progress', 'cad_review', 'review', 'ifc', 'as_built'] as const
export type DrawingPhase = (typeof DRAWING_PHASES)[number]

/** 'check' is the drawing QC checklist, 'prompt' is "Did you think about?" */
export type DesignListKind = 'check' | 'prompt'
/** Checklist lines use yes (done) and na. Prompts use all three. */
export type DesignAnswer = 'yes' | 'no' | 'na'

/** Admin managed category for one of the two lists */
export interface DesignCategory {
  id: Id
  kind: DesignListKind
  name: string
  order: number
}

/** Company default line, managed on the Admin page. Projects copy these. */
export interface DesignDefault {
  id: Id
  kind: DesignListKind
  categoryId: Id
  /** Checklist lines belong to a phase. Prompts have none. */
  phase: DrawingPhase | null
  text: string
  /** Short how to or why, shown under the line */
  hint: string
  order: number
  /** Hidden defaults are not copied to new projects */
  hidden: boolean
}

/** One line on a project's drawing checklist or "Did you think about?" list */
export interface DrawingItem {
  id: Id
  projectId: Id
  kind: DesignListKind
  /** The company default it came from, null when added on this project */
  defaultId: Id | null
  categoryId: Id
  phase: DrawingPhase | null
  text: string
  hint: string
  order: number
  /** Removed on this project. Kept so the default is not offered again. */
  removed: boolean
  answer: DesignAnswer | null
  note: string
  /** Drawing set revision that was current when the line was checked */
  revisionId: Id | null
  /** Issue raised from a "no" */
  issueId: Id | null
  /** RFI raised from a "no" (draft in the RFI log until sent) */
  rfiId?: Id | null
  answeredById: Id | null
  answeredAt: ISODateTime | null
}

/** Per project drawing phase */
export interface DrawingStatus {
  projectId: Id
  phase: DrawingPhase
  updatedAt: ISODateTime
  updatedById: Id
}

// ---------- Project budgets ----------

/** Labor hours a signed change order adds to the budget, by work type */
export interface BudgetChangeOrderLabor {
  /** The CO document */
  documentId: Id
  hours: Partial<Record<TimeCategory, number>>
}

/**
 * The sold budget for a project, as estimating handed it over. Revenue comes
 * from the contract value and signed COs, equipment actuals from the D365
 * Items Required, and labor actuals from timesheets.
 */
export interface ProjectBudget {
  projectId: Id
  /** Blended cost per labor hour, USD */
  laborCostRate: number
  /** Sold labor hours by work type, before change orders */
  laborHours: Partial<Record<TimeCategory, number>>
  /** Sold equipment and material cost, before change orders */
  equipmentCost: number
  /** Freight, travel expenses, subcontractors */
  otherCost: number
  /** Hours booked in D365 before timesheets moved to the hub */
  priorHours: Partial<Record<TimeCategory, number>>
  priorHoursAsOf: ISODate | null
  changeOrderLabor: BudgetChangeOrderLabor[]
}

// ---------- Travel and expenses ----------

export const EXPENSE_CATEGORIES = ['Airfare', 'Hotel', 'Rental car', 'Mileage', 'Meals', 'Per diem', 'Parking and tolls', 'Materials', 'Other'] as const
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]
export type ExpenseStatus = 'Draft' | 'Submitted' | 'Approved' | 'Rejected'

export interface Expense {
  id: Id
  userId: Id
  /** null for overhead, e.g. a training trip */
  projectId: Id | null
  date: ISODate
  category: ExpenseCategory
  vendor: string
  /** US dollars. Mileage is miles times the rate. */
  amount: number
  miles: number | null
  note: string
  /** Receipt photo as a data URL, or null */
  receiptUrl: string | null
  /** Fields the receipt reader filled, for the "read from receipt" hint */
  readFromReceipt: boolean
  status: ExpenseStatus
  submittedAt: ISODateTime | null
  decidedById: Id | null
  decidedAt: ISODateTime | null
  decisionNote: string
  createdAt: ISODateTime
}

// ---------- Weekly client update email ----------

/** A weekly update email sent to the client, built from a published status report */
export interface ClientUpdate {
  id: Id
  projectId: Id
  statusReportId: Id | null
  subject: string
  body: string
  toContactIds: Id[]
  sentById: Id
  sentAt: ISODateTime
}

// ---------- Warranty, service and hypercare ----------

export type WarrantyCoverage = 'Diversified labor' | 'Manufacturer' | 'Extended service plan'

export interface Warranty {
  id: Id
  projectId: Id
  system: string
  coverage: WarrantyCoverage
  provider: string
  start: ISODate
  end: ISODate
  terms: string
}

export interface HandoffItem {
  key: string
  label: string
  done: boolean
  doneById: Id | null
  doneAt: ISODateTime | null
}

/** Closeout handoff from the project team to service, plus the hypercare window from D365 */
export interface ServiceHandoff {
  projectId: Id
  serviceLeadId: Id | null
  items: HandoffItem[]
  acceptedById: Id | null
  acceptedAt: ISODateTime | null
  /** Hypercare window, read from the D365 project (mocked) */
  hypercareStart: ISODate | null
  hypercareEnd: ISODate | null
  d365SyncedAt: ISODateTime | null
}

export type ServiceTicketStatus = 'Open' | 'Scheduled' | 'Resolved'

export interface ServiceTicket {
  id: Id
  projectId: Id
  number: string
  title: string
  system: string
  priority: IssuePriority
  status: ServiceTicketStatus
  reportedBy: string
  assigneeId: Id | null
  inWarranty: boolean
  openedAt: ISODateTime
  scheduledFor: ISODate | null
  resolvedAt: ISODateTime | null
}

// ---------- Lessons learned and project templates ----------

export const LESSON_PHASES = ['Sales handoff', 'Design', 'Procurement', 'Install', 'Commissioning', 'Closeout'] as const
export type LessonPhase = (typeof LESSON_PHASES)[number]

export interface Lesson {
  id: Id
  /** The job it came from, or null for a general lesson */
  projectId: Id | null
  title: string
  body: string
  phase: LessonPhase
  kind: 'Repeat' | 'Avoid'
  systems: string[]
  authorId: Id
  createdAt: ISODateTime
  /** People who found it useful */
  helpfulIds: Id[]
}

export const VENUE_TYPES = ['House of worship', 'Performing arts', 'Broadcast', 'Education and esports', 'Corporate'] as const
export type VenueType = (typeof VENUE_TYPES)[number]

/** A project setup saved from a past job, applied to start the next one */
export interface ProjectTemplate {
  id: Id
  name: string
  description: string
  venueType: VenueType
  sourceProjectId: Id | null
  checklistTemplateIds: Id[]
  /** Day offsets from the project start date */
  milestones: { name: string; startDay: number; endDay: number }[]
  risks: { title: string; category: RiskCategory; likelihood: number; impact: number; mitigation: string }[]
  lessonIds: Id[]
  createdById: Id
  createdAt: ISODateTime
}

// ---------- Floor plans and issue pins (extended #63) ----------

/** Where an issue sits on a floor plan sheet. x and y are fractions of the sheet, 0 to 1. */
export interface IssuePin {
  id: Id
  projectId: Id
  issueId: Id
  building: string
  floor: string
  x: number
  y: number
  createdAt: ISODateTime
  createdById: Id
}

// ---------- Closeout ----------

/** Deliverables in the closeout package, each filed to its DPC SharePoint folder */
export type CloseoutPackageKey = 'asbuilt' | 'om' | 'configs' | 'warranty'
export type CloseoutPackageStatus = 'Not started' | 'In progress' | 'Filed' | 'Sent'

export interface CloseoutPackageItem {
  key: CloseoutPackageKey
  label: string
  /** DPC folder number, for example 4310 */
  dpcFolder: string
  ownerId: Id | null
  status: CloseoutPackageStatus
  fileName: string | null
  filedById: Id | null
  filedAt: ISODateTime | null
  sentAt: ISODateTime | null
  /** Contacts or client users it went to */
  sentToIds: Id[]
}

/** A client signature on a training sign in sheet or the final acceptance */
export interface CloseoutSignature {
  /** Who we asked: a contact id or a client user id */
  requestedFromId: Id | null
  requestedById: Id | null
  requestedAt: ISODateTime | null
  signedName: string | null
  /** The client user who signed in the portal, or null when signed on site */
  signedById: Id | null
  /** The Diversified person who recorded an on site signature */
  recordedById: Id | null
  signedAt: ISODateTime | null
  note: string
}

export interface TrainingSession {
  id: Id
  system: string
  title: string
  date: ISODate
  hours: number
  trainerId: Id
  attendees: string[]
  signature: CloseoutSignature
}

export interface CloseoutTask {
  key: string
  label: string
  done: boolean
  doneById: Id | null
  doneAt: ISODateTime | null
}

/** One per project. Created on first use. */
export interface ProjectCloseout {
  projectId: Id
  package: CloseoutPackageItem[]
  training: TrainingSession[]
  /** Manual steps on the closeout checklist. Everything else is read from the project. */
  tasks: CloseoutTask[]
  finalAcceptance: CloseoutSignature
  /** Open punch items the owner accepted as exceptions, by issue id */
  exceptionIssueIds: Id[]
  closedAt: ISODateTime | null
  closedById: Id | null
  certificateFileName: string | null
}

// ---------- Client portal: invites, messages, training library ----------

/**
 * An invite to the portal for someone outside Diversified. Div staff never get
 * one: they sign in with Microsoft (onediversified.com only). requested: a client
 * asked for a colleague to be added and the PM has not approved it yet.
 */
export type PortalInviteStatus = 'requested' | 'pending' | 'accepted' | 'revoked' | 'expired'
export type PortalAudience = 'client' | 'contractor'

export interface PortalInvite {
  id: Id
  /** The secret in the invite link, /invite/:token */
  token: string
  email: string
  name: string
  company: string
  /** The org the person joins. Client invites use the project's client org. */
  orgId: Id | null
  audience: PortalAudience
  projectIds: Id[]
  /** Optional note from the inviter, shown on the invite page */
  message: string
  invitedById: Id
  /** Set when a client asked for this invite */
  requestedById: Id | null
  invitedAt: ISODateTime
  expiresAt: ISODateTime
  status: PortalInviteStatus
  /** One time sign in code sent by email, demo only shows it on screen */
  code: string | null
  acceptedAt: ISODateTime | null
  userId: Id | null
}

/** The project conversation between the client side and the Div team. */
export interface PortalMessage {
  id: Id
  projectId: Id
  authorId: Id
  body: string
  createdAt: ISODateTime
}

export type PortalResourceKind = 'video' | 'guide' | 'quick start'

/** Training videos, quick start cards and manuals the owner keeps after turnover. */
export interface PortalResource {
  id: Id
  projectId: Id
  kind: PortalResourceKind
  title: string
  system: string
  /** Video length in minutes, or page count for a guide */
  length: number
  /** When it was shared. null means it comes at training. */
  sharedAt: ISODate | null
  description: string
}

// ---------------------------------------------------------------- feature requests
export type FeatureRequestStatus = 'open' | 'planned' | 'in_progress' | 'done' | 'declined'

/** An idea for Project Hub that staff vote up or down. Score is ups minus downs. */
export interface FeatureRequest {
  id: Id
  authorId: Id | null
  title: string
  body: string
  status: FeatureRequestStatus
  statusNote: string | null
  statusBy: Id | null
  statusAt: string | null
  ups: number
  downs: number
  score: number
  commentCount: number
  createdAt: string
  updatedAt: string
}

/** One person's vote on a request: 1 up, -1 down. One per person per request. */
export interface FeatureVote {
  requestId: Id
  userId: Id
  value: 1 | -1
}

export interface FeatureComment {
  id: Id
  requestId: Id
  authorId: Id | null
  body: string
  createdAt: string
}
