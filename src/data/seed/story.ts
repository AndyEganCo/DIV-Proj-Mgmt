import { shiftISO, todayISO } from '@/lib/dates'
import { findIssuesOnSupersededDrawings, findLateShipments, findOverbookedNextSprint, nextSprint, STORY_PROJECT_ID } from '../api/demo'
import { isClosed } from '../api/issues'
import { taskTitle } from '../api/scheduleMath'
import { computeWeekLoad, timeOffFor, weeksBetween } from '../api/scheduling'
import type { DemoDatabase } from '../types'

/**
 * Makes sure the demo script always has its three moments on Grace Fellowship,
 * whatever the random seed produced. Uses fixed values only, so it never shifts
 * the random stream for anything seeded after it.
 */
export function seedDemoStory(db: DemoDatabase, today = todayISO()) {
  // 1. A late shipment on Grace Fellowship
  if (!findLateShipments(db, STORY_PROJECT_ID, today).length) {
    const pos = db.purchaseOrders.filter((p) => p.projectId === STORY_PROJECT_ID)
    const mine = db.shipments.filter((x) => pos.some((p) => p.id === x.poId))
    const neededBy = (x: (typeof mine)[number]) => pos.find((p) => p.id === x.poId)!.neededBy
    // Prefer gear still on the way, else the shipment needed last
    const s =
      mine.find((x) => x.status !== 'Received' && x.status !== 'Delivered') ?? [...mine].sort((a, b) => neededBy(b).localeCompare(neededBy(a)))[0]
    if (s) {
      const po = pos.find((p) => p.id === s.poId)!
      s.status = 'Delayed'
      s.eta = shiftISO(po.neededBy > today ? po.neededBy : today, 6)
      s.shipDate ??= shiftISO(today, -4)
      s.deliveredDate = null
      s.receivedById = null
      s.trackingNumber ||= `7781${po.number.slice(3)}0042`
      db.poLines.filter((l) => s.lineIds.includes(l.id)).forEach((l) => (l.receivedQty = 0))
    }
  }

  // 2. The lead DE over booked next sprint
  const sprint = nextSprint(db, today)
  const jordan = db.users.find((u) => u.id === 'u-jordan-pike')
  if (sprint && jordan && !findOverbookedNextSprint(db, today).people.some((p) => p.user.id === jordan.id)) {
    const mine = db.assignments.filter((a) => a.userId === jordan.id)
    const off = timeOffFor(jordan, db.timeOff)
    const peak = Math.max(0, ...weeksBetween(sprint).map((w) => computeWeekLoad(jordan, w, mine, off).loadPct))
    const project = db.projects.find((p) => p.code === 'P-1071') ?? db.projects[0]
    // Stop the day before any PTO in the sprint, so the beat is an over booking and not a PTO clash
    const firstOff = off.filter((t) => t.start > sprint.start && t.start <= sprint.end).map((t) => t.start).sort()[0]
    const end = firstOff ? shiftISO(firstOff, new Date(`${firstOff}T12:00:00`).getDay() === 1 ? -3 : -1) : sprint.end
    db.assignments.push({
      id: 'as-story-1',
      userId: jordan.id,
      projectId: project.id,
      title: taskTitle(project, 'BOM Review', 'second pass'),
      workType: 'BOM Review',
      start: sprint.start,
      end,
      allocation: Math.max(50, 150 - peak),
      onSite: false,
      status: 'Planned',
      percentComplete: 0,
      notes: 'Owner asked for a second BOM pass before ordering',
      requestedById: project.pmId,
      approvedById: null,
    })
  }

  // 3. An open issue still pointing at a superseded drawing
  if (!findIssuesOnSupersededDrawings(db, STORY_PROJECT_ID).length) {
    const oldRev = db.revisions.find((r) => r.documentId === `d-${STORY_PROJECT_ID.slice(2)}-dwg` && r.status === 'superseded' && r.purpose === 'IFC')
    const issue = db.issues
      .filter((i) => i.projectId === STORY_PROJECT_ID && !isClosed(i.status) && !i.documentRevisionId)
      .sort((a, b) => a.seq - b.seq)[0]
    if (oldRev && issue) issue.documentRevisionId = oldRev.id
  }
}
