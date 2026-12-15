import { latency, read } from '../store'
import type { Id } from '../types'
import { fetchInboxEmails, fetchProjectEmails, projectEmailFileUrl, projectEmailsAvailable, updateProjectEmail, type ProjectEmailRow } from '../cloud/projectEmails'
import { samePoNumber, surePoNumbers, vendorIn } from '../../../supabase/functions/inbound-email/extract.ts'
import { normalizeTracking } from './purchasing'
import { cloudConfigured, reloadFromCloud } from '../cloud/sync'

/** The address staff forward vendor emails to. The project number goes in the subject. */
export const PROJECTS_INBOX = 'projects@divprojecthub.com'

export type ProjectEmail = ProjectEmailRow

export interface TrackingSuggestion {
  number: string
  carrier: string
  /** A PO on the project that the email names, when there is one */
  poId: Id | null
  poNumber: string | null
  /** Where the number already is: a PO number, 'no PO' for tracking on the project with no PO, or null */
  onPo: string | null
}

export interface ProjectEmailView extends ProjectEmail {
  suggestions: TrackingSuggestion[]
  /** PO numbers in the email that match a PO on the project */
  matchedPos: { id: Id; number: string }[]
  /** PO numbers written as PO-0012345 that the project does not have yet, to add in one click */
  newPos: string[]
  /** The vendor, from the first outside address in the forwarded chain */
  vendor: string | null
}

/** Emails filed under a project, newest first, with tracking numbers matched to its POs. */
export async function listProjectEmails(projectId: Id): Promise<ProjectEmailView[]> {
  await latency()
  if (!projectEmailsAvailable()) return []
  const rows = await fetchProjectEmails(projectId)
  // The receiver adds POs and tracking on the server. When an email names tracking this browser
  // has not loaded yet, load from the cloud once so the Shipping tab shows it.
  const db = read()
  const missing = rows.filter(
    (r) => !checkedEmails.has(r.id) && (r.found.tracking ?? []).some((t) => !db.shipments.some((x) => normalizeTracking(x.trackingNumber) === normalizeTracking(t.number))),
  )
  rows.forEach((r) => checkedEmails.add(r.id))
  if (missing.length && cloudConfigured()) await reloadFromCloud()
  return rows.map((row) => viewEmail(row, projectId))
}

/** Emails already looked at for server added tracking in this session */
const checkedEmails = new Set<string>()

export function viewEmail(row: ProjectEmail, projectId: Id): ProjectEmailView {
  const db = read()
  const pos = db.purchaseOrders.filter((p) => p.projectId === projectId)
  const matchedPos = pos.filter((p) => (row.found.poNumbers ?? []).some((n) => samePoNumber(n, p.number))).map((p) => ({ id: p.id, number: p.number }))
  const single = matchedPos.length === 1 ? matchedPos[0] : null
  const suggestions = (row.found.tracking ?? []).map((t) => {
    const n = normalizeTracking(t.number)
    const s = db.shipments.find(
      (x) => normalizeTracking(x.trackingNumber) === n && (x.poId ? pos.some((p) => p.id === x.poId) : x.projectId === projectId),
    )
    return {
      number: t.number,
      carrier: t.carrier,
      poId: single?.id ?? null,
      poNumber: single?.number ?? null,
      onPo: s ? (s.poId ? (pos.find((p) => p.id === s.poId)?.number ?? null) : 'no PO') : null,
    }
  })
  const text = `${row.subject}\n${row.body_text}`
  const newPos = surePoNumbers(text).filter((n) => !pos.some((p) => samePoNumber(n, p.number)))
  return { ...row, suggestions, matchedPos, newPos, vendor: vendorIn(row.body_text) }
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
