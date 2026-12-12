import { shiftISO } from '@/lib/dates'
import type { ActionItem, DemoDatabase, MeetingMinutes } from '../types'

/**
 * Two past weekly calls on the hero project and one on Riverside, published,
 * with action items. Some already became issues. Fixed values only.
 */
export function seedMinutes(db: DemoDatabase, today: string) {
  const plan: [code: string, weeksAgo: number][] = [
    ['P-1042', 2],
    ['P-1042', 1],
    ['P-1057', 1],
  ]
  plan.forEach(([code, weeksAgo], n) => {
    const project = db.projects.find((p) => p.code === code)
    if (!project) return
    const team = db.projectMembers.filter((m) => m.projectId === project.id && m.role !== 'viewer')
    const byRole = (role: string) => team.find((m) => m.role === role)?.userId ?? project.pmId
    const date = shiftISO(today, -7 * weeksAgo - 1)
    const at = `${date}T17:30:00.000Z`
    const openIssues = db.issues.filter((i) => i.projectId === project.id && i.status !== 'Complete' && i.status !== 'Cancelled')
    const linked = openIssues[n % Math.max(1, openIssues.length)]
    const items: ActionItem[] = [
      {
        id: `ai-${project.code.toLowerCase()}-${weeksAgo}-1`,
        text: 'Send the owner IT team the network requirements doc with a sign off date',
        ownerId: byRole('de'),
        dueDate: shiftISO(date, 3),
        issueId: null,
        done: weeksAgo === 2,
      },
      {
        id: `ai-${project.code.toLowerCase()}-${weeksAgo}-2`,
        text: 'Confirm balcony circuits with the EC and price temporary power',
        ownerId: byRole('lead'),
        dueDate: shiftISO(date, 5),
        issueId: weeksAgo === 1 && linked ? linked.id : null,
        done: false,
      },
      {
        id: `ai-${project.code.toLowerCase()}-${weeksAgo}-3`,
        text: 'Book the programmer for commissioning week and name a backup',
        ownerId: project.pmId,
        dueDate: shiftISO(date, 7),
        issueId: null,
        done: weeksAgo === 2,
      },
    ]
    const minutes: MeetingMinutes = {
      id: `mm-${project.code.toLowerCase()}-${weeksAgo}`,
      projectId: project.id,
      title: 'Weekly project call',
      date,
      attendeeIds: team.map((m) => m.userId),
      guests: ['GC superintendent', 'Owner rep'],
      notes:
        weeksAgo === 2
          ? 'Rough in is 80 percent complete. GC drywall in the FOH is behind a week. Rack staging starts Monday at the warehouse.'
          : 'Drywall caught up in the FOH. Balcony power is still open with the EC. LED processor ship date confirmed by the vendor.',
      decisions:
        weeksAgo === 2
          ? ['Stage racks off site to protect the install window', 'Hold the IFC Rev 2 camera move, no CO needed']
          : ['Owner rep approved the temporary power approach pending price'],
      actionItems: items,
      status: 'published',
      publishedAt: at,
      createdById: project.pmId,
      createdAt: `${date}T16:00:00.000Z`,
      updatedAt: at,
    }
    db.minutes.push(minutes)
    db.activity.push({
      id: `a-${minutes.id}-p`,
      entity: 'minutes',
      entityId: minutes.id,
      projectId: project.id,
      actorId: project.pmId,
      action: 'published',
      at,
    })
  })
}
