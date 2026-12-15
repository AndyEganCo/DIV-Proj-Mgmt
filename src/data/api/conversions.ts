import { daysPast, now, shiftISO, todayISO } from '@/lib/dates'
import { D365_PENDING, type D365Conversion } from '../seed/d365'
import { latency, newId, read, write } from '../store'
import type {
  DemoDatabase,
  HandoffRole,
  HandoffStep,
  Id,
  ISODate,
  Organization,
  Project,
  ProjectConversion,
  Region,
  User,
} from '../types'
import { HANDOFF_ROLES } from '../types'
import { notify } from './notify'
import { getCurrentUser, requireCurrentUser } from './session'
import { projectRefOf } from '@/lib/projectRef'

/**
 * Sales handoff. When sales wins a deal, D365 converts the opportunity to a
 * project. syncConversionsFromD365() stands in for the D365 integration: it reads mock
 * conversions (seed/d365.ts), adds the project and tells directors and PMs.
 * The New projects page tracks each one through handoff until engineering starts.
 */

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')
const userId = (name: string) => `u-${slug(name)}`

/** Who hears about a conversion: directors, the PMs in the project's region, and the named team. */
export function conversionRecipients(db: DemoDatabase, project: Project): string[] {
  const directors = db.users.filter((u) => /director/i.test(u.title)).map((u) => u.id)
  const regionProjects = new Set(db.projects.filter((p) => p.region === project.region).map((p) => p.id))
  const regionPms = db.projectMembers.filter((m) => m.role === 'pm' && regionProjects.has(m.projectId)).map((m) => m.userId)
  const team = db.projectMembers.filter((m) => m.projectId === project.id && ['pm', 'de', 'lead'].includes(m.role)).map((m) => m.userId)
  return [...new Set([...directors, ...regionPms, ...team])]
}

export const formatMoney = (n: number) => `$${n.toLocaleString('en-US')}`

const ROLE_SHORT: Record<HandoffRole, string> = { pm: 'PM', de: 'DE', lead: 'install lead' }

/** Notice text for a conversion. Shared by the seed and syncConversionsFromD365(). */
export function conversionNotice(db: DemoDatabase, project: Project, c: ProjectConversion) {
  const roles = (['pm', 'de', 'lead'] as HandoffRole[]).filter((r) => !db.projectMembers.some((m) => m.projectId === project.id && m.role === r))
  const pm = db.users.find((u) => u.id === project.pmId)
  const open = roles.length ? ` ${roles.map((r) => ROLE_SHORT[r]).join(' and ').replace(/^./, (x) => x.toUpperCase())} still to assign.` : ''
  return {
    title: `New project converted: ${project.code} ${project.name}`,
    body: `${c.salesRep.name} converted ${c.opportunityNumber} in D365, ${formatMoney(c.contractValue)} contract.${pm ? ` PM ${pm.name}.` : ''}${open}`,
    link: `/new-projects?focus=${project.id}`,
  }
}

/** Adds the project, its team, rooms and conversion record. Returns both. */
export function addConvertedProject(db: DemoDatabase, f: D365Conversion, convertedAt: string): { project: Project; conversion: ProjectConversion } {
  let org = db.organizations.find((o) => o.name === f.client)
  if (!org) {
    org = { id: `org-${slug(f.client)}`, name: f.client, kind: 'client' }
    db.organizations.push(org)
  }
  const day = convertedAt.slice(0, 10)
  const projectId = `p-${f.code.toLowerCase()}`
  const project: Project = {
    id: projectId,
    number: f.number,
    // People see the D365 number. The short P- code is the hidden key ids derive from.
    code: f.number,
    key: f.code,
    name: f.name,
    clientOrgId: org.id,
    siteAddress: f.site,
    region: f.region,
    stage: 'handoff',
    startDate: day,
    installDate: shiftISO(day, f.installOffset),
    substantialCompletion: shiftISO(day, f.completionOffset),
    // Sales always names a PM at handoff
    pmId: userId(f.team.pm ?? 'Dana Whitfield'),
    sharePointUrl: `https://diversified.sharepoint.example/sites/DPC/Projects/${f.number}`,
    color: f.color,
    contractValue: f.contractValue,
  }
  db.projects.push(project)
  ;(['pm', 'de', 'lead'] as HandoffRole[]).forEach((role) => {
    const name = f.team[role]
    if (name) db.projectMembers.push({ projectId, userId: userId(name), role })
  })
  ;['u-andy-egan', 'u-dana-whitfield'].forEach((id) => db.projectMembers.push({ projectId, userId: id, role: 'viewer' }))
  f.rooms.rooms.forEach((room, i) =>
    db.locations.push({ id: `loc-${f.code.toLowerCase()}-${slug(f.rooms.building)}-${i}`, projectId, building: f.rooms.building, floor: '1', room }),
  )
  const conversion: ProjectConversion = {
    id: `cv-${f.code.toLowerCase()}`,
    projectId,
    opportunityNumber: f.opportunityNumber,
    quoteNumber: f.quoteNumber,
    convertedAt,
    contractValue: f.contractValue,
    salesRep: f.salesRep,
    syncedAt: convertedAt,
    kickoffDate: null,
    checks: { kickoff: null, bom: null, toldVsSold: null },
  }
  db.conversions.push(conversion)
  return { project, conversion }
}

// ---------- Reading ----------

export const HANDOFF_STEP_LABEL: Record<HandoffStep, string> = {
  kickoff: 'Kickoff scheduled',
  team: 'Team assigned',
  bom: 'BOM in',
  toldVsSold: 'Told vs sold check',
}

export const HANDOFF_ROLE_LABEL: Record<HandoffRole, string> = { pm: 'PM', de: 'DE', lead: 'Install lead' }

/** Where a new project sits in handoff. 'Handed off' means engineering has started. */
export const HANDOFF_STAGES = ['Not started', 'In progress', 'Ready for engineering', 'Handed off'] as const
export type HandoffStage = (typeof HANDOFF_STAGES)[number]

export const CONVERSION_WINDOWS = [14, 30, 90] as const

export interface HandoffStepState {
  key: HandoffStep
  label: string
  done: boolean
  doneAt: string | null
  doneBy: string | null
}

export interface ConversionRow {
  conversion: ProjectConversion
  project: Project
  client: Organization
  /** Everyone in each handoff role. Empty means unfilled. */
  team: Record<HandoffRole, Pick<User, 'id' | 'name' | 'avatarColor'>[]>
  unfilled: HandoffRole[]
  steps: HandoffStepState[]
  stepsDone: number
  stage: HandoffStage
  daysSinceConvert: number
  /** The signed in person can assign the team and tick the checklist */
  canManage: boolean
}

export interface ConversionFilter {
  /** Converted in the last N days. Default 30. */
  days?: number
  region?: Region
  stage?: HandoffStage
  unfilledOnly?: boolean
}

export interface ConversionList {
  rows: ConversionRow[]
  totals: { count: number; contractValue: number; unfilled: number; ready: number }
  regions: Region[]
  /** Latest D365 sync, across every conversion */
  lastSyncedAt: string | null
  /** When the signed in person last opened the page. Null on a first visit. */
  lastSeenAt: string | null
  /** Conversions waiting in D365 that the next sync will pull in */
  pendingInD365: number
}

/** Directors and admins run handoff for every project. A PM runs it for their own. */
export function canManageHandoff(user: Pick<User, 'id' | 'title' | 'appRole'> | null, project: Pick<Project, 'pmId'>): boolean {
  if (!user) return false
  return user.appRole === 'admin' || /director/i.test(user.title) || user.id === project.pmId
}

export function handoffStage(project: Pick<Project, 'stage'>, stepsDone: number): HandoffStage {
  if (project.stage !== 'handoff') return 'Handed off'
  if (stepsDone === 0) return 'Not started'
  return stepsDone === 4 ? 'Ready for engineering' : 'In progress'
}

/** A conversion is new to someone when it synced after their last visit, or in the last 7 days on a first visit. */
export function isNewSince(c: Pick<ProjectConversion, 'syncedAt'>, lastSeenAt: string | null, today: ISODate = todayISO()): boolean {
  if (lastSeenAt) return c.syncedAt > lastSeenAt
  return c.syncedAt.slice(0, 10) >= shiftISO(today, -7)
}

export function buildConversionRow(db: DemoDatabase, c: ProjectConversion, me: User | null = null, today: ISODate = todayISO()): ConversionRow | null {
  const project = db.projects.find((p) => p.id === c.projectId)
  if (!project) return null
  const userName = (id: Id | undefined) => db.users.find((u) => u.id === id)?.name ?? null
  const team = Object.fromEntries(
    HANDOFF_ROLES.map((role) => [
      role,
      db.projectMembers
        .filter((m) => m.projectId === project.id && m.role === role)
        .map((m) => db.users.find((u) => u.id === m.userId))
        .filter((u): u is User => !!u)
        .map(({ id, name, avatarColor }) => ({ id, name, avatarColor })),
    ]),
  ) as ConversionRow['team']
  const unfilled = HANDOFF_ROLES.filter((r) => team[r].length === 0)
  const manual = (key: 'kickoff' | 'bom' | 'toldVsSold'): HandoffStepState => {
    const check = c.checks[key]
    return { key, label: HANDOFF_STEP_LABEL[key], done: !!check, doneAt: check?.doneAt ?? null, doneBy: userName(check?.doneById) }
  }
  const teamDone = unfilled.length === 0
  const steps: HandoffStepState[] = [
    manual('kickoff'),
    { key: 'team', label: HANDOFF_STEP_LABEL.team, done: teamDone, doneAt: null, doneBy: null },
    manual('bom'),
    manual('toldVsSold'),
  ]
  const stepsDone = steps.filter((s) => s.done).length
  return {
    conversion: c,
    project,
    client: db.organizations.find((o) => o.id === project.clientOrgId)!,
    team,
    unfilled,
    steps,
    stepsDone,
    stage: handoffStage(project, stepsDone),
    daysSinceConvert: daysPast(c.convertedAt.slice(0, 10), today),
    canManage: canManageHandoff(me, project),
  }
}

/** Pure filter and rollup, so tests can run it on any database. */
export function listConversionsIn(db: DemoDatabase, filter: ConversionFilter = {}, me: User | null = null, today: ISODate = todayISO()) {
  const days = filter.days ?? 30
  const since = shiftISO(today, -days)
  const inWindow = db.conversions
    .filter((c) => c.convertedAt.slice(0, 10) >= since)
    .map((c) => buildConversionRow(db, c, me, today))
    .filter((r): r is ConversionRow => !!r)
  const regions = [...new Set(inWindow.map((r) => r.project.region))].sort()
  const rows = inWindow
    .filter((r) => !filter.region || r.project.region === filter.region)
    .filter((r) => !filter.stage || r.stage === filter.stage)
    .filter((r) => !filter.unfilledOnly || r.unfilled.length > 0)
    .sort((a, b) => b.conversion.convertedAt.localeCompare(a.conversion.convertedAt))
  return {
    rows,
    regions,
    totals: {
      count: rows.length,
      contractValue: rows.reduce((sum, r) => sum + r.conversion.contractValue, 0),
      unfilled: rows.filter((r) => r.unfilled.length > 0).length,
      ready: rows.filter((r) => r.stage === 'Ready for engineering').length,
    },
  }
}

const SEEN_KEY = 'dph.newProjectsSeen'

export async function listConversions(filter: ConversionFilter = {}): Promise<ConversionList> {
  await latency()
  const db = read()
  const me = getCurrentUser()
  const synced = [
    ...db.conversions.map((c) => c.syncedAt),
    ...db.activity.filter((a) => a.entity === 'conversion' && a.entityId === 'd365').map((a) => a.at),
  ].sort()
  return {
    ...listConversionsIn(db, filter, me),
    lastSyncedAt: synced.at(-1) ?? null,
    lastSeenAt: me ? localStorage.getItem(`${SEEN_KEY}.${me.id}`) : null,
    pendingInD365: D365_PENDING.filter((f) => !db.conversions.some((c) => c.opportunityNumber === f.opportunityNumber)).length,
  }
}

/** Remember this visit, so the next one marks only what converted since. Per person, per device. */
export async function markConversionsSeen(at: string = now().toISOString()): Promise<void> {
  await latency()
  const me = getCurrentUser()
  if (me) localStorage.setItem(`${SEEN_KEY}.${me.id}`, at)
}

/** How many conversions synced since the person's last visit. For the nav count. */
export async function countNewConversions(): Promise<number> {
  await latency()
  const me = getCurrentUser()
  if (!me) return 0
  const seen = localStorage.getItem(`${SEEN_KEY}.${me.id}`)
  return read().conversions.filter((c) => isNewSince(c, seen)).length
}

// ---------- D365 sync (mock) ----------

export interface SyncResult {
  added: Project[]
  syncedAt: string
}

/**
 * Mock of the D365 integration: pulls converted opportunities the hub has not
 * seen yet, adds each as a project in handoff, and tells directors and PMs.
 * Safe to run again: an opportunity already synced is skipped.
 */
export async function syncConversionsFromD365(): Promise<SyncResult> {
  await latency(400)
  const me = requireCurrentUser()
  return write((db) => {
    const syncedAt = now().toISOString()
    const added: Project[] = []
    for (const f of D365_PENDING) {
      if (db.conversions.some((c) => c.opportunityNumber === f.opportunityNumber)) continue
      // Converted in D365 a little before this sync
      const convertedAt = new Date(now().getTime() - (added.length + 1) * 17 * 60 * 1000).toISOString()
      const { project, conversion } = addConvertedProject(db, f, convertedAt)
      conversion.syncedAt = syncedAt
      notify(db, {
        event: 'project.converted',
        recipientIds: conversionRecipients(db, project),
        // The sync job is the actor, so the person who pressed sync hears about it too
        actorId: 'system',
        projectId: project.id,
        at: syncedAt,
        ...conversionNotice(db, project, conversion),
      })
      db.activity.unshift({ id: newId('a'), entity: 'conversion', entityId: conversion.id, projectId: project.id, actorId: me.id, action: 'created', at: syncedAt })
      added.push(project)
    }
    // One row per sync, so the badge shows when D365 was last read even when nothing was new
    db.activity.unshift({ id: newId('a'), entity: 'conversion', entityId: 'd365', projectId: null, actorId: me.id, action: 'synced', newValue: String(added.length), at: syncedAt })
    return { added, syncedAt }
  })
}

// ---------- Handoff changes ----------

function requireManager(db: DemoDatabase, projectId: Id) {
  const me = requireCurrentUser()
  const project = db.projects.find((p) => p.id === projectId)
  if (!project) throw new Error('Project not found')
  if (!canManageHandoff(me, project)) throw new Error('Only the PM or a director can change handoff')
  return { me, project }
}

/** People who can fill a handoff role, people in the project's region first. */
export async function getHandoffCandidates(projectId: Id, role: HandoffRole): Promise<Pick<User, 'id' | 'name' | 'title' | 'region'>[]> {
  await latency()
  const db = read()
  const project = db.projects.find((p) => p.id === projectId)
  const pattern = role === 'pm' ? /project manager|consultant/i : role === 'de' ? /design engineer|systems engineer/i : /install lead/i
  const taken = new Set(db.projectMembers.filter((m) => m.projectId === projectId && m.role === role).map((m) => m.userId))
  return db.users
    .filter((u) => pattern.test(u.title) && !taken.has(u.id))
    .sort((a, b) => Number(b.region === project?.region) - Number(a.region === project?.region) || a.name.localeCompare(b.name))
    .map(({ id, name, title, region }) => ({ id, name, title, region }))
}

/**
 * Fill a handoff role. A new PM replaces the old one and owns the project.
 * A DE or lead is added alongside anyone already there. The person is told.
 */
export async function assignHandoffRole(projectId: Id, role: HandoffRole, userId: Id): Promise<void> {
  await latency()
  write((db) => {
    const { me, project } = requireManager(db, projectId)
    const user = db.users.find((u) => u.id === userId)
    if (!user) throw new Error('Person not found')
    const conversion = db.conversions.find((c) => c.projectId === projectId)
    const at = now().toISOString()
    const previous = db.projectMembers.filter((m) => m.projectId === projectId && m.role === role)
    if (previous.some((m) => m.userId === userId)) return
    const oldName = role === 'pm' ? (db.users.find((u) => u.id === previous[0]?.userId)?.name ?? null) : null
    if (role === 'pm') {
      db.projectMembers = db.projectMembers.filter((m) => !(m.projectId === projectId && m.role === 'pm'))
      project.pmId = userId
    }
    // A viewer who is now on the team keeps one row, in the new role
    db.projectMembers = db.projectMembers.filter((m) => !(m.projectId === projectId && m.userId === userId && m.role === 'viewer'))
    db.projectMembers.push({ projectId, userId, role })
    db.activity.unshift({
      id: newId('a'),
      entity: 'conversion',
      entityId: conversion?.id ?? projectId,
      projectId,
      actorId: me.id,
      action: 'updated',
      field: `team.${role}`,
      oldValue: oldName,
      newValue: user.name,
      at,
    })
    notify(db, {
      event: 'project.roleAssigned',
      recipientIds: [userId],
      actorId: me.id,
      projectId,
      at,
      title: `You are the ${role === 'lead' ? 'install lead' : HANDOFF_ROLE_LABEL[role]} on ${project.code} ${project.name}`,
      body: `${me.name} added you to the team for a newly converted project. Install starts around ${project.installDate}.`,
      link: `/new-projects?focus=${projectId}`,
    })
  })
}

/** Tick or clear a handoff check. Kickoff needs its date. */
export async function setHandoffCheck(
  conversionId: Id,
  step: 'kickoff' | 'bom' | 'toldVsSold',
  done: boolean,
  opts: { kickoffDate?: ISODate } = {},
): Promise<void> {
  await latency()
  write((db) => {
    const c = db.conversions.find((x) => x.id === conversionId)
    if (!c) throw new Error('Conversion not found')
    const { me } = requireManager(db, c.projectId)
    if (step === 'kickoff' && done && !opts.kickoffDate && !c.kickoffDate) throw new Error('Pick the kickoff date first')
    const at = now().toISOString()
    const was = !!c.checks[step]
    const oldDate = c.kickoffDate
    if (step === 'kickoff') c.kickoffDate = done ? (opts.kickoffDate ?? c.kickoffDate) : null
    c.checks[step] = done ? (c.checks[step] && !opts.kickoffDate ? c.checks[step] : { doneAt: at, doneById: me.id }) : null
    if (was !== done)
      db.activity.unshift({ id: newId('a'), entity: 'conversion', entityId: c.id, projectId: c.projectId, actorId: me.id, action: 'updated', field: `handoff.${step}`, oldValue: was ? 'done' : 'open', newValue: done ? 'done' : 'open', at })
    if (step === 'kickoff' && oldDate !== c.kickoffDate)
      db.activity.unshift({ id: newId('a'), entity: 'conversion', entityId: c.id, projectId: c.projectId, actorId: me.id, action: 'updated', field: 'kickoffDate', oldValue: oldDate, newValue: c.kickoffDate, at })
  })
}

/** Handoff is complete: move the project into engineering. */
export async function startEngineering(projectId: Id): Promise<void> {
  await latency()
  write((db) => {
    const { me, project } = requireManager(db, projectId)
    const c = db.conversions.find((x) => x.projectId === projectId)
    const row = c && buildConversionRow(db, c, me)
    if (!row || row.stage !== 'Ready for engineering') throw new Error('Finish the handoff checklist first')
    const at = now().toISOString()
    project.stage = 'engineering'
    db.activity.unshift({ id: newId('a'), entity: 'conversion', entityId: c.id, projectId, actorId: me.id, action: 'updated', field: 'stage', oldValue: 'handoff', newValue: 'engineering', at })
    const team = db.projectMembers.filter((m) => m.projectId === projectId && (HANDOFF_ROLES as readonly string[]).includes(m.role)).map((m) => m.userId)
    notify(db, {
      event: 'project.converted',
      recipientIds: team,
      actorId: me.id,
      projectId,
      at,
      title: `${project.code} is out of handoff and into engineering`,
      body: `${me.name} closed the handoff checklist for ${project.name}. Kickoff is done, the team is set, the BOM is in and told vs sold is checked.`,
      link: `/projects/${projectRefOf(projectId)}`,
    })
  })
}
