import { latency, read } from '../store'
import type { Id } from '../types'
import { fetchInboxEmails, fetchProjectEmails, projectEmailFileUrl, projectEmailsAvailable, updateProjectEmail, type ProjectEmailRow } from '../cloud/projectEmails'
import { samePoNumber } from '../../../supabase/functions/inbound-email/extract.ts'
import { normalizeTracking } from './purchasing'

/** The address staff forward vendor emails to. The project number goes in the subject. */
export const PROJECTS_INBOX = 'projects@divprojmgmt.com'

export type ProjectEmail = ProjectEmailRow

export interface TrackingSuggestion {
  number: string
  carrier: string
  /** A PO on the project that the email names, when there is one */
  poId: Id | null
  poNumber: string | null
  /** The number is already on one of the project's POs */
  onPo: string | null
}

export interface ProjectEmailView extends ProjectEmail {
  suggestions: TrackingSuggestion[]
  /** PO numbers in the email that match a PO on the project */
  matchedPos: { id: Id; number: string }[]
}

/** Emails filed under a project, newest first, with tracking numbers matched to its POs. */
export async function listProjectEmails(projectId: Id): Promise<ProjectEmailView[]> {
  await latency()
  if (!projectEmailsAvailable()) return []
  const rows = await fetchProjectEmails(projectId)
  return rows.map((row) => viewEmail(row, projectId))
}

export function viewEmail(row: ProjectEmail, projectId: Id): ProjectEmailView {
  const db = read()
  const pos = db.purchaseOrders.filter((p) => p.projectId === projectId)
  const matchedPos = pos.filter((p) => (row.found.poNumbers ?? []).some((n) => samePoNumber(n, p.number))).map((p) => ({ id: p.id, number: p.number }))
  const single = matchedPos.length === 1 ? matchedPos[0] : null
  const suggestions = (row.found.tracking ?? []).map((t) => {
    const n = normalizeTracking(t.number)
    const s = db.shipments.find((x) => normalizeTracking(x.trackingNumber) === n && pos.some((p) => p.id === x.poId))
    return {
      number: t.number,
      carrier: t.carrier,
      poId: single?.id ?? null,
      poNumber: single?.number ?? null,
      onPo: s ? (pos.find((p) => p.id === s.poId)?.number ?? null) : null,
    }
  })
  return { ...row, suggestions, matchedPos }
}

/** The admin inbox: emails with no project number, or one the hub does not know. */
export async function listInboxEmails(): Promise<ProjectEmail[]> {
  await latency()
  if (!projectEmailsAvailable()) return []
  return fetchInboxEmails()
}

export async function setProjectEmailStatus(id: string, status: ProjectEmail['status']): Promise<void> {
  await latency()
  await updateProjectEmail(id, { status })
}

/** Admins only: file an inbox email under a project. */
export async function fileInboxEmail(id: string, projectId: Id): Promise<void> {
  await latency()
  await updateProjectEmail(id, { project_id: projectId, status: 'new' })
}

export async function openProjectEmailFile(path: string): Promise<string> {
  await latency()
  return projectEmailFileUrl(path)
}
