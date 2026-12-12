import { todayISO } from '@/lib/dates'
import { buildScheduleFromTemplate, rollupMilestones } from '../api/projectSchedule'
import type { DemoDatabase } from '../types'

/**
 * Project schedules for the demo projects, from the standard template with a
 * few realistic slips. Fixed values only, so nothing here shifts the random
 * stream. Runs after the status report seed, which creates the milestones the
 * schedule rolls into.
 */
const SLIPS: Record<string, { key: string; finishDays?: number; startDays?: number; note: string }[]> = {
  // Grace Fellowship: the delayed display shipment holds up device install and pushes the finish
  'P-1042': [
    { key: 'i2', finishDays: 8, note: 'Lobby and Student Building displays are on a delayed shipment. Install resumes when they land.' },
    { key: 'i3', finishDays: 3, note: 'Extra terminations in the Broadcast Control room after the CO.' },
  ],
  // Riverside: training waits on the client's staff, float absorbs it
  'P-1057': [{ key: 'c2', startDays: 4, note: 'Client asked to move training after their season opener.' }],
  // Northgate: client design review running long, still inside float
  'P-1063': [{ key: 'e2', finishDays: 12, note: 'Second round of comments from the broadcast engineering team.' }],
  // Harbor Point: vendor backorder on long lead gear eats the float before install
  'P-1071': [{ key: 'p2', finishDays: 30, note: 'Vendor backorder on the LED wall processors, about 30 days. New ship date confirmed.' }],
  // Lakeside: ceiling access held by the GC, rough in starts late
  'P-1078': [{ key: 'i1', finishDays: 12, note: 'GC held ceiling access in the Esports Arena for 12 days.' }],
}

export function seedProjectSchedules(db: DemoDatabase, today = todayISO()) {
  db.projects.forEach((project) => {
    db.scheduleTasks.push(...buildScheduleFromTemplate(db, project, today, SLIPS[project.code] ?? []))
    rollupMilestones(db, project.id)
  })
}
