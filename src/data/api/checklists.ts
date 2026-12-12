import { itemsFromTemplate } from '../seed/checklists'
import { latency, newId, read, write } from '../store'
import type {
  Checklist,
  ChecklistItem,
  ChecklistResult,
  ChecklistSignoff,
  ChecklistSignoffRole,
  ChecklistTemplate,
  DemoDatabase,
  Id,
  Issue,
  IssueStatus,
  Location,
  Project,
  ProjectMember,
  User,
} from '../types'
import { MAX_DATA_URL_LENGTH } from './attachments'
import { createIssue, issueNumber } from './issues'
import { notify } from './notify'
import { requireCurrentUser } from './session'

// ---------- Pure rules (tested directly) ----------

export interface ChecklistProgress {
  total: number
  passed: number
  failed: number
  na: number
  /** Lines with no result yet */
  open: number
  /** Lines with any result */
  checked: number
  /** Failed lines with no issue logged yet */
  failsWithoutIssue: number
  /**
   * Percent complete. A line is complete when it passed or is N/A. A failed
   * line is checked but not complete until it is fixed and retested. Rounded
   * down so a room never shows 100 with work left.
   */
  percent: number
}

export function checklistProgress(items: Pick<ChecklistItem, 'result' | 'issueId'>[]): ChecklistProgress {
  const total = items.length
  const passed = items.filter((i) => i.result === 'pass').length
  const failed = items.filter((i) => i.result === 'fail').length
  const na = items.filter((i) => i.result === 'na').length
  const checked = passed + failed + na
  return {
    total,
    passed,
    failed,
    na,
    open: total - checked,
    checked,
    failsWithoutIssue: items.filter((i) => i.result === 'fail' && !i.issueId).length,
    percent: total === 0 ? 0 : Math.floor(((passed + na) / total) * 100),
  }
}

export const SIGNOFF_ROLES: ChecklistSignoffRole[] = ['lead', 'de', 'pm']
export const SIGNOFF_LABEL: Record<ChecklistSignoffRole, string> = {
  lead: 'Install lead',
  de: 'Design engineer',
  pm: 'Project manager',
}

export type ChecklistStatus = 'Not started' | 'In progress' | 'Needs fixes' | 'Ready for sign off' | 'Signing' | 'Signed off'

/** The parts of a checklist the rules read. */
export interface ChecklistState {
  items: Pick<ChecklistItem, 'result' | 'issueId'>[]
  signoffs: (Pick<ChecklistSignoff, 'role'> & Partial<ChecklistSignoff>)[]
}

export function checklistStatus(c: ChecklistState): ChecklistStatus {
  const p = checklistProgress(c.items)
  if (SIGNOFF_ROLES.every((r) => c.signoffs.some((s) => s.role === r))) return 'Signed off'
  if (c.signoffs.length) return 'Signing'
  if (p.checked === 0) return 'Not started'
  if (p.open > 0) return 'In progress'
  if (p.failsWithoutIssue > 0) return 'Needs fixes'
  return 'Ready for sign off'
}

/**
 * Whether a person may sign a checklist in a role. Every line needs a result,
 * every failed line needs a logged issue, and roles sign in order: install
 * lead, then DE, then PM. Admins may sign any role.
 */
export function canSignOff(
  user: Pick<User, 'id' | 'appRole'>,
  role: ChecklistSignoffRole,
  checklist: ChecklistState,
  members: Pick<ProjectMember, 'userId' | 'role'>[],
  project: Pick<Project, 'pmId'>,
): { ok: true } | { ok: false; reason: string } {
  const p = checklistProgress(checklist.items)
  if (checklist.signoffs.some((s) => s.role === role)) return { ok: false, reason: 'Already signed' }
  if (p.open > 0) return { ok: false, reason: `${p.open} ${p.open === 1 ? 'line needs' : 'lines need'} a result first` }
  if (p.failsWithoutIssue > 0)
    return { ok: false, reason: `Log an issue for ${p.failsWithoutIssue === 1 ? 'the failed line' : `all ${p.failsWithoutIssue} failed lines`} first` }
  const earlier = SIGNOFF_ROLES.slice(0, SIGNOFF_ROLES.indexOf(role)).find((r) => !checklist.signoffs.some((s) => s.role === r))
  if (earlier) return { ok: false, reason: `Waiting on the ${SIGNOFF_LABEL[earlier].toLowerCase()}` }
  if (user.appRole === 'admin') return { ok: true }
  const holds = role === 'pm' ? project.pmId === user.id || members.some((m) => m.userId === user.id && m.role === 'pm') : members.some((m) => m.userId === user.id && m.role === role)
  return holds ? { ok: true } : { ok: false, reason: `Only the ${SIGNOFF_LABEL[role].toLowerCase()} on the team can sign` }
}

// ---------- Reads ----------

export interface ChecklistSummary {
  checklist: Checklist
  location: Location | null
  progress: ChecklistProgress
  status: ChecklistStatus
}

const summarize = (db: DemoDatabase, c: Checklist): ChecklistSummary => ({
  checklist: c,
  location: db.locations.find((l) => l.id === c.locationId) ?? null,
  progress: checklistProgress(c.items),
  status: checklistStatus(c),
})

export async function listChecklistTemplates(): Promise<ChecklistTemplate[]> {
  await latency()
  return read().checklistTemplates
}

export async function listChecklists(projectId: Id): Promise<ChecklistSummary[]> {
  await latency()
  const db = read()
  return db.checklists.filter((c) => c.projectId === projectId).map((c) => summarize(db, c))
}

export interface ChecklistLinkedIssue {
  id: Id
  number: string
  title: string
  status: IssueStatus
}

export interface ChecklistDetail extends ChecklistSummary {
  project: Project
  template: ChecklistTemplate | null
  /** Issues logged from failed lines, by issue id */
  issues: Record<Id, ChecklistLinkedIssue>
  users: Record<Id, User>
  /** Sign off rule for the signed in person, per role */
  signoffRules: Record<ChecklistSignoffRole, { ok: true } | { ok: false; reason: string }>
}

export async function getChecklist(id: Id): Promise<ChecklistDetail | null> {
  await latency()
  const db = read()
  const c = db.checklists.find((x) => x.id === id)
  if (!c) return null
  const project = db.projects.find((p) => p.id === c.projectId)!
  const members = db.projectMembers.filter((m) => m.projectId === c.projectId)
  const me = requireCurrentUser()
  const issues: Record<Id, ChecklistLinkedIssue> = {}
  c.items.forEach((item) => {
    const issue = item.issueId ? db.issues.find((i) => i.id === item.issueId) : null
    if (issue) issues[issue.id] = { id: issue.id, number: issueNumber(issue.seq), title: issue.title, status: issue.status }
  })
  const userIds = new Set([...c.signoffs.map((s) => s.userId), ...c.items.map((i) => i.updatedById ?? ''), c.createdById])
  const users = Object.fromEntries(db.users.filter((u) => userIds.has(u.id)).map((u) => [u.id, u]))
  return {
    ...summarize(db, c),
    project,
    template: db.checklistTemplates.find((t) => t.id === c.templateId) ?? null,
    issues,
    users,
    signoffRules: Object.fromEntries(SIGNOFF_ROLES.map((r) => [r, canSignOff(me, r, c, members, project)])) as ChecklistDetail['signoffRules'],
  }
}

export interface RoomProgress {
  key: string
  locationId: Id | null
  room: string
  building: string
  checklists: number
  progress: ChecklistProgress
}

export interface ProjectChecklistSummary {
  checklists: number
  signedOff: number
  progress: ChecklistProgress
  rooms: RoomProgress[]
}

/** Roll up every checklist on a project, overall and per room. */
export function summarizeProjectChecklists(checklists: Checklist[], locations: Location[]): ProjectChecklistSummary {
  const byRoom = new Map<string, { location: Location | null; items: ChecklistItem[]; count: number }>()
  for (const c of checklists) {
    const key = c.locationId ?? 'none'
    const entry = byRoom.get(key) ?? { location: locations.find((l) => l.id === c.locationId) ?? null, items: [], count: 0 }
    entry.items.push(...c.items)
    entry.count += 1
    byRoom.set(key, entry)
  }
  const rooms = [...byRoom.entries()]
    .map(([key, e]) => ({
      key,
      locationId: e.location?.id ?? null,
      room: e.location?.room ?? 'No room',
      building: e.location?.building ?? '',
      checklists: e.count,
      progress: checklistProgress(e.items),
    }))
    .sort((a, b) => a.building.localeCompare(b.building) || a.room.localeCompare(b.room))
  return {
    checklists: checklists.length,
    signedOff: checklists.filter((c) => checklistStatus(c) === 'Signed off').length,
    progress: checklistProgress(checklists.flatMap((c) => c.items)),
    rooms,
  }
}

export async function getProjectChecklistSummary(projectId: Id): Promise<ProjectChecklistSummary> {
  await latency()
  const db = read()
  return summarizeProjectChecklists(
    db.checklists.filter((c) => c.projectId === projectId),
    db.locations.filter((l) => l.projectId === projectId),
  )
}

// ---------- Writes ----------

function where(db: DemoDatabase, c: Checklist) {
  const room = db.locations.find((l) => l.id === c.locationId)?.room
  return [room, c.scope].filter(Boolean).join(', ') || 'no room'
}

const link = (c: Checklist) => `/projects/${c.projectId}/checklists/${c.id}`

function audit(db: DemoDatabase, c: Checklist, actorId: Id, action: string, field?: string, oldValue?: string | null, newValue?: string | null) {
  db.activity.push({ id: newId('a'), entity: 'checklist', entityId: c.id, projectId: c.projectId, actorId, action, field, oldValue, newValue, at: new Date().toISOString() })
}

export interface ApplyTemplateInput {
  projectId: Id
  templateId: Id
  locationId: Id | null
  scope?: string
}

export async function applyChecklistTemplate(input: ApplyTemplateInput): Promise<Checklist> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const tpl = db.checklistTemplates.find((t) => t.id === input.templateId)
    if (!tpl) throw new Error('Template not found')
    if (!db.projects.some((p) => p.id === input.projectId)) throw new Error('Project not found')
    if (input.locationId && !db.locations.some((l) => l.id === input.locationId && l.projectId === input.projectId)) throw new Error('Room not found')
    const nowIso = new Date().toISOString()
    const checklist: Checklist = {
      id: newId('cl'),
      projectId: input.projectId,
      templateId: tpl.id,
      name: tpl.name,
      category: tpl.category,
      locationId: input.locationId,
      scope: input.scope?.trim() ?? '',
      items: itemsFromTemplate(tpl),
      signoffs: [],
      createdAt: nowIso,
      createdById: me.id,
      updatedAt: nowIso,
    }
    db.checklists.push(checklist)
    audit(db, checklist, me.id, 'created', 'template', null, tpl.name)
    return checklist
  })
}

export interface ChecklistLinePatch {
  /** null clears the result */
  result?: ChecklistResult | null
  note?: string
  /** null removes the photo */
  photo?: { name: string; url: string } | null
}

const RESULT_LABEL: Record<ChecklistResult, string> = { pass: 'Pass', fail: 'Fail', na: 'N/A' }

export async function updateChecklistLine(checklistId: Id, itemId: Id, patch: ChecklistLinePatch): Promise<ChecklistItem> {
  await latency()
  const me = requireCurrentUser()
  if (patch.photo && patch.photo.url.length > MAX_DATA_URL_LENGTH) throw new Error('That photo is too large. Try again and it will be resized.')
  return write((db) => {
    const c = db.checklists.find((x) => x.id === checklistId)
    if (!c) throw new Error('Checklist not found')
    const item = c.items.find((i) => i.id === itemId)
    if (!item) throw new Error('Line not found')
    const before = { ...item }
    const nowIso = new Date().toISOString()
    if (patch.result !== undefined) item.result = patch.result
    if (patch.note !== undefined) item.note = patch.note
    if (patch.photo !== undefined) item.photo = patch.photo
    item.updatedAt = nowIso
    item.updatedById = me.id
    c.updatedAt = nowIso

    const label = (r: ChecklistResult | null) => (r ? RESULT_LABEL[r] : null)
    if (before.result !== item.result) audit(db, c, me.id, 'updated', `line:${item.text}`, label(before.result), label(item.result))
    if (before.note !== item.note) audit(db, c, me.id, 'updated', `note:${item.text}`, before.note || null, item.note || null)
    if ((before.photo?.url ?? null) !== (item.photo?.url ?? null)) audit(db, c, me.id, 'updated', `photo:${item.text}`, before.photo?.name ?? null, item.photo?.name ?? null)

    // A changed result means the signed checklist no longer matches what was signed
    if (before.result !== item.result && c.signoffs.length) {
      audit(db, c, me.id, 'signoffs cleared', 'signoffs', c.signoffs.map((s) => SIGNOFF_LABEL[s.role]).join(', '), null)
      c.signoffs = []
    }

    if (item.result === 'fail' && before.result !== 'fail') {
      const project = db.projects.find((p) => p.id === c.projectId)!
      notify(db, {
        event: 'checklist.failed',
        recipientIds: [project.pmId],
        actorId: me.id,
        title: `${project.code} ${c.name} failed a line in ${where(db, c)}`,
        body: `${me.name}: ${item.text}`,
        link: link(c),
        projectId: c.projectId,
      })
    }
    return item
  })
}

/** Short issue title from a failed line: the person's note when there is one, else the step. */
export function issueTitleForLine(c: Pick<Checklist, 'name'>, item: Pick<ChecklistItem, 'text' | 'note'>, room?: string) {
  const firstSentence = item.note.split(/(?<=\.)\s/)[0]?.replace(/\.$/, '').trim()
  const base = firstSentence && firstSentence.length <= 80 ? firstSentence : `${c.name} failed: ${item.text}`
  const withRoom = room && !base.toLowerCase().includes(room.toLowerCase()) ? `${room}: ${base}` : base
  return withRoom.length > 120 ? `${withRoom.slice(0, 117)}...` : withRoom
}

/**
 * One tap from a failed line to a tracked issue. The issue is prefilled from
 * the template's system and area, the room, the note and the photo, and stays
 * linked both ways so the line shows the issue and the issue shows the line.
 */
export async function logIssueFromChecklistLine(checklistId: Id, itemId: Id): Promise<Issue> {
  await latency()
  const db0 = read()
  const c = db0.checklists.find((x) => x.id === checklistId)
  if (!c) throw new Error('Checklist not found')
  const item = c.items.find((i) => i.id === itemId)
  if (!item) throw new Error('Line not found')
  if (item.result !== 'fail') throw new Error('Only a failed line can become an issue')
  if (item.issueId) throw new Error('An issue is already logged for this line')
  const tpl = db0.checklistTemplates.find((t) => t.id === c.templateId)
  const location = db0.locations.find((l) => l.id === c.locationId)
  const members = db0.projectMembers.filter((m) => m.projectId === c.projectId)
  const lead = members.find((m) => m.role === 'lead')?.userId ?? null
  const place = [location?.room, c.scope].filter(Boolean).join(', ')

  const issue = await createIssue({
    projectId: c.projectId,
    title: issueTitleForLine(c, item, location?.room),
    description: [`Failed on the ${c.name} checklist${place ? `, ${place}` : ''}.`, `Step: ${item.text}`, item.note].filter(Boolean).join('\n\n'),
    activityArea: tpl?.activityArea ?? '',
    system: tpl?.system ?? '',
    reason: 'Risk',
    locationId: c.locationId,
    priority: 'High',
    assigneeId: lead,
    nextStep: 'Fix and retest, then mark the checklist line passed',
    meetingAgenda: true,
    tags: ['checklist'],
    checklistSource: { checklistId, itemId },
  })

  write((db) => {
    const cl = db.checklists.find((x) => x.id === checklistId)!
    const line = cl.items.find((i) => i.id === itemId)!
    const me = requireCurrentUser()
    line.issueId = issue.id
    cl.updatedAt = issue.createdAt
    if (line.photo)
      db.attachments.push({ id: newId('at'), issueId: issue.id, name: line.photo.name, kind: 'photo', url: line.photo.url, uploadedById: me.id, uploadedAt: issue.createdAt })
    audit(db, cl, me.id, 'issue logged', `line:${line.text}`, null, issueNumber(issue.seq))
  })
  return issue
}

export async function signOffChecklist(checklistId: Id, role: ChecklistSignoffRole): Promise<Checklist> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const c = db.checklists.find((x) => x.id === checklistId)
    if (!c) throw new Error('Checklist not found')
    const project = db.projects.find((p) => p.id === c.projectId)!
    const members = db.projectMembers.filter((m) => m.projectId === c.projectId)
    const rule = canSignOff(me, role, c, members, project)
    if (!rule.ok) throw new Error(rule.reason)
    const nowIso = new Date().toISOString()
    c.signoffs.push({ role, userId: me.id, at: nowIso })
    c.updatedAt = nowIso
    audit(db, c, me.id, 'signed', SIGNOFF_LABEL[role], null, me.name)
    if (checklistStatus(c) === 'Signed off') {
      notify(db, {
        event: 'checklist.signedOff',
        recipientIds: [project.pmId, ...c.signoffs.map((s) => s.userId)],
        actorId: me.id,
        title: `${project.code} ${c.name} signed off for ${where(db, c)}`,
        body: `Lead, DE and PM have signed. ${me.name} signed last.`,
        link: link(c),
        projectId: c.projectId,
      })
    }
    return c
  })
}
