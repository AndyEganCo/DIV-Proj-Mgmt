import { shiftISO } from '@/lib/dates'
import type { DemoDatabase, FeatureRequest, FeatureRequestStatus } from '../types'

/** Fixed demo ideas for the feature requests board, voted on by the demo staff. */
const IDEAS: { title: string; body: string; status: FeatureRequestStatus; note?: string; daysAgo: number; votes: number[] }[] = [
  {
    title: 'Export the team schedule to Excel',
    body: 'Weekly view by person for the Monday resource meeting, so I can stop rebuilding it by hand.',
    status: 'planned',
    note: 'Next after booking requests.',
    daysAgo: 9,
    votes: [1, 1, 1, 1, 1, 1, -1],
  },
  {
    title: 'Photo markup on punch items',
    body: 'Circle the problem on the photo from the phone before saving the item.',
    status: 'open',
    daysAgo: 4,
    votes: [1, 1, 1, 1, 1],
  },
  {
    title: 'Show D365 order status on issues that wait on gear',
    body: 'When an issue is waiting on equipment, show the IR line and PO status next to it.',
    status: 'in_progress',
    daysAgo: 14,
    votes: [1, 1, 1, 1, -1],
  },
  {
    title: 'Dark mode for printed reports',
    body: 'Print the status report in dark mode.',
    status: 'declined',
    note: 'Printers and PDFs stay light so they read well on paper.',
    daysAgo: 20,
    votes: [1, -1, -1, -1],
  },
  {
    title: 'Mark a commissioning checklist step as not applicable',
    body: 'Some rooms have no DSP, so the DSP steps should be skippable with a reason.',
    status: 'done',
    daysAgo: 30,
    votes: [1, 1, 1],
  },
  {
    title: 'Copy an issue to another project',
    body: '',
    status: 'open',
    daysAgo: 1,
    votes: [1],
  },
]

export function seedFeatureRequests(db: DemoDatabase, today: string) {
  const staff = db.users.filter((u) => u.orgId === 'org-div')
  if (staff.length < 8) return
  const admin = staff.find((u) => u.appRole === 'admin') ?? staff[0]
  IDEAS.forEach((idea, i) => {
    const id = `fr-${i + 1}`
    const author = staff[(i * 3 + 1) % staff.length]
    const at = `${shiftISO(today, -idea.daysAgo)}T14:${String(10 + i).padStart(2, '0')}:00.000Z`
    // The author's own upvote first, then other people in a fixed order
    const voters = [author, ...staff.filter((u) => u.id !== author.id)]
    idea.votes.forEach((value, v) => db.featureVotes.push({ requestId: id, userId: voters[v].id, value: value as 1 | -1 }))
    const ups = idea.votes.filter((v) => v === 1).length
    const downs = idea.votes.length - ups
    const request: FeatureRequest = {
      id,
      authorId: author.id,
      title: idea.title,
      body: idea.body,
      status: idea.status,
      statusNote: idea.note ?? null,
      statusBy: idea.status === 'open' ? null : admin.id,
      statusAt: idea.status === 'open' ? null : at,
      ups,
      downs,
      score: ups - downs,
      commentCount: 0,
      createdAt: at,
      updatedAt: at,
    }
    db.featureRequests.push(request)
  })
  const first = db.featureRequests[0]
  db.featureComments.push(
    { id: 'frc-1', requestId: first.id, authorId: staff[2].id, body: 'Same for bookings by project, please.', createdAt: first.createdAt },
    { id: 'frc-2', requestId: first.id, authorId: first.authorId, body: 'Agreed. One tab per week would be enough.', createdAt: first.createdAt },
  )
  first.commentCount = 2
}
