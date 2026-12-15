import { differenceInCalendarDays, parseISO } from 'date-fns'
import { formatDate, now, shiftISO, todayISO } from '@/lib/dates'
import { latency, newId, read, write } from '../store'
import type { DemoDatabase, HealthStatus, Id, Milestone, Project, ProjectStage, ScheduleTask, User } from '../types'
import { notify } from './notify'
import { getCurrentUser, isAdmin, requireCurrentUser } from './session'
import { projectRefOf } from '@/lib/projectRef'

/**
 * Project schedule: the Gantt behind each project, from sales handoff to
 * closeout. Tasks carry a baseline (the approved plan), a forecast and actual
 * dates. Dependencies are finish to start. Moving a task pushes everything
 * that depends on it, the critical path comes from float, and the schedule
 * rolls up into the status report milestones and project health.
 * MS Project or D365 project operations replace the store later.
 */

export const SCHEDULE_PHASES: ProjectStage[] = ['handoff', 'engineering', 'procurement', 'install', 'commissioning', 'closeout']

export const PHASE_LABEL: Record<ProjectStage, string> = {
  handoff: 'Sales handoff',
  engineering: 'Engineering',
  procurement: 'Procurement',
  install: 'Installation',
  commissioning: 'Commissioning',
  closeout: 'Closeout',
}

export type ScheduleTaskStatus = 'Complete' | 'Late' | 'Slipping' | 'In progress' | 'Not started'

/** Days from a to b */
const between = (a: string, b: string) => differenceInCalendarDays(parseISO(b), parseISO(a))
const maxISO = (a: string, b: string) => (a > b ? a : b)
const minISO = (a: string, b: string) => (a < b ? a : b)

export const isTaskComplete = (t: Pick<ScheduleTask, 'percentComplete' | 'actualFinish'>) => t.percentComplete >= 100 || !!t.actualFinish

/** Calendar days a task spans after its start. Milestones are zero. */
export const taskDuration = (t: Pick<ScheduleTask, 'kind' | 'start' | 'finish'>) => (t.kind === 'milestone' ? 0 : Math.max(0, between(t.start, t.finish)))

/** Finish to start gap: a task starts the day after its predecessor, a milestone lands the same day. */
const lagBefore = (succ: Pick<ScheduleTask, 'kind'>) => (succ.kind === 'milestone' ? 0 : 1)

/** Tasks in dependency order. Ignores links to tasks that are not in the list and breaks cycles. */
export function topoOrder(tasks: ScheduleTask[]): ScheduleTask[] {
  const byId = new Map(tasks.map((t) => [t.id, t]))
  const out: ScheduleTask[] = []
  const state = new Map<Id, 'visiting' | 'done'>()
  const visit = (t: ScheduleTask) => {
    if (state.get(t.id)) return
    state.set(t.id, 'visiting')
    for (const p of t.dependsOn) {
      const pred = byId.get(p)
      if (pred && state.get(pred.id) !== 'visiting') visit(pred)
    }
    state.set(t.id, 'done')
    out.push(t)
  }
  ;[...tasks].sort((a, b) => a.sortOrder - b.sortOrder).forEach(visit)
  return out
}

/**
 * Forward pass. A task that has not started may not start before its
 * predecessors finish, so a late predecessor pushes it (and its finish) later.
 * Tasks never pull earlier on their own; the PM does that. Started and finished
 * work keeps its dates. Mutates the tasks and returns the ids that moved.
 */
export function reschedule(tasks: ScheduleTask[]): Id[] {
  const byId = new Map(tasks.map((t) => [t.id, t]))
  const moved: Id[] = []
  for (const t of topoOrder(tasks)) {
    if (t.actualStart || isTaskComplete(t)) continue
    const preds = t.dependsOn.map((id) => byId.get(id)).filter((p): p is ScheduleTask => !!p)
    if (!preds.length) continue
    const earliest = preds.map((p) => shiftISO(p.finish, lagBefore(t))).reduce(maxISO)
    if (earliest > t.start) {
      const shift = between(t.start, earliest)
      t.start = earliest
      t.finish = shiftISO(t.finish, shift)
      moved.push(t.id)
    }
  }
  return moved
}

export interface TaskAnalysis {
  /** Days of slack before the task would move the project finish */
  floatDays: number
  critical: boolean
  /** Forecast (or actual) finish against the baseline finish. Positive is late. */
  slipDays: number
  /** Past its forecast finish and not done */
  late: boolean
  status: ScheduleTaskStatus
}

/**
 * Backward pass over the forecast dates. A task with no float drives the
 * project finish: that chain is the critical path. Finished work is never
 * critical, so the highlight shows what can still move the date.
 */
export function analyzeSchedule(tasks: ScheduleTask[], today: string = todayISO()): Map<Id, TaskAnalysis> {
  const result = new Map<Id, TaskAnalysis>()
  if (!tasks.length) return result
  const projectFinish = tasks.map((t) => t.finish).reduce(maxISO)
  const successors = new Map<Id, ScheduleTask[]>()
  tasks.forEach((t) => t.dependsOn.forEach((p) => successors.set(p, [...(successors.get(p) ?? []), t])))
  const lateFinish = new Map<Id, string>()
  for (const t of [...topoOrder(tasks)].reverse()) {
    const succs = successors.get(t.id) ?? []
    const lf = succs.length
      ? succs.map((s) => shiftISO(shiftISO(lateFinish.get(s.id)!, -taskDuration(s)), -lagBefore(s))).reduce(minISO)
      : projectFinish
    lateFinish.set(t.id, lf)
  }
  for (const t of tasks) {
    const done = isTaskComplete(t)
    const floatDays = between(t.finish, lateFinish.get(t.id)!)
    const slipDays = between(t.baselineFinish, t.actualFinish ?? t.finish)
    const late = !done && t.finish < today
    const status: ScheduleTaskStatus = done
      ? 'Complete'
      : late
        ? 'Late'
        : slipDays > 0
          ? 'Slipping'
          : t.start <= today || t.percentComplete > 0
            ? 'In progress'
            : 'Not started'
    result.set(t.id, { floatDays, critical: !done && floatDays <= 0, slipDays, late, status })
  }
  return result
}

/** Duration weighted percent complete. Milestones count as one day. */
export function weightedPercent(tasks: Pick<ScheduleTask, 'kind' | 'start' | 'finish' | 'percentComplete'>[]): number {
  if (!tasks.length) return 0
  let total = 0
  let done = 0
  for (const t of tasks) {
    const w = taskDuration(t) + 1
    total += w
    done += (w * Math.min(100, t.percentComplete)) / 100
  }
  return Math.round((done / total) * 100)
}

export interface ScheduleSummary {
  start: string
  finish: string
  baselineFinish: string
  /** Project finish against the baseline. Positive is late. */
  finishSlipDays: number
  percentComplete: number
  slipping: number
  late: number
  critical: number
  lateCritical: number
  health: HealthStatus
  reasons: string[]
  /** The next milestone still to come */
  nextMilestone: { id: Id; name: string; date: string; slipDays: number } | null
}

/**
 * Schedule health. At risk when the finish is 10 or more days behind baseline
 * or a critical task is late. Needs attention for any finish slip or any late
 * task. Slips absorbed by float are flagged on the task but do not change health.
 */
export function summarizeSchedule(tasks: ScheduleTask[], today: string = todayISO(), analysis = analyzeSchedule(tasks, today)): ScheduleSummary | null {
  if (!tasks.length) return null
  const all = [...analysis.entries()].map(([id, a]) => ({ t: tasks.find((x) => x.id === id)!, a }))
  const finish = tasks.map((t) => t.actualFinish ?? t.finish).reduce(maxISO)
  const baselineFinish = tasks.map((t) => t.baselineFinish).reduce(maxISO)
  const finishSlipDays = between(baselineFinish, finish)
  const late = all.filter((x) => x.a.late).length
  const lateCritical = all.filter((x) => x.a.late && x.a.critical).length
  const slipping = all.filter((x) => x.a.slipDays > 0 && !isTaskComplete(x.t)).length
  const reasons: string[] = []
  if (finishSlipDays > 0) reasons.push(`Finish ${finishSlipDays} ${finishSlipDays === 1 ? 'day' : 'days'} behind baseline`)
  if (lateCritical) reasons.push(`${lateCritical} critical ${lateCritical === 1 ? 'task' : 'tasks'} late`)
  else if (late) reasons.push(`${late} ${late === 1 ? 'task' : 'tasks'} late`)
  const health: HealthStatus = finishSlipDays >= 10 || lateCritical > 0 ? 'At risk' : finishSlipDays > 0 || late > 0 ? 'Needs attention' : 'On track'
  const next = tasks
    .filter((t) => t.kind === 'milestone' && !isTaskComplete(t))
    .sort((a, b) => a.finish.localeCompare(b.finish) || a.sortOrder - b.sortOrder)[0]
  return {
    start: tasks.map((t) => t.actualStart ?? t.start).reduce(minISO),
    finish,
    baselineFinish,
    finishSlipDays,
    percentComplete: weightedPercent(tasks),
    slipping,
    late,
    critical: all.filter((x) => x.a.critical).length,
    lateCritical,
    health,
    reasons,
    nextMilestone: next ? { id: next.id, name: next.name, date: next.finish, slipDays: analysis.get(next.id)!.slipDays } : null,
  }
}

/** A project's schedule summary straight from the database, or null when it has no schedule. */
export function projectScheduleSummary(db: DemoDatabase, projectId: Id, today: string = todayISO()): ScheduleSummary | null {
  return summarizeSchedule(
    db.scheduleTasks.filter((t) => t.projectId === projectId),
    today,
  )
}

/**
 * Status report milestones take their dates and progress from the tasks that
 * roll into them, and keep the baseline target so the report can show slip.
 */
export function rollupMilestones(db: DemoDatabase, projectId: Id) {
  const tasks = db.scheduleTasks.filter((t) => t.projectId === projectId)
  db.milestones
    .filter((m) => m.projectId === projectId)
    .forEach((m) => {
      const mine = tasks.filter((t) => t.milestoneId === m.id)
      if (!mine.length) return
      m.start = mine.map((t) => t.actualStart ?? t.start).reduce(minISO)
      m.target = mine.map((t) => t.actualFinish ?? t.finish).reduce(maxISO)
      m.baselineTarget = mine.map((t) => t.baselineFinish).reduce(maxISO)
      m.percentComplete = mine.every(isTaskComplete) ? 100 : Math.min(99, weightedPercent(mine))
    })
}

/** Milestone target against its baseline, 0 when there is no baseline */
export const milestoneSlipDays = (m: Pick<Milestone, 'target' | 'baselineTarget'>) => (m.baselineTarget ? between(m.baselineTarget, m.target) : 0)

// ---------- Template ----------

interface TemplateRow {
  key: string
  phase: ProjectStage
  name: string
  kind?: 'milestone'
  /** Fractions of the span: pre is start to install, post is install to completion */
  span: 'pre' | 'post'
  from: number
  to: number
  deps: string[]
  /** Index of the standard status report milestone it rolls into */
  ms: number | null
  owner: 'pm' | 'de' | 'lead' | 'programmer'
}

/** The standard Div schedule, from sales handoff to substantial completion */
export const SCHEDULE_TEMPLATE: TemplateRow[] = [
  { key: 'h1', phase: 'handoff', name: 'Sales handoff meeting', kind: 'milestone', span: 'pre', from: 0, to: 0, deps: [], ms: null, owner: 'pm' },
  { key: 'h2', phase: 'handoff', name: 'Told vs sold review', span: 'pre', from: 0.01, to: 0.05, deps: ['h1'], ms: null, owner: 'de' },
  { key: 'h3', phase: 'handoff', name: 'Client kickoff meeting', span: 'pre', from: 0.06, to: 0.07, deps: ['h2'], ms: null, owner: 'pm' },
  { key: 'e1', phase: 'engineering', name: 'DI drawings', span: 'pre', from: 0.08, to: 0.3, deps: ['h3'], ms: 0, owner: 'de' },
  { key: 'e2', phase: 'engineering', name: 'Client design review', span: 'pre', from: 0.31, to: 0.37, deps: ['e1'], ms: 0, owner: 'pm' },
  { key: 'e3', phase: 'engineering', name: 'IFC drawings issued', kind: 'milestone', span: 'pre', from: 0.38, to: 0.38, deps: ['e2'], ms: 0, owner: 'de' },
  { key: 'e4', phase: 'engineering', name: 'Control and DSP programming', span: 'pre', from: 0.45, to: 0.85, deps: ['e3'], ms: null, owner: 'programmer' },
  { key: 'p1', phase: 'procurement', name: 'BOM release and purchase orders', span: 'pre', from: 0.39, to: 0.46, deps: ['e3'], ms: 1, owner: 'pm' },
  { key: 'p2', phase: 'procurement', name: 'Long lead equipment', span: 'pre', from: 0.47, to: 0.78, deps: ['p1'], ms: 1, owner: 'pm' },
  { key: 'p3', phase: 'procurement', name: 'Equipment delivered to site', kind: 'milestone', span: 'pre', from: 0.8, to: 0.8, deps: ['p2'], ms: 1, owner: 'pm' },
  { key: 'i0', phase: 'install', name: 'Rack build and shop test', span: 'pre', from: 0.82, to: 0.93, deps: ['p3'], ms: 2, owner: 'lead' },
  { key: 'i1', phase: 'install', name: 'Rough in and cable pull', span: 'post', from: 0, to: 0.25, deps: ['p3'], ms: 2, owner: 'lead' },
  { key: 'i2', phase: 'install', name: 'Rack and device install', span: 'post', from: 0.26, to: 0.45, deps: ['i0', 'i1'], ms: 2, owner: 'lead' },
  { key: 'i3', phase: 'install', name: 'Terminations and labeling', span: 'post', from: 0.3, to: 0.42, deps: ['i1'], ms: 2, owner: 'lead' },
  { key: 'c1', phase: 'commissioning', name: 'Systems commissioning', span: 'post', from: 0.46, to: 0.66, deps: ['i2', 'i3', 'e4'], ms: 3, owner: 'lead' },
  { key: 'c2', phase: 'commissioning', name: 'Client training', span: 'post', from: 0.67, to: 0.76, deps: ['c1'], ms: 4, owner: 'pm' },
  { key: 'c3', phase: 'commissioning', name: 'Owner turnover', kind: 'milestone', span: 'post', from: 0.78, to: 0.78, deps: ['c2'], ms: 4, owner: 'pm' },
  { key: 'x1', phase: 'closeout', name: 'Punch list', span: 'post', from: 0.67, to: 0.98, deps: ['c1'], ms: 5, owner: 'lead' },
  { key: 'x2', phase: 'closeout', name: 'As Built drawings', span: 'post', from: 0.7, to: 0.92, deps: ['c1'], ms: 5, owner: 'de' },
  { key: 'x3', phase: 'closeout', name: 'Substantial completion', kind: 'milestone', span: 'post', from: 1, to: 1, deps: ['c3', 'x1', 'x2'], ms: 5, owner: 'pm' },
]

export const templateTaskId = (project: Pick<Project, 'code'>, key: string) => `st-${project.code.toLowerCase()}-${key}`

/**
 * Builds a project's schedule from the standard template, placed between its
 * start, install and completion dates. `adjust` moves forecast dates before
 * the forward pass (the seed uses it for slips). Progress comes from today's date.
 */
export function buildScheduleFromTemplate(
  db: DemoDatabase,
  project: Project,
  today: string = todayISO(),
  adjust: { key: string; finishDays?: number; startDays?: number; note?: string }[] = [],
): ScheduleTask[] {
  const S = project.startDate
  const I = project.installDate
  const C = project.substantialCompletion
  const at = (span: 'pre' | 'post', f: number) => {
    const [a, b] = span === 'pre' ? [S, I] : [I, C]
    return shiftISO(a, Math.round(between(a, b) * f))
  }
  const milestones = db.milestones.filter((m) => m.projectId === project.id).sort((a, b) => a.sortOrder - b.sortOrder)
  const members = db.projectMembers.filter((m) => m.projectId === project.id)
  const ownerFor = (role: TemplateRow['owner']) =>
    role === 'pm'
      ? project.pmId
      : (members.find((m) => m.role === role)?.userId ?? (role === 'programmer' ? members.find((m) => m.role === 'de')?.userId : undefined) ?? project.pmId)

  const tasks: ScheduleTask[] = SCHEDULE_TEMPLATE.map((row, i) => {
    const start = at(row.span, row.from)
    const finish = row.kind === 'milestone' ? start : maxISO(start, at(row.span, row.to))
    return {
      id: templateTaskId(project, row.key),
      projectId: project.id,
      phase: row.phase,
      name: row.name,
      kind: row.kind ?? 'task',
      baselineStart: start,
      baselineFinish: finish,
      start,
      finish,
      actualStart: null,
      actualFinish: null,
      percentComplete: 0,
      dependsOn: row.deps.map((k) => templateTaskId(project, k)),
      ownerId: ownerFor(row.owner),
      milestoneId: row.ms === null ? null : (milestones[row.ms]?.id ?? null),
      note: '',
      sortOrder: i,
    }
  })
  // Make the baseline itself consistent with its links
  reschedule(tasks)
  tasks.forEach((t) => {
    t.baselineStart = t.start
    t.baselineFinish = t.finish
  })
  for (const a of adjust) {
    const t = tasks.find((x) => x.id === templateTaskId(project, a.key))
    if (!t) continue
    if (a.startDays) {
      t.start = shiftISO(t.start, a.startDays)
      t.finish = shiftISO(t.finish, a.startDays)
    }
    if (a.finishDays) t.finish = shiftISO(t.finish, a.finishDays)
    if (a.note) t.note = a.note
  }
  reschedule(tasks)

  // Progress follows the calendar: work that should have finished is done, work under way is part done
  for (const t of tasks) {
    if (t.finish < today) {
      t.percentComplete = 100
      t.actualStart = t.start
      t.actualFinish = t.finish
    } else if (t.start <= today && t.kind === 'task') {
      const total = Math.max(1, taskDuration(t))
      t.percentComplete = Math.min(90, Math.max(5, Math.round(((between(t.start, today) / total) * 100) / 5) * 5))
      t.actualStart = t.start
    }
  }
  return tasks
}

// ---------- Reads ----------

export interface ScheduleTaskRow extends ScheduleTask, TaskAnalysis {
  owner: Pick<User, 'id' | 'name' | 'avatarColor'> | null
  predecessors: { id: Id; name: string }[]
}

export interface SchedulePhaseRow {
  phase: ProjectStage
  label: string
  start: string
  finish: string
  baselineStart: string
  baselineFinish: string
  percentComplete: number
  slipDays: number
  critical: boolean
}

export interface ProjectScheduleView {
  projectId: Id
  projectCode: string
  today: string
  tasks: ScheduleTaskRow[]
  phases: SchedulePhaseRow[]
  summary: ScheduleSummary | null
  canEdit: boolean
}

/** Admins, directors and the project's PM change the schedule */
export function canEditSchedule(db: DemoDatabase, projectId: Id, user: User | null = getCurrentUser()): boolean {
  if (!user) return false
  if (isAdmin(user) || /director/i.test(user.title)) return true
  return db.projects.find((p) => p.id === projectId)?.pmId === user.id
}

export function buildScheduleView(db: DemoDatabase, projectId: Id, today: string = todayISO(), user: User | null = getCurrentUser()): ProjectScheduleView | null {
  const project = db.projects.find((p) => p.id === projectId)
  if (!project) return null
  const tasks = db.scheduleTasks.filter((t) => t.projectId === projectId).sort((a, b) => a.sortOrder - b.sortOrder)
  const analysis = analyzeSchedule(tasks, today)
  const rows: ScheduleTaskRow[] = tasks.map((t) => {
    const owner = t.ownerId ? db.users.find((u) => u.id === t.ownerId) : undefined
    return {
      ...t,
      dependsOn: [...t.dependsOn],
      ...analysis.get(t.id)!,
      owner: owner ? { id: owner.id, name: owner.name, avatarColor: owner.avatarColor } : null,
      predecessors: t.dependsOn.flatMap((id) => {
        const p = tasks.find((x) => x.id === id)
        return p ? [{ id: p.id, name: p.name }] : []
      }),
    }
  })
  const phases: SchedulePhaseRow[] = SCHEDULE_PHASES.flatMap((phase) => {
    const mine = rows.filter((t) => t.phase === phase)
    if (!mine.length) return []
    const finish = mine.map((t) => t.actualFinish ?? t.finish).reduce(maxISO)
    const baselineFinish = mine.map((t) => t.baselineFinish).reduce(maxISO)
    return [
      {
        phase,
        label: PHASE_LABEL[phase],
        start: mine.map((t) => t.actualStart ?? t.start).reduce(minISO),
        finish,
        baselineStart: mine.map((t) => t.baselineStart).reduce(minISO),
        baselineFinish,
        percentComplete: mine.every(isTaskComplete) ? 100 : Math.min(99, weightedPercent(mine)),
        slipDays: between(baselineFinish, finish),
        critical: mine.some((t) => t.critical),
      },
    ]
  })
  return {
    projectId,
    projectCode: project.code,
    today,
    tasks: rows,
    phases,
    summary: summarizeSchedule(tasks, today, analysis),
    canEdit: canEditSchedule(db, projectId, user),
  }
}

export async function getProjectSchedule(projectId: Id): Promise<ProjectScheduleView | null> {
  await latency()
  return buildScheduleView(read(), projectId)
}

// ---------- Changes ----------

export type ScheduleTaskPatch = Partial<Pick<ScheduleTask, 'start' | 'finish' | 'percentComplete' | 'note' | 'ownerId'>>

const TRACKED: (keyof ScheduleTask)[] = ['start', 'finish', 'percentComplete', 'actualStart', 'actualFinish', 'note', 'ownerId']

/**
 * Applies a change to one task in a copy of the project's tasks, then pushes
 * dependent tasks. Pure, so the sheet can preview what moves before saving.
 */
export function planTaskChange(tasks: ScheduleTask[], id: Id, patch: ScheduleTaskPatch, today: string = todayISO()) {
  const next = tasks.map((t) => ({ ...t, dependsOn: [...t.dependsOn] }))
  const t = next.find((x) => x.id === id)
  if (!t) throw new Error('Task not found')
  Object.assign(t, patch)
  if (t.kind === 'milestone') {
    if (patch.finish && !patch.start) t.start = t.finish
    t.finish = t.start
  }
  if (t.finish < t.start) throw new Error('Finish is before the start date.')
  t.percentComplete = Math.max(0, Math.min(100, Math.round(t.percentComplete)))
  if (t.percentComplete >= 100) {
    t.actualStart ??= minISO(t.start, today)
    t.actualFinish ??= minISO(t.finish, today)
    if (t.actualFinish < t.actualStart) t.actualStart = t.actualFinish
  } else {
    t.actualFinish = null
    if (t.percentComplete > 0) t.actualStart ??= minISO(t.start, today)
    else t.actualStart = null
  }
  const moved = reschedule(next).filter((m) => m !== id)
  const before = tasks.map((x) => x.finish).reduce(maxISO)
  const after = next.map((x) => x.finish).reduce(maxISO)
  return { tasks: next, moved, finishShiftDays: between(before, after) }
}

export async function updateScheduleTask(id: Id, patch: ScheduleTaskPatch): Promise<{ moved: number; finishShiftDays: number }> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const task = db.scheduleTasks.find((t) => t.id === id)
    if (!task) throw new Error('Task not found')
    if (!canEditSchedule(db, task.projectId, me)) throw new Error('Only the project PM can change the schedule.')
    const project = db.projects.find((p) => p.id === task.projectId)!
    const mine = db.scheduleTasks.filter((t) => t.projectId === task.projectId)
    const plan = planTaskChange(mine, id, patch)
    const at = now().toISOString()
    for (const updated of plan.tasks) {
      const current = mine.find((t) => t.id === updated.id)!
      for (const field of TRACKED) {
        const oldValue = current[field] as string | number | null
        const newValue = updated[field] as string | number | null
        if (String(oldValue ?? '') === String(newValue ?? '')) continue
        db.activity.push({
          id: newId('a'),
          entity: 'scheduleTask',
          entityId: current.id,
          projectId: current.projectId,
          actorId: me.id,
          action: updated.id === id ? 'updated' : 'rescheduled',
          field,
          oldValue: oldValue === null ? null : String(oldValue),
          newValue: newValue === null ? null : String(newValue),
          at,
        })
      }
      Object.assign(current, updated)
    }
    rollupMilestones(db, project.id)
    if (plan.finishShiftDays > 0) {
      const finish = mine.map((t) => t.finish).reduce(maxISO)
      const team = db.projectMembers.filter((m) => m.projectId === project.id && (m.role === 'pm' || m.role === 'de' || m.role === 'lead')).map((m) => m.userId)
      notify(db, {
        event: 'schedule.slipped',
        recipientIds: [project.pmId, ...team, project.leadershipId ?? ''],
        actorId: me.id,
        title: `${project.code} finish moved to ${formatDate(finish)}`,
        body: `${task.name} moved the forecast finish ${plan.finishShiftDays} ${plan.finishShiftDays === 1 ? 'day' : 'days'} later.${patch.note ? ` ${patch.note}` : ''}`,
        link: `/projects/${projectRefOf(project.id)}/schedule?task=${task.id}`,
        projectId: project.id,
        at,
      })
    }
    return { moved: plan.moved.length, finishShiftDays: plan.finishShiftDays }
  })
}

/** Accepts the current forecast as the new approved plan. Slip resets to zero. */
export async function rebaselineSchedule(projectId: Id): Promise<void> {
  await latency()
  const me = requireCurrentUser()
  write((db) => {
    if (!canEditSchedule(db, projectId, me)) throw new Error('Only the project PM can rebaseline the schedule.')
    const tasks = db.scheduleTasks.filter((t) => t.projectId === projectId)
    const oldFinish = tasks.map((t) => t.baselineFinish).reduce(maxISO, '')
    tasks.forEach((t) => {
      t.baselineStart = t.actualStart ?? t.start
      t.baselineFinish = t.actualFinish ?? t.finish
    })
    const newFinish = tasks.map((t) => t.baselineFinish).reduce(maxISO, '')
    db.activity.push({
      id: newId('a'),
      entity: 'scheduleTask',
      entityId: projectId,
      projectId,
      actorId: me.id,
      action: 'rebaselined',
      field: 'baselineFinish',
      oldValue: oldFinish,
      newValue: newFinish,
      at: now().toISOString(),
    })
    rollupMilestones(db, projectId)
  })
}

/** Starts a schedule for a project that has none, from the standard template. */
export async function createScheduleFromTemplate(projectId: Id): Promise<number> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const project = db.projects.find((p) => p.id === projectId)
    if (!project) throw new Error('Project not found')
    if (!canEditSchedule(db, projectId, me)) throw new Error('Only the project PM can build the schedule.')
    if (db.scheduleTasks.some((t) => t.projectId === projectId)) return 0
    const tasks = buildScheduleFromTemplate(db, project)
    db.scheduleTasks.push(...tasks)
    rollupMilestones(db, projectId)
    db.activity.push({ id: newId('a'), entity: 'scheduleTask', entityId: projectId, projectId, actorId: me.id, action: 'created', at: now().toISOString() })
    return tasks.length
  })
}
