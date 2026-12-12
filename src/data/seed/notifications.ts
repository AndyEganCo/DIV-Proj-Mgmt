import { daysPast, formatDate, now, shiftISO, todayISO } from '@/lib/dates'
import { notify } from '../api/notify'
import type { DemoDatabase, Issue } from '../types'

const WINDOW_DAYS = 10
const SYSTEM = 'system'

/** Cheap stable hash so read state does not depend on the shared random stream. */
const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)

/**
 * Replays the last ten days of seeded activity through the real notify()
 * engine, so every persona opens the demo with a believable bell, and the
 * Email and Teams outbox shows what would have gone out. Run after prefs are seeded.
 */
export function seedNotifications(db: DemoDatabase) {
  const today = todayISO()
  const since = shiftISO(today, -WINDOW_DAYS)
  const nowIso = now().toISOString()
  // Some seeded comments land a day or two ahead; only replay what has happened
  const inWindow = (at: string) => at.slice(0, 10) >= since && at <= nowIso
  const project = (id: string) => db.projects.find((p) => p.id === id)!
  const label = (i: Issue) => `${project(i.projectId).code} T-${String(i.seq).padStart(4, '0')}`
  const link = (i: Issue) => `/projects/${i.projectId}/issues/${i.id}`
  const name = (id: string) => db.users.find((u) => u.id === id)?.name ?? 'Someone'
  const peopleWith = (issueId: string, ...roles: string[]) =>
    db.issuePeople.filter((p) => p.issueId === issueId && roles.includes(p.role)).map((p) => p.personId)
  const membersWith = (projectId: string, ...roles: string[]) =>
    db.projectMembers.filter((m) => m.projectId === projectId && roles.includes(m.role)).map((m) => m.userId)

  for (const issue of db.issues) {
    if (inWindow(issue.createdAt))
      notify(db, {
        event: 'issue.created',
        recipientIds: [issue.assigneeId ?? '', issue.ownerPmId, ...peopleWith(issue.id, 'responsible', 'watcher')],
        actorId: issue.createdById,
        title: `New issue ${label(issue)}: ${issue.title}`,
        body: `${name(issue.createdById)} logged a ${issue.priority.toLowerCase()} priority issue on ${project(issue.projectId).name}.`,
        link: link(issue),
        projectId: issue.projectId,
        at: issue.createdAt,
      })

    for (const c of db.comments.filter((x) => x.issueId === issue.id && inWindow(x.createdAt)))
      notify(db, {
        event: 'issue.commented',
        recipientIds: [issue.assigneeId ?? '', issue.ownerPmId, ...peopleWith(issue.id, 'watcher')],
        actorId: c.authorId,
        title: `New update on ${label(issue)}`,
        body: `${name(c.authorId)}: ${c.body}`,
        link: link(issue),
        projectId: issue.projectId,
        at: c.createdAt,
      })

    if (issue.closedDate && inWindow(`${issue.closedDate}T16:00:00.000Z`))
      notify(db, {
        event: 'issue.closed',
        recipientIds: [issue.ownerPmId, issue.assigneeId ?? '', ...peopleWith(issue.id, 'informComplete', 'watcher', 'responsible')],
        actorId: issue.updatedById,
        title: `${label(issue)} ${issue.status === 'Complete' ? 'completed' : 'cancelled'}`,
        body: issue.title,
        link: link(issue),
        projectId: issue.projectId,
        at: `${issue.closedDate}T16:00:00.000Z`,
      })

    // The overnight job: items due tomorrow, and items that went past due today
    const open = !issue.closedDate && issue.dueDate
    if (open && daysPast(issue.dueDate!) === -1)
      notify(db, {
        event: 'issue.dueSoon',
        recipientIds: [issue.assigneeId ?? ''],
        actorId: SYSTEM,
        title: `${label(issue)} is due tomorrow`,
        body: issue.title,
        link: link(issue),
        projectId: issue.projectId,
        at: `${shiftISO(today, -1)}T23:00:00.000Z`,
      })
    if (open && daysPast(issue.dueDate!) === 1)
      notify(db, {
        event: 'issue.pastDue',
        recipientIds: [issue.assigneeId ?? '', issue.ownerPmId],
        actorId: SYSTEM,
        title: `${label(issue)} is past due`,
        body: `${issue.title}. It was due yesterday.`,
        link: link(issue),
        projectId: issue.projectId,
        at: `${shiftISO(today, -1)}T23:00:00.000Z`,
      })
  }

  for (const rev of db.revisions.filter((r) => inWindow(r.issuedAt) && r.status === 'current')) {
    const doc = db.documents.find((d) => d.id === rev.documentId)!
    notify(db, {
      event: 'document.revised',
      recipientIds: membersWith(doc.projectId, 'pm', 'lead', 'installer'),
      actorId: rev.issuedById,
      title: `${doc.number} ${rev.label} issued`,
      body: `${name(rev.issuedById)} issued ${doc.title} ${rev.label} for ${rev.purpose}. ${rev.changeSummary}.`,
      link: `/projects/${doc.projectId}/documents/${doc.id}`,
      projectId: doc.projectId,
      at: rev.issuedAt,
    })
  }

  for (const s of db.shipments.filter((x) => x.status === 'Delayed')) {
    const po = db.purchaseOrders.find((p) => p.id === s.poId)!
    notify(db, {
      event: 'shipment.late',
      recipientIds: membersWith(po.projectId, 'pm', 'lead'),
      actorId: SYSTEM,
      title: `${po.number} from ${po.vendor} is delayed`,
      body: `${s.carrier} ${s.trackingNumber || 'no tracking yet'}. ${s.eta ? `New ETA ${formatDate(s.eta, 'MMM d')}.` : 'No new ETA yet.'}`,
      link: `/projects/${po.projectId}/shipping`,
      projectId: po.projectId,
      at: `${shiftISO(today, -1)}T14:30:00.000Z`,
    })
  }

  // A few hand placed notices so every demo persona has something fresh to click
  const openOn = (projectId: string) => db.issues.filter((i) => i.projectId === projectId && !i.closedDate)
  const [forJordan] = openOn('p-p-1057')
  const [, assignJordan] = openOn('p-p-1042')
  const [, , forDana] = openOn('p-p-1042')
  const yesterday = shiftISO(today, -1)
  if (forJordan)
    notify(db, {
      event: 'issue.mentioned',
      recipientIds: ['u-jordan-pike'],
      actorId: 'u-erin-castillo',
      title: `Erin Castillo mentioned you on ${label(forJordan)}`,
      body: 'Jordan, can you confirm the DSP file on site matches IFC Rev 2 before we start commissioning?',
      link: link(forJordan),
      projectId: forJordan.projectId,
      at: `${yesterday}T22:10:00.000Z`,
    })
  if (assignJordan)
    notify(db, {
      event: 'issue.assigned',
      recipientIds: ['u-jordan-pike'],
      actorId: 'u-marcus-bell',
      title: `${label(assignJordan)} assigned to you`,
      body: assignJordan.title,
      link: link(assignJordan),
      projectId: assignJordan.projectId,
      at: `${yesterday}T20:40:00.000Z`,
    })
  const booking = db.assignments.find((a) => a.userId === 'u-jordan-pike' && a.start >= today)
  if (booking)
    notify(db, {
      event: 'assignment.booked',
      recipientIds: ['u-jordan-pike'],
      actorId: 'u-dana-whitfield',
      title: `You are booked on ${booking.title}`,
      body: `${booking.allocation}% from ${booking.start} to ${booking.end}${booking.onSite ? ', on site' : ''}.`,
      link: '/schedule',
      projectId: booking.projectId,
      at: `${yesterday}T17:15:00.000Z`,
    })
  if (forDana)
    notify(db, {
      event: 'issue.mentioned',
      recipientIds: ['u-dana-whitfield'],
      actorId: 'u-marcus-bell',
      title: `Marcus Bell mentioned you on ${label(forDana)}`,
      body: 'Dana, we need a second DE on site for commissioning week. Can we pull someone from P-1063?',
      link: link(forDana),
      projectId: forDana.projectId,
      at: `${yesterday}T21:55:00.000Z`,
    })
  // Booking requests waiting on Dana, and decisions sent back to PMs
  for (const r of db.assignmentRequests) {
    const p = project(r.projectId)
    const span = `${formatDate(r.start, 'MMM d')} to ${formatDate(r.end, 'MMM d')}`
    if (inWindow(r.createdAt))
      notify(db, {
        event: 'request.created',
        recipientIds: ['u-dana-whitfield'],
        actorId: r.requestedById,
        title: `${name(r.requestedById)} requested ${r.workType} for ${p.code}`,
        body: `${r.allocation}% from ${span}. ${r.notes}`,
        link: '/schedule/requests',
        projectId: r.projectId,
        at: r.createdAt,
      })
    if (r.decidedAt && inWindow(r.decidedAt))
      notify(db, {
        event: r.status === 'Approved' ? 'request.approved' : 'request.declined',
        recipientIds: [r.requestedById],
        actorId: r.decidedById ?? 'u-dana-whitfield',
        title:
          r.status === 'Approved'
            ? `${name(r.assignedUserId ?? '')} booked for ${p.code} ${r.workType}`
            : `${name(r.decidedById ?? '')} declined ${r.workType} for ${p.code}`,
        body: r.status === 'Approved' ? `${name(r.decidedById ?? '')} approved your request. ${r.allocation}% from ${span}.` : (r.decisionNote ?? ''),
        link: '/schedule/requests',
        projectId: r.projectId,
        at: r.decidedAt,
      })
  }

  // Stable ids and order, and older notices mostly read
  db.notifications.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.userId.localeCompare(b.userId) || a.title.localeCompare(b.title))
  const seen = new Set<string>()
  db.notifications.forEach((n, i) => {
    n.id = `n-seed-${i + 1}`
    const age = daysPast(n.createdAt.slice(0, 10), today)
    const newest = !seen.has(n.userId)
    seen.add(n.userId)
    n.read = !newest && (age >= 2 ? hash(n.title + n.userId) % 5 !== 0 : age === 1 && hash(n.userId + n.title) % 3 === 0)
  })
  db.outbox.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.channel.localeCompare(b.channel) || a.subject.localeCompare(b.subject))
  db.outbox.forEach((m, i) => (m.id = `ob-seed-${i + 1}`))
}
