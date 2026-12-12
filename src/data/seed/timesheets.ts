import { shiftISO } from '@/lib/dates'
import { prefillRows, rowTotal } from '../api/timesheets'
import { weekStartOf } from '../api/scheduling'
import { notify } from '../api/notify'
import type { DemoDatabase, Id, ISODate, Timesheet, TimesheetRow } from '../types'

/**
 * Six weeks of timesheets, built from each person's bookings with the small
 * changes real weeks have: travel on site weeks, a long Thursday, a morning
 * of training. Weeks before last are approved, last week is mostly waiting on
 * Dana, one was returned, and a few people have not submitted yet.
 * Fixed values only (a hash of ids), so nothing here shifts the random stream.
 */

const WEEKS_BACK = 6
const APPROVER = 'u-dana-whitfield'

/** Small stable hash so variance is the same every day the demo is seeded. */
export function hashOf(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return Math.abs(h)
}

function adjust(rows: TimesheetRow[], userId: Id, weekStart: ISODate, internalMorning: boolean): TimesheetRow[] {
  const h = hashOf(`${userId}|${weekStart}`)
  const out = rows.map((r) => ({ ...r, hours: [...r.hours] }))
  const first = out[0]
  if (!first) return out
  // Site weeks: travel out Monday morning and back Friday afternoon
  const site = out.find((r) => r.category === 'On Site' || r.category === 'Commissioning' || r.category === 'Site Visit')
  if (site && h % 3 !== 0) {
    out.push({ id: `${site.id}-travel`, projectId: site.projectId, category: 'Travel', hours: [3, 0, 0, 0, 2.5, 0, 0], note: 'Flight and drive to site', assignmentId: null })
  }
  // A long day before a deadline
  if (h % 4 === 0) first.hours[3] += 2
  if (h % 9 === 0) first.hours[5] += 4
  // Internal time: sprint planning, training, the odd short Friday
  if (internalMorning || h % 5 === 0) {
    const from = out.find((r) => r.hours[0] >= 4) ?? first
    from.hours[0] = Math.max(0, from.hours[0] - 2)
    out.push({ id: `${first.id}-internal`, projectId: null, category: 'Internal', hours: [2, 0, 0, 0, 0, 0, 0], note: 'Sprint planning and team meeting', assignmentId: null })
  }
  if (h % 7 === 0) first.hours[4] = Math.max(0, first.hours[4] - 2)
  return out.filter((r) => rowTotal(r) > 0)
}

export function seedTimesheets(db: DemoDatabase, today: ISODate) {
  const thisWeek = weekStartOf(today)
  const people = new Set<Id>([
    ...db.assignments.map((a) => a.userId),
    ...db.projects.filter((p) => p.stage !== 'handoff').map((p) => p.pmId),
    ...db.projectMembers.filter((m) => m.role === 'lead' || m.role === 'installer').map((m) => m.userId),
  ])
  const ids = [...people].filter((id) => db.users.some((u) => u.id === id)).sort()
  // A few people have not submitted last week yet. Never a demo persona, so each sign in has a clean story.
  const personas = new Set(['u-marcus-bell', 'u-jordan-pike', 'u-wes-harlan', 'u-dana-whitfield', 'u-andy-egan'])
  const late = new Set(ids.filter((id) => !personas.has(id) && hashOf(id) % 6 === 0).slice(0, 4))

  for (let w = WEEKS_BACK; w >= 1; w--) {
    const weekStart = shiftISO(thisWeek, -7 * w)
    const friday = shiftISO(weekStart, 4)
    for (const userId of ids) {
      if (w === 1 && late.has(userId)) continue
      const base = prefillRows(db, userId, weekStart)
      if (!base.length) continue
      const rows = adjust(base, userId, weekStart, w === 2 || w === 4).map((r, i) => ({ ...r, id: `tr-${userId.slice(2)}-${weekStart}-${i}` }))
      const sheet: Timesheet = {
        id: `ts-${userId.slice(2)}-${weekStart}`,
        userId,
        weekStart,
        status: w === 1 ? 'Submitted' : 'Approved',
        rows,
        updatedAt: `${friday}T21:${String(10 + (hashOf(userId) % 40)).padStart(2, '0')}:00.000Z`,
        submittedAt: `${friday}T21:${String(10 + (hashOf(userId) % 40)).padStart(2, '0')}:00.000Z`,
        decidedById: w === 1 ? null : APPROVER,
        decidedAt: w === 1 ? null : `${shiftISO(weekStart, 7)}T15:${String(hashOf(userId + weekStart) % 50).padStart(2, '0')}:00.000Z`,
        decisionNote: '',
      }
      db.timesheets.push(sheet)
    }
  }

  // Jordan's last week came back: hours on the wrong project
  const lastWeek = shiftISO(thisWeek, -7)
  const jordan = db.timesheets.find((t) => t.userId === 'u-jordan-pike' && t.weekStart === lastWeek)
  if (jordan) {
    jordan.status = 'Returned'
    jordan.decidedById = APPROVER
    jordan.decidedAt = `${thisWeek}T14:20:00.000Z`
    const row = jordan.rows[0]
    const code = db.projects.find((p) => p.id === row.projectId)?.code ?? 'the project'
    jordan.decisionNote = `Thursday has ${row.hours[3]} hours of ${row.category} on ${code}. If part of that was markups for another project, split it out and resubmit.`
    const nBefore = db.notifications.length
    const oBefore = db.outbox.length
    notify(db, {
      event: 'timesheet.returned',
      recipientIds: [jordan.userId],
      actorId: APPROVER,
      title: 'Timesheet returned',
      body: `Dana Whitfield: ${jordan.decisionNote}`,
      link: `/timesheets?week=${lastWeek}`,
      projectId: null,
      at: jordan.decidedAt,
    })
    // Fixed ids so the seed is the same on every load
    db.notifications.slice(0, db.notifications.length - nBefore).forEach((n, i) => (n.id = `n-ts-returned-${i + 1}`))
    db.outbox.slice(0, db.outbox.length - oBefore).forEach((m, i) => (m.id = `ob-ts-returned-${i + 1}`))
  }
}
