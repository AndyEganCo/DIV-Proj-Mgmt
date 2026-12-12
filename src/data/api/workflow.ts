import { newId } from '../store'
import type { Contact, DemoDatabase, Id, PartyRef, User, WorkflowMessage } from '../types'

/**
 * Shared pieces of the RFI and submittal workflows: who someone is, who to
 * notify, thread entries and the audit trail.
 */

export interface PartyInfo extends PartyRef {
  name: string
  /** Company for an outside contact, Diversified for a Div user */
  company: string
  /** Role or title */
  role: string
  email: string
  /** True for a Div user. Div has the ball when this is true. */
  internal: boolean
}

export function partyInfo(db: DemoDatabase, ref: PartyRef | null | undefined): PartyInfo | null {
  if (!ref) return null
  if (ref.kind === 'user') {
    const u = db.users.find((x) => x.id === ref.id)
    return u ? { ...ref, name: u.name, company: 'Diversified', role: u.title, email: u.email, internal: true } : null
  }
  const c = db.contacts.find((x) => x.id === ref.id)
  return c ? { ...ref, name: c.name, company: c.company, role: c.role, email: c.email, internal: false } : null
}

export const partyName = (db: DemoDatabase, ref: PartyRef | null | undefined) => partyInfo(db, ref)?.name ?? ''

export const sameParty = (a: PartyRef | null | undefined, b: PartyRef | null | undefined) => !!a && !!b && a.kind === b.kind && a.id === b.id

export const userRef = (u: Pick<User, 'id'> | Id): PartyRef => ({ kind: 'user', id: typeof u === 'string' ? u : u.id })
export const contactRef = (c: Pick<Contact, 'id'> | Id): PartyRef => ({ kind: 'contact', id: typeof c === 'string' ? c : c.id })

/** Ids for notify(): users get in app plus their channels, contacts get email. */
export const recipientIds = (...refs: (PartyRef | null | undefined)[]) => refs.filter((r): r is PartyRef => !!r).map((r) => r.id)

export function addMessage(db: DemoDatabase, input: Omit<WorkflowMessage, 'id' | 'createdAt' | 'attachments'> & { attachments?: WorkflowMessage['attachments']; createdAt?: string }) {
  const message: WorkflowMessage = { attachments: [], createdAt: new Date().toISOString(), ...input, id: newId('wm') }
  db.workflowMessages.push(message)
  return message
}

export function audit(
  db: DemoDatabase,
  entry: { entity: 'rfi' | 'submittal'; entityId: Id; projectId: Id; actorId: Id; action: string; field?: string; oldValue?: string | null; newValue?: string | null; at?: string },
) {
  db.activity.push({ id: newId('a'), at: new Date().toISOString(), ...entry })
}

/** Business days are close enough as calendar days in the demo: 7 for an RFI answer, 14 for a submittal review. */
export const RFI_TURNAROUND_DAYS = 7
export const SUBMITTAL_TURNAROUND_DAYS = 14

/** Attachments over this size are kept as a mock SharePoint link instead of a data URL, so the demo store stays small. */
export const MAX_INLINE_ATTACHMENT = 300_000

export interface MessageView extends WorkflowMessage {
  authorName: string
  authorCompany: string
  authorInternal: boolean
  loggedByName: string | null
}

export function messageViews(db: DemoDatabase, kind: 'rfi' | 'submittal', itemId: Id): MessageView[] {
  return db.workflowMessages
    .filter((m) => m.itemKind === kind && m.itemId === itemId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((m) => {
      const a = partyInfo(db, m.author)
      return {
        ...m,
        authorName: a?.name ?? 'Unknown',
        authorCompany: a?.company ?? '',
        authorInternal: a?.internal ?? false,
        loggedByName: m.loggedById ? (db.users.find((u) => u.id === m.loggedById)?.name ?? null) : null,
      }
    })
}

/** People offered in To, CC and reviewer pickers: the project team, then outside contacts. */
export function partyOptions(db: DemoDatabase, projectId: Id): PartyInfo[] {
  const teamIds = new Set(db.projectMembers.filter((m) => m.projectId === projectId && m.role !== 'client').map((m) => m.userId))
  const team = db.users
    .filter((u) => teamIds.has(u.id))
    .map((u) => partyInfo(db, userRef(u))!)
    .sort((a, b) => a.name.localeCompare(b.name))
  const contacts = db.contacts.map((c) => partyInfo(db, contactRef(c))!).sort((a, b) => a.company.localeCompare(b.company) || a.name.localeCompare(b.name))
  return [...team, ...contacts]
}

export interface ActivityView {
  id: Id
  action: string
  field?: string
  oldValue?: string | null
  newValue?: string | null
  actorName: string
  at: string
}

export function activityViews(db: DemoDatabase, entity: 'rfi' | 'submittal', id: Id): ActivityView[] {
  return db.activity
    .filter((a) => a.entity === entity && a.entityId === id)
    .sort((a, b) => b.at.localeCompare(a.at))
    .map((a) => ({
      id: a.id,
      action: a.action,
      field: a.field,
      oldValue: a.oldValue,
      newValue: a.newValue,
      actorName: db.users.find((u) => u.id === a.actorId)?.name ?? db.contacts.find((c) => c.id === a.actorId)?.name ?? 'Someone',
      at: a.at,
    }))
}
