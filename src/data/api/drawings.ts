import { latency, newId, read, write } from '../store'
import type {
  DemoDatabase,
  DesignAnswer,
  DesignCategory,
  DesignDefault,
  DesignListKind,
  DocumentRevision,
  DrawingItem,
  DrawingPhase,
  Id,
  RevisionPurpose,
} from '../types'
import { DRAWING_PHASES } from '../types'
import { createIssue } from './issues'
import { createRfi, rfiLink, rfiNumber } from './rfis'
import { userRef } from './workflow'
import { notify } from './notify'
import { requireAdmin, requireCurrentUser } from './session'
import { projectRefOf } from '@/lib/projectRef'

// ---------- Pure rules (tested directly) ----------

export const DRAWING_PHASE_LABEL: Record<DrawingPhase, string> = {
  received: 'Received',
  in_progress: 'In progress',
  cad_review: 'CAD review',
  review: 'Review',
  ifc: 'IFC',
  as_built: 'As Built',
}

export const DESIGN_LIST_LABEL: Record<DesignListKind, string> = {
  check: 'Drawing checklist',
  prompt: 'Did you think about?',
}

export function nextDrawingPhase(phase: DrawingPhase): DrawingPhase | null {
  return DRAWING_PHASES[DRAWING_PHASES.indexOf(phase) + 1] ?? null
}

/** Which phase a drawing set revision belongs to */
export function phaseForRevision(purpose: RevisionPurpose): DrawingPhase | null {
  if (purpose === 'For Review') return 'review'
  if (purpose === 'IFC') return 'ifc'
  if (purpose === 'As Built') return 'as_built'
  return null
}

export interface CheckProgress {
  total: number
  done: number
  na: number
  open: number
  /** Done or N/A, rounded down so nothing shows 100 with work left */
  percent: number
}

export interface PromptProgress {
  total: number
  yes: number
  no: number
  na: number
  open: number
  /** "No" answers with no issue or RFI raised */
  noWithoutIssue: number
  percent: number
}

const pct = (part: number, total: number) => (total ? Math.floor((part / total) * 100) : 0)

export function checkProgress(items: Pick<DrawingItem, 'answer'>[]): CheckProgress {
  const done = items.filter((i) => i.answer === 'yes').length
  const na = items.filter((i) => i.answer === 'na').length
  return { total: items.length, done, na, open: items.length - done - na, percent: pct(done + na, items.length) }
}

export function promptProgress(items: Pick<DrawingItem, 'answer' | 'issueId' | 'rfiId'>[]): PromptProgress {
  const yes = items.filter((i) => i.answer === 'yes').length
  const no = items.filter((i) => i.answer === 'no').length
  const na = items.filter((i) => i.answer === 'na').length
  const answered = yes + no + na
  return {
    total: items.length,
    yes,
    no,
    na,
    open: items.length - answered,
    noWithoutIssue: items.filter((i) => i.answer === 'no' && !i.issueId && !i.rfiId).length,
    percent: pct(answered, items.length),
  }
}

/** Defaults a project does not have yet. Lines removed on the project count as had. */
export function missingDefaults(defaults: DesignDefault[], items: Pick<DrawingItem, 'defaultId'>[]): DesignDefault[] {
  const have = new Set(items.map((i) => i.defaultId).filter(Boolean))
  return defaults.filter((d) => !d.hidden && !have.has(d.id))
}

export function issueTitleForPrompt(item: Pick<DrawingItem, 'text' | 'note'>, rfi: boolean) {
  const note = item.note.split(/(?<=\.)\s/)[0]?.replace(/\.$/, '').trim()
  const base = note && note.length <= 80 ? note : `${item.text}: not covered in the drawings`
  const title = rfi ? `RFI: ${base}` : base
  return title.length > 120 ? `${title.slice(0, 117)}...` : title
}

// ---------- Helpers ----------

function audit(db: DemoDatabase, projectId: Id, entityId: Id, actorId: Id, action: string, field?: string, oldValue?: string | null, newValue?: string | null) {
  db.activity.push({ id: newId('a'), entity: 'drawings', entityId, projectId, actorId, action, field, oldValue, newValue, at: new Date().toISOString() })
}

const drawingSet = (db: DemoDatabase, projectId: Id) => db.documents.find((d) => d.projectId === projectId && d.type === 'Drawing Set') ?? null

function copyDefault(projectId: Id, d: DesignDefault): DrawingItem {
  return {
    id: newId('di'),
    projectId,
    kind: d.kind,
    defaultId: d.id,
    categoryId: d.categoryId,
    phase: d.phase,
    text: d.text,
    hint: d.hint,
    order: d.order,
    removed: false,
    answer: null,
    note: '',
    revisionId: null,
    issueId: null,
    rfiId: null,
    answeredById: null,
    answeredAt: null,
  }
}

const sortByOrder = <T extends { order: number }>(a: T, b: T) => a.order - b.order

// ---------- Project drawings ----------

export interface DrawingSetRevision {
  id: Id
  label: string
  purpose: RevisionPurpose
  status: DocumentRevision['status']
  issuedAt: string
  phase: DrawingPhase | null
  link: string
}

export interface DrawingItemRow extends DrawingItem {
  categoryName: string
  answeredByName: string | null
  revisionLabel: string | null
  /** Issue or RFI raised from this line, with its route */
  raised: { label: string; link: string } | null
}

export interface ProjectDrawings {
  projectId: Id
  phase: DrawingPhase
  phaseUpdatedAt: string | null
  phaseUpdatedByName: string | null
  started: boolean
  drawingSet: { id: Id; number: string; title: string; currentLabel: string | null; link: string; revisions: DrawingSetRevision[] } | null
  categories: DesignCategory[]
  checks: DrawingItemRow[]
  prompts: DrawingItemRow[]
  checkProgress: CheckProgress
  promptProgress: PromptProgress
  /** Checklist progress for each phase */
  byPhase: Record<DrawingPhase, CheckProgress>
  /** Company defaults added since this project copied them */
  newDefaults: number
  /** Can change lines and the phase: Diversified people, not client accounts */
  canEdit: boolean
}

export async function getProjectDrawings(projectId: Id): Promise<ProjectDrawings | null> {
  await latency()
  const db = read()
  const project = db.projects.find((p) => p.id === projectId)
  if (!project) return null
  const me = requireCurrentUser()
  const status = db.drawingStatus.find((s) => s.projectId === projectId)
  const items = db.drawingItems.filter((i) => i.projectId === projectId && !i.removed)
  const allItems = db.drawingItems.filter((i) => i.projectId === projectId)
  const categories = [...db.designCategories].sort(sortByOrder)
  const catOrder = new Map(categories.map((c) => [c.id, c.order]))
  const userName = (id: Id | null) => (id ? (db.users.find((u) => u.id === id)?.name ?? null) : null)
  const set = drawingSet(db, projectId)
  const revisions = set ? db.revisions.filter((r) => r.documentId === set.id) : []
  const revLabel = new Map(revisions.map((r) => [r.id, r.label]))

  const row = (i: DrawingItem): DrawingItemRow => {
    const issue = i.issueId ? db.issues.find((x) => x.id === i.issueId) : null
    const rfi = i.rfiId ? db.rfis.find((x) => x.id === i.rfiId) : null
    return {
      ...i,
      categoryName: categories.find((c) => c.id === i.categoryId)?.name ?? 'Other',
      answeredByName: userName(i.answeredById),
      revisionLabel: i.revisionId ? (revLabel.get(i.revisionId) ?? null) : null,
      raised: rfi
        ? { label: `${rfiNumber(rfi.seq)} ${rfi.status.toLowerCase()}`, link: rfiLink(rfi) }
        : issue
          ? { label: `Issue T-${String(issue.seq).padStart(4, '0')}`, link: `/projects/${projectRefOf(projectId)}/issues/${issue.id}` }
          : null,
    }
  }
  const checks = items
    .filter((i) => i.kind === 'check')
    .sort((a, b) => DRAWING_PHASES.indexOf(a.phase!) - DRAWING_PHASES.indexOf(b.phase!) || a.order - b.order)
    .map(row)
  const prompts = items
    .filter((i) => i.kind === 'prompt')
    .sort((a, b) => (catOrder.get(a.categoryId) ?? 99) - (catOrder.get(b.categoryId) ?? 99) || a.order - b.order)
    .map(row)
  const byPhase = Object.fromEntries(DRAWING_PHASES.map((p) => [p, checkProgress(checks.filter((c) => c.phase === p))])) as Record<DrawingPhase, CheckProgress>
  // Any Diversified person can work the list. Client accounts only read it (and never reach this tab today).
  const canEdit = me.orgId === 'org-div'

  return {
    projectId,
    phase: status?.phase ?? 'received',
    phaseUpdatedAt: status?.updatedAt ?? null,
    phaseUpdatedByName: userName(status?.updatedById ?? null),
    started: allItems.length > 0,
    drawingSet: set
      ? {
          id: set.id,
          number: set.number,
          title: set.title,
          currentLabel: set.currentRevisionId ? (revLabel.get(set.currentRevisionId) ?? null) : null,
          link: `/projects/${projectRefOf(projectId)}/documents/${set.id}`,
          revisions: [...revisions]
            .sort((a, b) => a.issuedAt.localeCompare(b.issuedAt))
            .map((r) => ({
              id: r.id,
              label: r.label,
              purpose: r.purpose,
              status: r.status,
              issuedAt: r.issuedAt,
              phase: phaseForRevision(r.purpose),
              link: `/projects/${projectRefOf(projectId)}/documents/${set.id}?rev=${r.id}`,
            })),
        }
      : null,
    categories,
    checks,
    prompts,
    checkProgress: checkProgress(checks),
    promptProgress: promptProgress(prompts),
    byPhase,
    newDefaults: missingDefaults(db.designDefaults, allItems).length,
    canEdit,
  }
}

/** Small summary for the project overview card */
export interface DrawingSummary {
  phase: DrawingPhase
  started: boolean
  checkProgress: CheckProgress
  promptProgress: PromptProgress
  currentRevisionLabel: string | null
}

export async function getDrawingSummary(projectId: Id): Promise<DrawingSummary | null> {
  const d = await getProjectDrawings(projectId)
  if (!d) return null
  return { phase: d.phase, started: d.started, checkProgress: d.checkProgress, promptProgress: d.promptProgress, currentRevisionLabel: d.drawingSet?.currentLabel ?? null }
}

/** Copy company defaults the project does not have yet. Starts the drawings on a new project. */
export async function applyDrawingDefaults(projectId: Id): Promise<number> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    if (!db.projects.some((p) => p.id === projectId)) throw new Error('Project not found')
    const missing = missingDefaults(
      db.designDefaults,
      db.drawingItems.filter((i) => i.projectId === projectId),
    )
    missing.forEach((d) => db.drawingItems.push(copyDefault(projectId, d)))
    if (!db.drawingStatus.some((s) => s.projectId === projectId))
      db.drawingStatus.push({ projectId, phase: 'received', updatedAt: new Date().toISOString(), updatedById: me.id })
    audit(db, projectId, projectId, me.id, 'defaults added', 'lines', null, String(missing.length))
    return missing.length
  })
}

function findItem(db: DemoDatabase, itemId: Id) {
  const item = db.drawingItems.find((i) => i.id === itemId)
  if (!item) throw new Error('Line not found')
  return item
}

/** Answer a line. Stamps who, when and which drawing set revision was current. Pass null to clear. */
export async function answerDrawingItem(itemId: Id, answer: DesignAnswer | null): Promise<DrawingItem> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const item = findItem(db, itemId)
    if (item.kind === 'check' && answer === 'no') throw new Error('Checklist lines are done or N/A')
    const old = item.answer
    item.answer = answer
    item.answeredById = answer ? me.id : null
    item.answeredAt = answer ? new Date().toISOString() : null
    item.revisionId = answer ? (drawingSet(db, item.projectId)?.currentRevisionId ?? null) : null
    audit(db, item.projectId, item.id, me.id, 'answered', `line:${item.text}`, old, answer)
    return item
  })
}

export async function setDrawingItemNote(itemId: Id, note: string): Promise<DrawingItem> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const item = findItem(db, itemId)
    const old = item.note
    item.note = note.trim()
    if (old !== item.note) audit(db, item.projectId, item.id, me.id, 'note', `line:${item.text}`, old || null, item.note || null)
    return item
  })
}

export interface DrawingLineInput {
  kind: DesignListKind
  categoryId: Id
  phase: DrawingPhase | null
  text: string
  hint?: string
}

function checkLine(db: DemoDatabase, input: DrawingLineInput) {
  const text = input.text.trim()
  if (!text) throw new Error('Write the line first')
  const cat = db.designCategories.find((c) => c.id === input.categoryId)
  if (!cat || cat.kind !== input.kind) throw new Error('Pick a category')
  if (input.kind === 'check' && !input.phase) throw new Error('Pick a phase')
  return { text, hint: (input.hint ?? '').trim(), phase: input.kind === 'check' ? input.phase : null }
}

/** Add a line on this project only */
export async function addDrawingItem(projectId: Id, input: DrawingLineInput): Promise<DrawingItem> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const { text, hint, phase } = checkLine(db, input)
    const order = Math.max(0, ...db.drawingItems.filter((i) => i.projectId === projectId).map((i) => i.order)) + 1
    const item: DrawingItem = { ...copyDefault(projectId, { id: '', kind: input.kind, categoryId: input.categoryId, phase, text, hint, order, hidden: false }), defaultId: null }
    db.drawingItems.push(item)
    audit(db, projectId, item.id, me.id, 'line added', 'line', null, text)
    return item
  })
}

export async function updateDrawingItem(itemId: Id, input: Omit<DrawingLineInput, 'kind'>): Promise<DrawingItem> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const item = findItem(db, itemId)
    const { text, hint, phase } = checkLine(db, { ...input, kind: item.kind })
    if (item.text !== text) audit(db, item.projectId, item.id, me.id, 'line changed', 'text', item.text, text)
    Object.assign(item, { text, hint, phase, categoryId: input.categoryId })
    return item
  })
}

/** Remove a line from this project. A default stays removed so it is not offered again. */
export async function removeDrawingItem(itemId: Id): Promise<void> {
  await latency()
  const me = requireCurrentUser()
  write((db) => {
    const item = findItem(db, itemId)
    item.removed = true
    audit(db, item.projectId, item.id, me.id, 'line removed', 'line', item.text, null)
  })
}

export async function setDrawingPhase(projectId: Id, phase: DrawingPhase): Promise<void> {
  await latency()
  const me = requireCurrentUser()
  write((db) => {
    const project = db.projects.find((p) => p.id === projectId)
    if (!project) throw new Error('Project not found')
    let status = db.drawingStatus.find((s) => s.projectId === projectId)
    if (!status) {
      status = { projectId, phase: 'received', updatedAt: '', updatedById: me.id }
      db.drawingStatus.push(status)
    }
    const old = status.phase
    if (old === phase) return
    status.phase = phase
    status.updatedAt = new Date().toISOString()
    status.updatedById = me.id
    audit(db, projectId, projectId, me.id, 'phase changed', 'phase', DRAWING_PHASE_LABEL[old], DRAWING_PHASE_LABEL[phase])
    const team = db.projectMembers.filter((m) => m.projectId === projectId && ['pm', 'de', 'lead'].includes(m.role)).map((m) => m.userId)
    notify(db, {
      event: 'drawings.phase',
      recipientIds: [project.pmId, ...team],
      actorId: me.id,
      title: `${project.code} drawings moved to ${DRAWING_PHASE_LABEL[phase]}`,
      body: `${me.name} moved the ${project.name} drawings from ${DRAWING_PHASE_LABEL[old]} to ${DRAWING_PHASE_LABEL[phase]}.`,
      link: `/projects/${projectRefOf(projectId)}/drawings`,
      projectId,
    })
  })
}

/** Issue activity area for each default prompt category */
const AREA_FOR_CATEGORY: Record<string, string> = {
  Power: 'Power & Infrastructure',
  'Rack room': 'Power & Infrastructure',
  'FOH and control': 'Audio Systems',
  Video: 'Display & Projection',
  Audio: 'Audio Systems',
  'Network and IT': 'Network & IT',
  Lighting: 'Lighting & Rigging',
  'Structure and pathways': 'Cable & Termination',
}

/**
 * Turn a "no" into tracked work. An issue goes to the DE to fix in the
 * drawings. An RFI is saved as a draft in the RFI log, assigned to the PM to
 * route to the client, GC or EC, and tied to the current drawing set revision.
 */
export async function raiseFromPrompt(itemId: Id, kind: 'issue' | 'rfi'): Promise<{ kind: 'issue' | 'rfi'; label: string; link: string }> {
  await latency()
  const db0 = read()
  const item = db0.drawingItems.find((i) => i.id === itemId)
  if (!item) throw new Error('Line not found')
  if (item.answer !== 'no') throw new Error('Only a "no" can become an issue or RFI')
  if (item.issueId || item.rfiId) throw new Error('Already raised')
  const me = requireCurrentUser()
  const project = db0.projects.find((p) => p.id === item.projectId)!
  const de = db0.projectMembers.find((m) => m.projectId === item.projectId && m.role === 'de')?.userId ?? me.id
  const category = db0.designCategories.find((c) => c.id === item.categoryId)?.name ?? ''
  const set = drawingSet(db0, item.projectId)
  const context = `From the drawings "Did you think about?" list (${category}): ${item.text}. Answered no.`

  if (kind === 'rfi') {
    const rfi = await createRfi({
      projectId: item.projectId,
      subject: issueTitleForPrompt(item, false),
      question: [context, item.note].filter(Boolean).join('\n\n'),
      revisionId: set?.currentRevisionId ?? null,
      assignedTo: userRef(project.pmId),
      send: false,
    })
    write((db) => {
      const line = findItem(db, itemId)
      line.rfiId = rfi.id
      audit(db, line.projectId, line.id, me.id, 'rfi raised', `line:${line.text}`, null, rfiNumber(rfi.seq))
    })
    return { kind, label: rfiNumber(rfi.seq), link: rfiLink(rfi) }
  }

  const issue = await createIssue({
    projectId: item.projectId,
    title: issueTitleForPrompt(item, false),
    description: [context, item.note].filter(Boolean).join('\n\n'),
    activityArea: AREA_FOR_CATEGORY[category] ?? 'Client / Owner Coordination',
    reason: 'Design Conflict',
    priority: 'Medium',
    assigneeId: de,
    nextStep: 'Cover it in the next drawing revision',
    tags: ['drawings'],
    documentRevisionId: set?.currentRevisionId ?? null,
  })
  const label = `T-${String(issue.seq).padStart(4, '0')}`
  write((db) => {
    const line = findItem(db, itemId)
    line.issueId = issue.id
    audit(db, line.projectId, line.id, me.id, 'issue raised', `line:${line.text}`, null, label)
  })
  return { kind, label: `Issue ${label}`, link: `/projects/${projectRefOf(item.projectId)}/issues/${issue.id}` }
}

// ---------- Admin: company defaults ----------

export interface DesignDefaultRow extends DesignDefault {
  /** Projects using a copy of this default */
  projects: number
}

export interface DesignDefaults {
  categories: DesignCategory[]
  defaults: DesignDefaultRow[]
}

export async function listDesignDefaults(kind: DesignListKind): Promise<DesignDefaults> {
  await latency()
  const db = read()
  const counts = new Map<Id, number>()
  db.drawingItems.forEach((i) => i.defaultId && !i.removed && counts.set(i.defaultId, (counts.get(i.defaultId) ?? 0) + 1))
  return {
    categories: db.designCategories.filter((c) => c.kind === kind).sort(sortByOrder),
    defaults: db.designDefaults
      .filter((d) => d.kind === kind)
      .sort(sortByOrder)
      .map((d) => ({ ...d, projects: counts.get(d.id) ?? 0 })),
  }
}

export async function listDesignCategories(): Promise<DesignCategory[]> {
  await latency()
  return [...read().designCategories].sort(sortByOrder)
}

export async function addDesignCategory(kind: DesignListKind, name: string): Promise<DesignCategory> {
  await latency()
  requireAdmin()
  return write((db) => {
    const clean = name.trim()
    if (!clean) throw new Error('Name the category')
    if (db.designCategories.some((c) => c.kind === kind && c.name.toLowerCase() === clean.toLowerCase())) throw new Error(`${clean} is already a category`)
    const cat: DesignCategory = { id: newId('dc'), kind, name: clean, order: Math.max(-1, ...db.designCategories.filter((c) => c.kind === kind).map((c) => c.order)) + 1 }
    db.designCategories.push(cat)
    return cat
  })
}

export async function renameDesignCategory(id: Id, name: string): Promise<void> {
  await latency()
  requireAdmin()
  write((db) => {
    const cat = db.designCategories.find((c) => c.id === id)
    if (!cat) throw new Error('Category not found')
    if (!name.trim()) throw new Error('Name the category')
    cat.name = name.trim()
  })
}

/** Delete an empty category. One that still has lines must be emptied first. */
export async function deleteDesignCategory(id: Id): Promise<void> {
  await latency()
  requireAdmin()
  write((db) => {
    const used = db.designDefaults.some((d) => d.categoryId === id) || db.drawingItems.some((i) => i.categoryId === id && !i.removed)
    if (used) throw new Error('Move or remove its lines first')
    db.designCategories = db.designCategories.filter((c) => c.id !== id)
  })
}

export async function addDesignDefault(input: DrawingLineInput): Promise<DesignDefault> {
  await latency()
  requireAdmin()
  return write((db) => {
    const { text, hint, phase } = checkLine(db, input)
    const d: DesignDefault = {
      id: newId('dd'),
      kind: input.kind,
      categoryId: input.categoryId,
      phase,
      text,
      hint,
      order: Math.max(-1, ...db.designDefaults.map((x) => x.order)) + 1,
      hidden: false,
    }
    db.designDefaults.push(d)
    return d
  })
}

export async function updateDesignDefault(id: Id, input: Omit<DrawingLineInput, 'kind'>): Promise<DesignDefault> {
  await latency()
  requireAdmin()
  return write((db) => {
    const d = db.designDefaults.find((x) => x.id === id)
    if (!d) throw new Error('Default not found')
    const { text, hint, phase } = checkLine(db, { ...input, kind: d.kind })
    Object.assign(d, { text, hint, phase, categoryId: input.categoryId })
    return d
  })
}

export async function setDesignDefaultHidden(id: Id, hidden: boolean): Promise<void> {
  await latency()
  requireAdmin()
  write((db) => {
    const d = db.designDefaults.find((x) => x.id === id)
    if (!d) throw new Error('Default not found')
    d.hidden = hidden
  })
}

/** Move a default up or down within its category (and phase, for checklist lines) */
export async function moveDesignDefault(id: Id, direction: 'up' | 'down'): Promise<void> {
  await latency()
  requireAdmin()
  write((db) => {
    const d = db.designDefaults.find((x) => x.id === id)
    if (!d) throw new Error('Default not found')
    const peers = db.designDefaults.filter((x) => x.kind === d.kind && x.categoryId === d.categoryId && x.phase === d.phase).sort(sortByOrder)
    const i = peers.indexOf(d)
    const other = peers[direction === 'up' ? i - 1 : i + 1]
    if (!other) return
    ;[d.order, other.order] = [other.order, d.order]
  })
}
