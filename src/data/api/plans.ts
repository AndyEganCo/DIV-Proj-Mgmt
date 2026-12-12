import { daysPast, todayISO } from '@/lib/dates'
import { latency, newId, read, write } from '../store'
import type { DemoDatabase, Id, Issue, IssuePin, IssuePriority, IssueStatus, Location } from '../types'
import { createIssue, isClosed, issueNumber, updateIssue } from './issues'
import { requireCurrentUser } from './session'

/**
 * Floor plans with issue pins. In the demo each building and floor becomes one
 * plan sheet drawn from the project's rooms. The real version reads the
 * architectural backgrounds from the SharePoint drawings library.
 */

export interface PlanRoom {
  locationId: Id
  room: string
  /** Fractions of the sheet, 0 to 1 */
  x: number
  y: number
  w: number
  h: number
}

export interface FloorPlan {
  /** building|floor */
  id: string
  building: string
  floor: string
  sheet: string
  title: string
  rooms: PlanRoom[]
}

export type PinTone = 'danger' | 'warn' | 'open' | 'done'

export interface PlanPin {
  issueId: Id
  number: string
  title: string
  status: IssueStatus
  priority: IssuePriority
  dueDate: string | null
  planId: string
  room: string | null
  x: number
  y: number
  /** False when the pin sits at the room's default spot (no one placed it yet) */
  placed: boolean
  tone: PinTone
  closed: boolean
}

export interface ProjectPlans {
  plans: FloorPlan[]
  pins: PlanPin[]
  /** Open issues with no room and no pin, so they cannot show on a sheet yet */
  unplaced: { issueId: Id; number: string; title: string }[]
}

export const planId = (building: string, floor: string) => `${building}|${floor}`

const MARGIN = 0.03
const GAP = 0.015

/** Split rooms into rectangles: the first (main) room on the left, the rest in a grid on the right. */
export function layoutRooms(rooms: { locationId: Id; room: string }[]): PlanRoom[] {
  const inner = 1 - MARGIN * 2
  if (rooms.length === 0) return []
  if (rooms.length === 1) return [{ ...rooms[0], x: MARGIN, y: MARGIN, w: inner, h: inner }]
  const mainW = rooms.length === 2 ? inner * 0.6 : inner * 0.5
  const out: PlanRoom[] = [{ ...rooms[0], x: MARGIN, y: MARGIN, w: mainW, h: inner }]
  const rest = rooms.slice(1)
  const cols = rest.length > 3 ? 2 : 1
  const rows = Math.ceil(rest.length / cols)
  const left = MARGIN + mainW + GAP
  const areaW = 1 - MARGIN - left
  const cellW = (areaW - GAP * (cols - 1)) / cols
  const cellH = (inner - GAP * (rows - 1)) / rows
  rest.forEach((r, i) => {
    const col = i % cols
    const row = Math.floor(i / cols)
    // The last cell in an odd grid spans both columns so the sheet has no hole
    const spans = cols === 2 && i === rest.length - 1 && rest.length % 2 === 1
    out.push({ ...r, x: left + col * (cellW + GAP), y: MARGIN + row * (cellH + GAP), w: spans ? areaW : cellW, h: cellH })
  })
  return out
}

/** One sheet per building and floor, in the order rooms were listed. */
export function buildPlans(locations: Location[]): FloorPlan[] {
  const buildings: string[] = []
  const groups = new Map<string, Location[]>()
  for (const l of locations) {
    if (!buildings.includes(l.building)) buildings.push(l.building)
    const key = planId(l.building, l.floor)
    groups.set(key, [...(groups.get(key) ?? []), l])
  }
  const plans: FloorPlan[] = []
  for (const [key, locs] of groups) {
    const { building, floor } = locs[0]
    const b = buildings.indexOf(building) + 1
    plans.push({
      id: key,
      building,
      floor,
      sheet: `A-${b}${String(floor).padStart(2, '0')}`,
      title: `${building}, level ${floor}`,
      rooms: layoutRooms(locs.map((l) => ({ locationId: l.id, room: l.room }))),
    })
  }
  return plans.sort((a, b) => buildings.indexOf(a.building) - buildings.indexOf(b.building) || a.floor.localeCompare(b.floor))
}

export const clamp01 = (n: number) => Math.min(1, Math.max(0, Number.isFinite(n) ? n : 0))

/** The room under a point on the sheet, or null for corridors and margins */
export function roomAt(plan: Pick<FloorPlan, 'rooms'>, x: number, y: number): PlanRoom | null {
  return plan.rooms.find((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) ?? null
}

/** Where an issue shows when nobody placed it: inside its room, spread by issue number so pins do not stack. */
export function defaultPinPosition(room: Pick<PlanRoom, 'x' | 'y' | 'w' | 'h'>, seq: number) {
  const fx = ((seq * 37) % 100) / 100
  const fy = ((seq * 61) % 100) / 100
  return { x: room.x + room.w * (0.2 + fx * 0.6), y: room.y + room.h * (0.2 + fy * 0.6) }
}

export function pinTone(issue: Pick<Issue, 'status' | 'priority' | 'dueDate'>, today = todayISO()): PinTone {
  if (isClosed(issue.status)) return 'done'
  if (issue.priority === 'Critical' || (issue.dueDate && daysPast(issue.dueDate, today) > 0)) return 'danger'
  if (issue.status === 'Waiting on Info' || issue.status === 'On Hold' || (issue.dueDate && daysPast(issue.dueDate, today) >= -2)) return 'warn'
  return 'open'
}

export function buildProjectPlans(db: Pick<DemoDatabase, 'locations' | 'issues' | 'issuePins'>, projectId: Id, today = todayISO()): ProjectPlans {
  const plans = buildPlans(db.locations.filter((l) => l.projectId === projectId))
  const byId = new Map(plans.map((p) => [p.id, p]))
  const pins: PlanPin[] = []
  const unplaced: ProjectPlans['unplaced'] = []
  const issues = db.issues.filter((i) => i.projectId === projectId).sort((a, b) => a.seq - b.seq)
  for (const issue of issues) {
    const base = {
      issueId: issue.id,
      number: issueNumber(issue.seq),
      title: issue.title,
      status: issue.status,
      priority: issue.priority,
      dueDate: issue.dueDate,
      tone: pinTone(issue, today),
      closed: isClosed(issue.status),
    }
    const pin = db.issuePins.find((p) => p.issueId === issue.id)
    const pinPlan = pin ? byId.get(planId(pin.building, pin.floor)) : undefined
    if (pin && pinPlan) {
      pins.push({ ...base, planId: pinPlan.id, room: roomAt(pinPlan, pin.x, pin.y)?.room ?? null, x: pin.x, y: pin.y, placed: true })
      continue
    }
    const loc = issue.locationId ? db.locations.find((l) => l.id === issue.locationId) : undefined
    const plan = loc ? byId.get(planId(loc.building, loc.floor)) : undefined
    const room = plan?.rooms.find((r) => r.locationId === loc?.id)
    if (plan && room) {
      pins.push({ ...base, planId: plan.id, room: room.room, ...defaultPinPosition(room, issue.seq), placed: false })
    } else if (!base.closed) {
      unplaced.push({ issueId: issue.id, number: base.number, title: issue.title })
    }
  }
  return { plans, pins, unplaced }
}

export async function getProjectPlans(projectId: Id): Promise<ProjectPlans> {
  await latency()
  return buildProjectPlans(read(), projectId)
}

function findPlan(projectId: Id, id: string): FloorPlan {
  const plan = buildPlans(read().locations.filter((l) => l.projectId === projectId)).find((p) => p.id === id)
  if (!plan) throw new Error('Plan sheet not found')
  return plan
}

/**
 * Put an issue's pin at a spot on a sheet. If the spot is inside a room the
 * issue's location follows it (audited like any other location change).
 */
export async function placeIssuePin(issueId: Id, id: string, x: number, y: number): Promise<IssuePin> {
  await latency()
  const me = requireCurrentUser()
  const issue = read().issues.find((i) => i.id === issueId)
  if (!issue) throw new Error('Issue not found')
  const plan = findPlan(issue.projectId, id)
  const px = clamp01(x)
  const py = clamp01(y)
  const pin = write((db) => {
    const existing = db.issuePins.find((p) => p.issueId === issueId)
    const next: IssuePin = {
      id: existing?.id ?? newId('pin'),
      projectId: issue.projectId,
      issueId,
      building: plan.building,
      floor: plan.floor,
      x: px,
      y: py,
      createdAt: new Date().toISOString(),
      createdById: me.id,
    }
    db.issuePins = [...db.issuePins.filter((p) => p.issueId !== issueId), next]
    return next
  })
  const room = roomAt(plan, px, py)
  if (room && room.locationId !== issue.locationId) await updateIssue(issueId, { locationId: room.locationId })
  return pin
}

export async function removeIssuePin(issueId: Id): Promise<void> {
  await latency()
  requireCurrentUser()
  write((db) => {
    db.issuePins = db.issuePins.filter((p) => p.issueId !== issueId)
  })
}

export interface PinnedIssueInput {
  title: string
  description?: string
  priority?: IssuePriority
  assigneeId?: Id | null
}

/** Tap a spot on the sheet, describe the problem, and the issue is logged with its room and pin. */
export async function createIssueAtPin(projectId: Id, id: string, x: number, y: number, input: PinnedIssueInput): Promise<Issue> {
  const title = input.title.trim()
  if (!title) throw new Error('Give the issue a title.')
  const plan = findPlan(projectId, id)
  const room = roomAt(plan, clamp01(x), clamp01(y))
  const issue = await createIssue({
    projectId,
    title,
    description: input.description?.trim() ?? '',
    priority: input.priority ?? 'Medium',
    assigneeId: input.assigneeId ?? null,
    locationId: room?.locationId ?? null,
  })
  await placeIssuePin(issue.id, id, x, y)
  return issue
}
