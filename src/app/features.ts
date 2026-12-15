import { edition, type Edition } from '@/lib/edition'

/**
 * Feature switches. On the beta, a feature shows only once it works on real data, one at a
 * time. A switched off feature has no route, no nav item, no project tab and no link to it.
 * The demo build (and the test suite) keeps every feature on.
 *
 * To turn a feature on for the beta: make it work on real data, then set `beta: true`.
 * Features marked `microsoft` need Microsoft access (Graph, SharePoint, D365, Teams,
 * Outlook) and stay off until IT approves it.
 */
export const FEATURES = {
  // Hub screens
  issues: { label: 'Issues', beta: true },
  issueImport: { label: 'Excel tracker import', beta: true },
  // Reads only what the person already loaded, which row level security decides
  issueExport: { label: 'Excel export of issue lists', beta: true },
  // Photos live in the private Supabase Storage bucket issue-photos, readable by project members only
  issuePhotos: { label: 'Issue photos', beta: true },
  // Chrome sends speech to Google to transcribe it: off until that is cleared for real project data
  voiceIssue: { label: 'Speak an issue', beta: false },
  myWork: { label: 'My work', beta: true },
  dashboard: { label: 'Dashboard', beta: false },
  forecast: { label: 'Forecast', beta: false, microsoft: true },
  projects: { label: 'Projects list and overview', beta: false },
  // The beta's projects page: a plain list, and admins add or update projects from a D365 export
  projectList: { label: 'Projects list and D365 export import', beta: true },
  newProjects: { label: 'New projects (sales handoff)', beta: false, microsoft: true },
  schedule: { label: 'Team schedule', beta: true },
  timesheets: { label: 'Timesheets', beta: false },
  expenses: { label: 'Expenses', beta: false },
  shipping: { label: 'Shipping', beta: false, microsoft: true },
  // Project Purchase orders and Shipping tabs on real data (public.purchase_orders, po_lines, shipments).
  // POs are entered by hand until D365 is connected; the team adds tracking numbers to them.
  purchaseOrders: { label: 'Project purchase orders and shipment tracking', beta: true },
  // Vendor emails staff forward to projects@divprojmgmt.com (public.project_emails, Edge Function
  // inbound-email). Shows on the Shipping tab; emails with no known project go to Admin > Email inbox.
  emailIntake: { label: 'Forwarded vendor emails', beta: true },
  // Server triggers add them (public.notifications); a morning digest email lists the unread ones
  notifications: { label: 'Notifications', beta: true },
  outbox: { label: 'Email and Teams outbox', beta: false, microsoft: true },
  lessons: { label: 'Lessons learned', beta: false },
  roadmap: { label: 'Roadmap', beta: false },
  admin: { label: 'Admin: users, teams, project teams, projects, holidays, views, audit log', beta: true },
  adminSettings: { label: 'Admin (demo): lists, people, views, reminders, drawing defaults', beta: false },
  search: { label: 'Global search', beta: false },
  emailSettings: { label: 'Email notification settings', beta: true },
  profile: { label: 'Profile page', beta: true },
  // Staff only (RLS: private.is_staff); one vote per person; admins set status
  featureRequests: { label: 'Feature requests board', beta: true },
  calendarSync: { label: 'Calendar feeds', beta: false, microsoft: true },
  portal: { label: 'Client portal', beta: false },
  // Clients and contractors by invite only: they read nothing from the tables, only the portal
  // database functions (supabase/migrations/*_outside_portal.sql). Staff invite from a project's
  // Client portal tab; the invite is the approval (rate limited in portal-access).
  outsidePortal: { label: 'Client and contractor portal (invite only)', beta: true },
  tour: { label: 'Guided demo tour', beta: false },
  d365Sync: { label: 'D365 team and project sync', beta: false, microsoft: true },
  demoTools: { label: 'Demo sign in and reset', beta: false },
  // Project tabs
  punch: { label: 'Punch list', beta: false },
  // Install and commissioning checklists (public.checklists). The server merges tasks and checks sign offs.
  checklists: { label: 'Checklists', beta: true },
  // Task photos need their own Storage bucket first; the demo keeps them in the browser
  checklistPhotos: { label: 'Checklist task photos', beta: false },
  siteLogs: { label: 'Daily logs', beta: false },
  projectSchedule: { label: 'Project schedule', beta: false },
  drawings: { label: 'Drawings', beta: false },
  plans: { label: 'Floor plans', beta: false },
  // Agenda from open issues (no table of its own), minutes in public.meeting_minutes
  meeting: { label: 'Meeting agenda and minutes', beta: true },
  // The weekly agenda email to the team. Off on the beta: no emails beyond the allowlist yet
  meetingDigest: { label: 'Meeting agenda email to the team', beta: false },
  // public.rfis and public.workflow_messages: the server numbers each RFI; attachments stay off on the beta
  rfis: { label: 'RFIs', beta: true },
  // Files on RFI questions and answers: off on the beta until they have their own private Storage bucket
  rfiFiles: { label: 'Files on RFIs', beta: false },
  submittals: { label: 'Submittals', beta: false },
  documents: { label: 'Documents', beta: false, microsoft: true },
  generate: { label: 'Generate documents', beta: false },
  equipment: { label: 'Equipment (D365 IR)', beta: false, microsoft: true },
  changeOrders: { label: 'Change orders', beta: false },
  budget: { label: 'Budget', beta: false, microsoft: true },
  // Weekly report on real data (public.status_reports). Financials stay off until D365 is reached.
  statusReports: { label: 'Status report', beta: true },
  risks: { label: 'Risks', beta: false },
  labels: { label: 'QR labels', beta: false },
  closeout: { label: 'Closeout', beta: false },
  service: { label: 'Warranty and service', beta: false },
} as const satisfies Record<string, { label: string; beta: boolean; microsoft?: boolean }>

export type FeatureKey = keyof typeof FEATURES

/** Whether a feature is on in a given build. */
export function featureOnIn(edition: Edition, key: FeatureKey): boolean {
  return edition === 'demo' || FEATURES[key].beta
}

/** Whether a feature is on in this build. */
export const featureOn = (key: FeatureKey) => featureOnIn(edition(), key)

/** Where the app opens, and where unknown or switched off paths land. */
export function homePathIn(edition: Edition): string {
  return featureOnIn(edition, 'myWork') ? '/home' : '/issues'
}

export const homePath = () => homePathIn(edition())
