import { COMMISSIONING_PARTNERS, COMMISSIONING_RULES, itemsFromTemplate, OTHER_SECTION } from '../seed/checklists'
import { latency, newId, read, write } from '../store'
import type {
  Checklist,
  ChecklistAssignee,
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
import { CHECKLIST_CATEGORIES } from '../types'
import { MAX_DATA_URL_LENGTH } from './attachments'
import { createIssue, issueNumber } from './issues'
import { PUNCH_TAG } from './punch'
import { notify } from './notify'
import { requireCurrentUser } from './session'
import { canEditProjectIn } from './projects'
import { edition } from '@/lib/edition'
import { projectRefOf } from '@/lib/projectRef'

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
  /** Problem lines with no issue logged yet */
  failsWithoutIssue: number
  /**
   * Percent complete. A task is complete when it is done or N/A. A task with
   * a problem is checked but not complete until it is fixed and marked done.
   * Rounded down so nothing shows 100 with work left.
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

export type ChecklistStatus = 'Not started' | 'In progress' | 'Needs issues' | 'Ready for sign off' | 'Signing' | 'Signed off'

/** How results read on screen. The Div workbook has one Complete column; Problem and N/A are what the field adds to it. */
export const RESULT_LABEL: Record<ChecklistResult, string> = { pass: 'Done', fail: 'Problem', na: 'N/A' }

export { COMMISSIONING_RULES, OTHER_SECTION }

/** Label for where a checklist applies. Most run for the whole site, like the workbook. */
export const WHOLE_SITE = 'Whole site'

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
  if (p.failsWithoutIssue > 0) return 'Needs issues'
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
  if (p.open > 0) return { ok: false, reason: `${p.open} ${p.open === 1 ? 'item is' : 'items are'} still open` }
  if (p.failsWithoutIssue > 0)
    return { ok: false, reason: `Log an issue for ${p.failsWithoutIssue === 1 ? 'the problem' : `all ${p.failsWithoutIssue} problems`} first` }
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

/** Every task on a project's checklists, for the All tasks view. */
export interface ProjectChecklistTasks {
  checklists: ChecklistSummary[]
  users: Record<Id, User>
  canEdit: boolean
}

export async function listProjectChecklistTasks(projectId: Id): Promise<ProjectChecklistTasks> {
  await latency()
  const db = read()
  const me = requireCurrentUser()
  const order = (c: Checklist) => CHECKLIST_CATEGORIES.indexOf(c.category)
  const checklists = db.checklists
    .filter((c) => c.projectId === projectId)
    .sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name))
    .map((c) => summarize(db, c))
  const ids = new Set(checklists.flatMap((s) => s.checklist.items.map((i) => i.assignee?.userId ?? '')))
  return {
    checklists,
    users: Object.fromEntries(db.users.filter((u) => ids.has(u.id)).map((u) => [u.id, u])),
    canEdit: canEditProjectIn(db, me, projectId),
  }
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
  /** False for people who can see the project but not change it (view only) */
  canEdit: boolean
  /** Whether the signed in person may delete this checklist */
  canDelete: boolean
}

/**
 * Who may delete a checklist: an admin, or whoever started it while no task has a result yet.
 * Mirrors the checklists_delete policy in supabase/migrations/*_checklists.sql.
 */
export function canDeleteChecklist(user: Pick<User, 'id' | 'appRole'> | null, c: Pick<Checklist, 'createdById' | 'items'>, canEdit: boolean): boolean {
  if (!user || !canEdit) return false
  if (user.appRole === 'admin') return true
  return c.createdById === user.id && c.items.every((i) => !i.result)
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
  const userIds = new Set([...c.signoffs.map((s) => s.userId), ...c.items.map((i) => i.updatedById ?? ''), ...c.items.map((i) => i.assignee?.userId ?? ''), c.createdById])
  const users = Object.fromEntries(db.users.filter((u) => userIds.has(u.id)).map((u) => [u.id, u]))
  return {
    ...summarize(db, c),
    project,
    template: db.checklistTemplates.find((t) => t.id === c.templateId) ?? null,
    issues,
    users,
    signoffRules: Object.fromEntries(SIGNOFF_ROLES.map((r) => [r, canSignOff(me, r, c, members, project)])) as ChecklistDetail['signoffRules'],
    canEdit: canEditProjectIn(db, me, c.projectId),
    canDelete: canDeleteChecklist(me, c, canEditProjectIn(db, me, c.projectId)),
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

export interface ChecklistLine {
  id: Id
  name: string
  category: Checklist['category']
  /** Room and scope, or Whole site */
  where: string
  progress: ChecklistProgress
  status: ChecklistStatus
}

export interface ProjectChecklistSummary {
  checklists: number
  /** One row per checklist, in discipline order, like the workbook's tabs */
  byChecklist: ChecklistLine[]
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
      room: e.location?.room ?? WHOLE_SITE,
      building: e.location?.building ?? '',
      checklists: e.count,
      progress: checklistProgress(e.items),
    }))
    // Whole site first, then rooms by building
    .sort((a, b) => Number(!!a.locationId) - Number(!!b.locationId) || a.building.localeCompare(b.building) || a.room.localeCompare(b.room))
  const order = (c: Checklist) => CHECKLIST_CATEGORIES.indexOf(c.category)
  const byChecklist = [...checklists]
    .sort((a, b) => order(a) - order(b) || a.scope.localeCompare(b.scope))
    .map((c) => ({
      id: c.id,
      name: c.name,
      category: c.category,
      where: [locations.find((l) => l.id === c.locationId)?.room, c.scope].filter(Boolean).join(', ') || WHOLE_SITE,
      progress: checklistProgress(c.items),
      status: checklistStatus(c),
    }))
  return {
    checklists: checklists.length,
    byChecklist,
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
  return [room, c.scope].filter(Boolean).join(', ') || 'the whole site'
}

const link = (c: Checklist) => `/projects/${projectRefOf(c.projectId)}/checklists/${c.id}`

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
  /** null clears the assignee */
  assignee?: ChecklistAssignee | null
}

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
    if (patch.assignee !== undefined) item.assignee = patch.assignee
    item.updatedAt = nowIso
    item.updatedById = me.id
    c.updatedAt = nowIso

    const label = (r: ChecklistResult | null) => (r ? RESULT_LABEL[r] : null)
    if (before.result !== item.result) audit(db, c, me.id, 'updated', `line:${item.text}`, label(before.result), label(item.result))
    if (before.note !== item.note) audit(db, c, me.id, 'updated', `note:${item.text}`, before.note || null, item.note || null)
    if ((before.assignee?.name ?? null) !== (item.assignee?.name ?? null))
      audit(db, c, me.id, 'updated', `assignee:${item.text}`, before.assignee?.name ?? null, item.assignee?.name ?? null)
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
        title: `${project.code} ${c.name} problem, ${where(db, c)}`,
        body: `${me.name} on ${item.sectionTitle}: ${item.text}${item.note ? `. ${item.note}` : ''}`,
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
  const base = firstSentence && firstSentence.length <= 80 ? firstSentence : `${c.name}: ${item.text}`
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
  if (item.result !== 'fail') throw new Error('Only an item marked Problem can become an issue')
  if (item.issueId) throw new Error('An issue is already logged for this item')
  const tpl = db0.checklistTemplates.find((t) => t.id === c.templateId)
  const location = db0.locations.find((l) => l.id === c.locationId)
  const members = db0.projectMembers.filter((m) => m.projectId === c.projectId)
  const lead = members.find((m) => m.role === 'lead')?.userId ?? null
  // The person the task is assigned to owns the fix, when that is a Div person
  const owner = item.assignee?.userId ?? lead
  const place = [location?.room, c.scope].filter(Boolean).join(', ') || 'whole site'

  const issue = await createIssue({
    projectId: c.projectId,
    title: issueTitleForLine(c, item, location?.room),
    description: [
      `Problem on the ${c.name} commissioning checklist, ${place}.`,
      `${item.sectionTitle}: ${item.text}`,
      item.assignee && !item.assignee.userId ? `Assigned on the checklist to ${item.assignee.name}.` : '',
      item.note,
    ]
      .filter(Boolean)
      .join('\n\n'),
    activityArea: tpl?.activityArea ?? '',
    system: tpl?.system ?? '',
    reason: 'Risk',
    locationId: c.locationId,
    priority: 'High',
    assigneeId: owner,
    nextStep: 'Fix and retest, then mark the checklist item done',
    meetingAgenda: true,
    // Tagged punch so it lands on the punch list, like the workbook's Punch List tab
    tags: ['checklist', PUNCH_TAG],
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

/**
 * Mark every open task in a section done in one go, for a run of tasks that
 * were all finished together. Tasks that already have a result are left as is.
 * Returns how many were marked.
 */
export async function markSectionDone(checklistId: Id, sectionId: Id): Promise<number> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const c = db.checklists.find((x) => x.id === checklistId)
    if (!c) throw new Error('Checklist not found')
    const open = c.items.filter((i) => i.sectionId === sectionId && !i.result)
    const nowIso = new Date().toISOString()
    for (const item of open) {
      item.result = 'pass'
      item.updatedAt = nowIso
      item.updatedById = me.id
      audit(db, c, me.id, 'updated', `line:${item.text}`, null, RESULT_LABEL.pass)
    }
    if (open.length) c.updatedAt = nowIso
    if (open.length && c.signoffs.length) {
      audit(db, c, me.id, 'signoffs cleared', 'signoffs', c.signoffs.map((s) => SIGNOFF_LABEL[s.role]).join(', '), null)
      c.signoffs = []
    }
    return open.length
  })
}

/** Add a task on site, like inserting a row in the workbook. Goes in the given section, or Other. */
export async function addChecklistLine(checklistId: Id, text: string, sectionId: Id = OTHER_SECTION.id): Promise<ChecklistItem> {
  await latency()
  const me = requireCurrentUser()
  const clean = text.trim()
  if (!clean) throw new Error('Type the item first')
  return write((db) => {
    const c = db.checklists.find((x) => x.id === checklistId)
    if (!c) throw new Error('Checklist not found')
    const inSection = c.items.filter((i) => i.sectionId === sectionId)
    const title = sectionId === OTHER_SECTION.id ? OTHER_SECTION.title : inSection[0]?.sectionTitle
    if (!title) throw new Error('Section not found')
    const item: ChecklistItem = {
      id: newId('cli'),
      sectionId,
      sectionTitle: title,
      text: clean,
      result: null,
      note: '',
      photo: null,
      issueId: null,
      assignee: null,
      custom: true,
      updatedAt: null,
      updatedById: null,
    }
    // Keep the new task with its section
    const last = c.items.map((i) => i.sectionId).lastIndexOf(sectionId)
    c.items.splice(last >= 0 ? last + 1 : c.items.length, 0, item)
    c.updatedAt = new Date().toISOString()
    audit(db, c, me.id, 'line added', title, null, clean)
    // A new open task means the signatures no longer cover the whole list
    if (c.signoffs.length) {
      audit(db, c, me.id, 'signoffs cleared', 'signoffs', c.signoffs.map((s) => SIGNOFF_LABEL[s.role]).join(', '), null)
      c.signoffs = []
    }
    return item
  })
}

/**
 * Delete a task from the list, template or added on site. A task already on the punch list
 * stays, so the issue keeps its link back. The server checks the same rule.
 */
export async function removeChecklistLine(checklistId: Id, itemId: Id): Promise<void> {
  await latency()
  const me = requireCurrentUser()
  write((db) => {
    const c = db.checklists.find((x) => x.id === checklistId)
    const item = c?.items.find((i) => i.id === itemId)
    if (!c || !item) throw new Error('Item not found')
    if (item.issueId) throw new Error('This item is on the punch list. Close the issue instead.')
    c.items = c.items.filter((i) => i.id !== itemId)
    // Tells the server this removal is on purpose, not a copy that never had the task
    c.removedItemIds = [...(c.removedItemIds ?? []), itemId]
    c.updatedAt = new Date().toISOString()
    audit(db, c, me.id, 'line removed', item.sectionTitle, item.text, null)
    // The signatures covered the deleted task, so they no longer match the list (the server does the same)
    if (c.signoffs.length) {
      audit(db, c, me.id, 'signoffs cleared', 'signoffs', c.signoffs.map((s) => SIGNOFF_LABEL[s.role]).join(', '), null)
      c.signoffs = []
    }
  })
}

/** Where a task goes: a group on the checklist, and its place in that group (0 is the top). */
export interface ChecklistLineMove {
  sectionId: Id
  index: number
}

/**
 * Put a task in a new place: up or down its group, or into another group on the same
 * checklist. Groups come from the checklist itself, plus Other.
 */
export function moveLineIn(items: ChecklistItem[], itemId: Id, to: ChecklistLineMove): ChecklistItem[] {
  const item = items.find((i) => i.id === itemId)
  if (!item) throw new Error('Item not found')
  const title = to.sectionId === OTHER_SECTION.id ? OTHER_SECTION.title : items.find((i) => i.sectionId === to.sectionId)?.sectionTitle
  if (!title) throw new Error('That group is not on this checklist')
  const moved: ChecklistItem = { ...item, sectionId: to.sectionId, sectionTitle: title }
  const rest = items.filter((i) => i.id !== itemId)
  const inGroup = rest.filter((i) => i.sectionId === to.sectionId)
  const index = Math.max(0, Math.min(inGroup.length, Math.round(to.index)))
  let at: number
  if (index < inGroup.length) at = rest.indexOf(inGroup[index])
  else if (inGroup.length) at = rest.indexOf(inGroup[inGroup.length - 1]) + 1
  else if (to.sectionId === OTHER_SECTION.id) at = rest.length
  else at = rest.length
  // Other always stays at the end of the list
  if (to.sectionId !== OTHER_SECTION.id && !inGroup.length) {
    const firstOther = rest.findIndex((i) => i.sectionId === OTHER_SECTION.id)
    if (firstOther >= 0) at = firstOther
  }
  return [...rest.slice(0, at), moved, ...rest.slice(at)]
}

export async function moveChecklistLine(checklistId: Id, itemId: Id, to: ChecklistLineMove): Promise<ChecklistItem> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const c = db.checklists.find((x) => x.id === checklistId)
    if (!c) throw new Error('Checklist not found')
    const before = c.items.find((i) => i.id === itemId)
    if (!before) throw new Error('Item not found')
    c.items = moveLineIn(c.items, itemId, to)
    const after = c.items.find((i) => i.id === itemId)!
    c.updatedAt = new Date().toISOString()
    if (before.sectionId !== after.sectionId) audit(db, c, me.id, 'line moved', `group:${after.text}`, before.sectionTitle, after.sectionTitle)
    return after
  })
}

export interface AssigneeOption extends ChecklistAssignee {
  /** Project role for Div people, or a short tag for outside parties */
  detail: string
}

/**
 * Who a task can be assigned to: the project team, then outside parties (the
 * client and commissioning partners), like the workbook's Assigned To list.
 */
export async function listChecklistAssignees(projectId: Id): Promise<AssigneeOption[]> {
  await latency()
  const db = read()
  const project = db.projects.find((p) => p.id === projectId)
  if (!project) return []
  const ROLE: Record<string, string> = { pm: 'PM', de: 'DE', programmer: 'Programmer', lead: 'Install lead', installer: 'Installer' }
  const team = db.projectMembers
    .filter((m) => m.projectId === projectId && ROLE[m.role])
    .map((m) => ({ m, u: db.users.find((u) => u.id === m.userId) }))
    .filter((x) => x.u)
    .map(({ m, u }) => ({ userId: u!.id, name: u!.name, detail: ROLE[m.role] }))
  const client = db.organizations.find((o) => o.id === project.clientOrgId)
  const outside = [
    ...(client ? [{ userId: null, name: `Client (${client.name})`, detail: 'Client' }] : []),
    // The demo's fictional partners. Real partners per project are a follow up.
    ...(edition() === 'demo' ? COMMISSIONING_PARTNERS.map((name) => ({ userId: null, name, detail: 'Partner' })) : []),
  ]
  return [...team, ...outside]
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

/** Delete a checklist started by mistake. Its history stays. */
export async function deleteChecklist(checklistId: Id): Promise<void> {
  await latency()
  const me = requireCurrentUser()
  write((db) => {
    const c = db.checklists.find((x) => x.id === checklistId)
    if (!c) throw new Error('Checklist not found')
    if (!canDeleteChecklist(me, c, canEditProjectIn(db, me, c.projectId)))
      throw new Error('Only whoever started this checklist can delete it, and only before any item has a result. An admin can delete any checklist.')
    db.checklists = db.checklists.filter((x) => x.id !== checklistId)
    audit(db, c, me.id, 'deleted', 'checklist', c.name, null)
  })
}
