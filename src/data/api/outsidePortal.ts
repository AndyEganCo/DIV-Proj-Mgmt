import { callCloudFunction, callCloudRpc } from '../cloud/sync'
import type { PortalAudience } from '../types'

/**
 * The client and contractor portal on the beta, on real data (Supabase). People outside
 * Diversified never read a table: every outside read here is a database function that returns
 * client safe fields for the projects they were invited to (supabase/migrations/*_outside_portal.sql).
 * Staff give and take away access through the Edge Function portal-access, which checks they can
 * edit the project. The demo keeps its own portal in portal.ts and portalHub.ts. These calls go to
 * the real server, so they skip the demo store's latency().
 */

export interface OutsideMe {
  staff: boolean
  /** Outside Diversified with access to at least one project */
  portal: boolean
  name: string
  email: string
}

export interface OutsideProjectSummary {
  id: string
  number: string
  name: string
  clientName: string | null
  siteAddress: string | null
  audience: PortalAudience
  openItems: number
  lastMessageAt: string | null
}

export interface OutsideTeamMember {
  name: string
  title: string
  role: string
  email: string
  pm: boolean
}

export interface OutsideItemUpdate {
  id: string
  body: string
  authorName: string
  createdAt: string
}

export interface OutsideItem {
  id: string
  /** T-0001 */
  number: string
  title: string
  description: string
  status: string
  priority: string
  dueDate: string | null
  closedDate: string | null
  location: string | null
  updatedAt: string
  updates: OutsideItemUpdate[]
}

export interface OutsideMessage {
  id: string
  body: string
  createdAt: string
  authorName: string
  side: 'diversified' | 'outside'
  /** Diversified, or the outside person's company */
  company: string
  mine: boolean
}

export interface OutsidePerson {
  name: string
  company: string
  audience: PortalAudience
  me: boolean
}

export interface OutsideProject {
  project: {
    id: string
    number: string
    name: string
    clientName: string | null
    siteAddress: string | null
  }
  audience: PortalAudience
  team: OutsideTeamMember[]
  items: OutsideItem[]
  messages: OutsideMessage[]
  people: OutsidePerson[]
}

/** Who the signed in person is to the portal. The server decides; the app only routes on it. */
export async function getOutsideMe(): Promise<OutsideMe> {
  return callCloudRpc<OutsideMe>('portal_me')
}

export async function listOutsideProjects(): Promise<OutsideProjectSummary[]> {
  return callCloudRpc<OutsideProjectSummary[]>('portal_projects')
}

export async function getOutsideProject(projectId: string): Promise<OutsideProject> {
  return callCloudRpc<OutsideProject>('portal_project', { pid: projectId })
}

/** The project conversation. Works for an outsider on the project and for Diversified staff. */
export async function listOutsideMessages(projectId: string): Promise<OutsideMessage[]> {
  return callCloudRpc<OutsideMessage[]>('portal_messages_for', {
    pid: projectId,
  })
}

/** Writes in the project conversation. Outsiders on the project, and the team and leads, may. */
export async function sendOutsideMessage(projectId: string, body: string): Promise<OutsideMessage[]> {
  const clean = body.trim()
  if (!clean) throw new Error('Write a message first')
  if (clean.length > 4000) throw new Error('Keep a message under 4000 characters')
  return callCloudRpc<OutsideMessage[]>('portal_send_message', {
    pid: projectId,
    body: clean,
  })
}

// ---------------------------------------------------------------- staff side

export interface PortalAccessPerson {
  userId: string
  name: string
  email: string
  company: string
  audience: PortalAudience
  invitedBy: string
  invitedAt: string
  lastEmailAt: string | null
  signedInAt: string | null
  signInOff: boolean
}

export type PortalAccessStatus = 'invited' | 'joined' | 'off'

/** Invited until they first sign in. Off when their sign in was turned off. */
export function portalAccessStatus(p: Pick<PortalAccessPerson, 'signedInAt' | 'signInOff'>): PortalAccessStatus {
  if (p.signInOff) return 'off'
  return p.signedInAt ? 'joined' : 'invited'
}

export async function listPortalAccess(projectId: string): Promise<PortalAccessPerson[]> {
  return callCloudRpc<PortalAccessPerson[]>('portal_access', {
    pid: projectId,
  })
}

/** Only the server decides, but the tab hides what the person cannot do. */
export async function canManagePortal(projectId: string): Promise<boolean> {
  return callCloudRpc<boolean>('portal_can_manage', { pid: projectId })
}

export interface PortalInviteInput {
  projectId: string
  email: string
  name: string
  company: string
  audience: PortalAudience
  note?: string
}

const STAFF_EMAIL = /@([a-z0-9-]+\.)*onediversified\.com$/i

/** The same checks the server makes, so people see the problem before they send. */
export function portalInviteProblem(input: Omit<PortalInviteInput, 'projectId'>): string | null {
  const email = input.email.trim()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'Enter a full email address'
  if (STAFF_EMAIL.test(email)) return 'Diversified people join the project team, not the portal'
  if (!input.name.trim()) return 'Enter their name'
  if (!input.company.trim()) return 'Enter their company'
  return null
}

export async function invitePortalPerson(input: PortalInviteInput): Promise<{ userId: string; emailed: boolean; already: boolean }> {
  const problem = portalInviteProblem(input)
  if (problem) throw new Error(problem)
  return callCloudFunction('portal-access', {
    action: 'invite',
    projectId: input.projectId,
    email: input.email.trim().toLowerCase(),
    name: input.name.trim(),
    company: input.company.trim(),
    audience: input.audience,
    note: input.note?.trim() ?? '',
  })
}

export async function resendPortalInvite(projectId: string, userId: string): Promise<void> {
  await callCloudFunction('portal-access', {
    action: 'resend',
    projectId,
    userId,
  })
}

export async function removePortalPerson(projectId: string, userId: string): Promise<{ removed: boolean; signInOff: boolean }> {
  return callCloudFunction('portal-access', {
    action: 'remove',
    projectId,
    userId,
  })
}
