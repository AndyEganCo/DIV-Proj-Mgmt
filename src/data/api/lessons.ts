import { daysPast, now, shiftISO } from '@/lib/dates'
import { latency, newId, read, write } from '../store'
import type { DemoDatabase, Id, Lesson, LessonPhase, Project, ProjectStage, ProjectTemplate, User, VenueType } from '../types'
import { applyChecklistTemplate } from './checklists'
import { createRisk, riskLevel, riskScore } from './risks'
import { requireCurrentUser } from './session'

/**
 * Lessons learned and project templates. Lessons are tagged by phase and
 * system and surface on the jobs they fit. A finished job can be saved as a
 * template (checklists, milestones, risks, lessons) to start the next one.
 */

/** Best guess at the venue from the project name. D365 will carry a market segment later. */
export function venueOf(p: Pick<Project, 'name'>): VenueType {
  const n = p.name.toLowerCase()
  if (/church|chapel|worship|fellowship|cathedral/.test(n)) return 'House of worship'
  if (/esports|university|school|college|lab/.test(n)) return 'Education and esports'
  if (/broadcast|control room|studio/.test(n)) return 'Broadcast'
  if (/arts|theater|theatre|music hall|performing|concert/.test(n)) return 'Performing arts'
  return 'Corporate'
}

/** The phases a project is in or about to enter, where a lesson still changes the outcome */
export const UPCOMING_PHASES: Record<ProjectStage, LessonPhase[]> = {
  handoff: ['Sales handoff', 'Design'],
  engineering: ['Design', 'Procurement'],
  procurement: ['Procurement', 'Install'],
  install: ['Install', 'Commissioning'],
  commissioning: ['Commissioning', 'Closeout'],
  closeout: ['Closeout'],
}

export interface LessonRow extends Lesson {
  author: Pick<User, 'id' | 'name' | 'avatarColor'> | null
  project: Pick<Project, 'id' | 'code' | 'name'> | null
  helpful: number
  /** Why it was suggested, for relevant lessons */
  why?: string[]
}

const lessonRow = (db: DemoDatabase, l: Lesson): LessonRow => {
  const u = db.users.find((x) => x.id === l.authorId)
  const p = l.projectId ? db.projects.find((x) => x.id === l.projectId) : null
  return {
    ...l,
    author: u ? { id: u.id, name: u.name, avatarColor: u.avatarColor } : null,
    project: p ? { id: p.id, code: p.code, name: p.name } : null,
    helpful: l.helpfulIds.length,
  }
}

/** Pure, exported for tests: lessons from other jobs ranked by how well they fit this one */
export function relevantLessons(db: DemoDatabase, projectId: Id, limit = 5): LessonRow[] {
  const project = db.projects.find((p) => p.id === projectId)
  if (!project) return []
  const phases = UPCOMING_PHASES[project.stage]
  const systems = new Set(db.issues.filter((i) => i.projectId === projectId && i.system).map((i) => i.system))
  const venue = venueOf(project)
  return db.lessons
    .filter((l) => l.projectId !== projectId)
    .map((l) => {
      const why: string[] = []
      let score = 0
      if (phases.includes(l.phase)) {
        score += 3
        why.push(`${l.phase} is ${l.phase === phases[0] ? 'now' : 'next'}`)
      }
      const shared = l.systems.filter((s) => systems.has(s))
      if (shared.length) {
        score += shared.length
        why.push(`Same systems: ${shared.join(', ')}`)
      }
      const source = l.projectId ? db.projects.find((p) => p.id === l.projectId) : null
      if (source && venueOf(source) === venue) {
        score += 1
        why.push(`Also a ${venue.toLowerCase()} job`)
      }
      score += Math.min(2, l.helpfulIds.length * 0.5)
      return { row: { ...lessonRow(db, l), why }, score }
    })
    .filter((x) => x.score >= 3)
    .sort((a, b) => b.score - a.score || b.row.createdAt.localeCompare(a.row.createdAt))
    .slice(0, limit)
    .map((x) => x.row)
}

export interface LessonQuery {
  q?: string
  phase?: LessonPhase | ''
}

export async function listLessons(query: LessonQuery = {}): Promise<LessonRow[]> {
  await latency()
  const db = read()
  const q = query.q?.trim().toLowerCase() ?? ''
  return db.lessons
    .filter((l) => !query.phase || l.phase === query.phase)
    .filter((l) => !q || `${l.title} ${l.body} ${l.systems.join(' ')}`.toLowerCase().includes(q))
    .sort((a, b) => b.helpfulIds.length - a.helpfulIds.length || b.createdAt.localeCompare(a.createdAt))
    .map((l) => lessonRow(db, l))
}

export async function getProjectLessons(projectId: Id): Promise<{ fromThisJob: LessonRow[]; worthKnowing: LessonRow[] }> {
  await latency()
  const db = read()
  return {
    fromThisJob: db.lessons
      .filter((l) => l.projectId === projectId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((l) => lessonRow(db, l)),
    worthKnowing: relevantLessons(db, projectId),
  }
}

export type LessonInput = Pick<Lesson, 'projectId' | 'title' | 'body' | 'phase' | 'kind' | 'systems'>

export async function createLesson(input: LessonInput): Promise<Lesson> {
  await latency()
  const me = requireCurrentUser()
  if (!input.title.trim()) throw new Error('Give the lesson a title')
  return write((db) => {
    const l: Lesson = {
      id: newId('ls'),
      ...input,
      title: input.title.trim(),
      body: input.body.trim(),
      authorId: me.id,
      createdAt: now().toISOString(),
      helpfulIds: [],
    }
    db.lessons.push(l)
    return l
  })
}

export async function toggleLessonHelpful(id: Id): Promise<boolean> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const l = db.lessons.find((x) => x.id === id)
    if (!l) throw new Error('Lesson not found')
    const has = l.helpfulIds.includes(me.id)
    l.helpfulIds = has ? l.helpfulIds.filter((x) => x !== me.id) : [...l.helpfulIds, me.id]
    return !has
  })
}

// ---------- Project templates ----------

export interface TemplateRow extends ProjectTemplate {
  source: Pick<Project, 'id' | 'code' | 'name'> | null
  checklistNames: string[]
}

export async function listProjectTemplates(): Promise<TemplateRow[]> {
  await latency()
  const db = read()
  return db.projectTemplates.map((t) => {
    const p = t.sourceProjectId ? db.projects.find((x) => x.id === t.sourceProjectId) : null
    return {
      ...t,
      source: p ? { id: p.id, code: p.code, name: p.name } : null,
      checklistNames: t.checklistTemplateIds.map((id) => db.checklistTemplates.find((c) => c.id === id)?.name ?? id),
    }
  })
}

/** Pure, exported for tests: what a template would capture from a project */
export function templateFromProject(
  db: DemoDatabase,
  projectId: Id,
): Omit<ProjectTemplate, 'id' | 'name' | 'description' | 'createdById' | 'createdAt'> {
  const p = db.projects.find((x) => x.id === projectId)
  if (!p) throw new Error('Project not found')
  return {
    venueType: venueOf(p),
    sourceProjectId: p.id,
    checklistTemplateIds: [...new Set(db.checklists.filter((c) => c.projectId === projectId).map((c) => c.templateId))],
    milestones: db.milestones
      .filter((m) => m.projectId === projectId)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((m) => ({ name: m.name, startDay: Math.max(0, daysPast(p.startDate, m.start)), endDay: Math.max(0, daysPast(p.startDate, m.target)) })),
    risks: db.risks
      .filter((r) => r.projectId === projectId && riskLevel(riskScore(r)) !== 'Low')
      .sort((a, b) => riskScore(b) - riskScore(a))
      .slice(0, 5)
      .map((r) => ({ title: r.title, category: r.category, likelihood: r.likelihood, impact: r.impact, mitigation: r.mitigation })),
    lessonIds: db.lessons.filter((l) => l.projectId === projectId).map((l) => l.id),
  }
}

export async function saveProjectAsTemplate(projectId: Id, name: string, description = ''): Promise<ProjectTemplate> {
  await latency()
  const me = requireCurrentUser()
  if (!name.trim()) throw new Error('Name the template')
  return write((db) => {
    const t: ProjectTemplate = {
      id: newId('pt'),
      name: name.trim(),
      description: description.trim(),
      ...templateFromProject(db, projectId),
      createdById: me.id,
      createdAt: now().toISOString(),
    }
    db.projectTemplates.push(t)
    return t
  })
}

export interface AppliedTemplate {
  checklists: number
  milestones: number
  risks: number
}

/** Starts a project from a template. Skips anything the project already has, so applying twice is safe. */
export async function applyProjectTemplate(templateId: Id, projectId: Id): Promise<AppliedTemplate> {
  const db = read()
  const t = db.projectTemplates.find((x) => x.id === templateId)
  const p = db.projects.find((x) => x.id === projectId)
  if (!t || !p) throw new Error('Template or project not found')
  const out: AppliedTemplate = { checklists: 0, milestones: 0, risks: 0 }
  for (const tplId of t.checklistTemplateIds) {
    if (read().checklists.some((c) => c.projectId === projectId && c.templateId === tplId)) continue
    await applyChecklistTemplate({ projectId, templateId: tplId, locationId: null })
    out.checklists++
  }
  write((d) => {
    const have = new Set(d.milestones.filter((m) => m.projectId === projectId).map((m) => m.name.toLowerCase()))
    let order = Math.max(0, ...d.milestones.filter((m) => m.projectId === projectId).map((m) => m.sortOrder))
    for (const m of t.milestones) {
      if (have.has(m.name.toLowerCase())) continue
      d.milestones.push({
        id: newId('ms'),
        projectId,
        name: m.name,
        start: shiftISO(p.startDate, m.startDay),
        target: shiftISO(p.startDate, m.endDay),
        percentComplete: 0,
        sortOrder: ++order,
      })
      out.milestones++
    }
  })
  for (const r of t.risks) {
    if (read().risks.some((x) => x.projectId === projectId && x.title.toLowerCase() === r.title.toLowerCase())) continue
    await createRisk(projectId, { ...r, description: `From the ${t.name} template`, ownerId: p.pmId, status: 'Open', dueDate: null })
    out.risks++
  }
  return out
}
