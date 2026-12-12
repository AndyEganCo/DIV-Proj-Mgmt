import { formatDate, shiftISO } from '@/lib/dates'
import type { DemoDatabase } from '../types'

/** Last week's update on the hero project, so the history is not empty. Fixed values. */
export function seedClientUpdates(db: DemoDatabase, today: string) {
  const project = db.projects.find((p) => p.code === 'P-1042')
  const report = db.statusReports
    .filter((r) => r.projectId === project?.id && r.status === 'published')
    .sort((a, b) => b.weekOf.localeCompare(a.weekOf))[1]
  if (!project || !report) return
  const client = db.organizations.find((o) => o.id === project.clientOrgId)
  const to = db.contacts.filter((c) => c.company === client?.name).map((c) => c.id)
  if (!to.length) return
  db.clientUpdates.push({
    id: 'cu-seed-1',
    projectId: project.id,
    statusReportId: report.id,
    subject: `${project.name}: weekly update, week of ${formatDate(report.weekOf, 'MMM d')}`,
    body: report.narrative.summary,
    toContactIds: to,
    sentById: project.pmId,
    sentAt: `${shiftISO(today, -7)}T21:10:00.000Z`,
  })
}
