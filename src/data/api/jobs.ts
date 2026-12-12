import { format, parseISO, startOfWeek } from 'date-fns'
import { formatDate, isoDate, now, todayISO } from '@/lib/dates'
import { latency, newId, read, write } from '../store'
import type { DemoDatabase, Id, ISODate, Issue, JobRun } from '../types'
import { pastDueDays } from './issueList'
import { notify, prefFor, queueDailyDigests } from './notify'
import { getCurrentUser } from './session'

/**
 * The overnight reminder job. In production this is a Supabase cron that calls
 * an Edge Function at 7 AM. In the demo it runs once a day when the app opens,
 * and admins can run it on demand.
 */

const SYSTEM = 'system'
/** Due soon means due within this many days, today included. */
export const DUE_SOON_DAYS = 2
/** The hour the job runs, local time. */
export const JOB_HOUR = 7

const PRIORITY_RANK: Record<Issue['priority'], number> = { Critical: 0, High: 1, Medium: 2, Low: 3 }
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/**
 * Past due items escalate in steps, not every day: once when they slip, again
 * at three days, then once a week. Each step is sent once.
 */
export function pastDueStep(days: number): string | null {
  if (days < 1) return null
  if (days < 3) return '1'
  if (days < 7) return '3'
  return `w${Math.floor(days / 7)}`
}

/** When the run for `date` counts as sent: 7 AM that day, or now if the job runs earlier than that today. */
function jobTime(date: ISODate) {
  const at = parseISO(`${date}T${String(JOB_HOUR).padStart(2, '0')}:00:00`)
  const current = now()
  return (date === isoDate(current) && current < at ? current : at).toISOString()
}

function weekStart(date: ISODate) {
  return isoDate(startOfWeek(parseISO(date), { weekStartsOn: 1 }))
}

function dueLabel(daysUntil: number) {
  if (daysUntil === 0) return 'is due today'
  if (daysUntil === 1) return 'is due tomorrow'
  return `is due in ${daysUntil} days`
}

/**
 * Runs every daily job for `date` against the database. Call inside write().
 * Keys already sent by any earlier run are skipped, so a rerun never repeats
 * a reminder or digest.
 */
export function runDailyJobsIn(db: DemoDatabase, date: ISODate, trigger: JobRun['trigger'], ranById: Id | null): JobRun {
  const sent = new Set(db.jobRuns.flatMap((r) => r.sentKeys))
  const sentKeys: string[] = []
  const take = (key: string) => {
    if (sent.has(key)) return false
    sent.add(key)
    sentKeys.push(key)
    return true
  }
  const at = jobTime(date)
  const summary = { dueSoon: 0, pastDue: 0, dailyDigests: 0, meetingDigests: 0 }

  const project = (id: Id) => db.projects.find((p) => p.id === id)
  const userName = (id: Id | null) => (id ? db.users.find((u) => u.id === id)?.name : undefined)
  const label = (i: Issue) => `${project(i.projectId)?.code ?? ''} T-${String(i.seq).padStart(4, '0')}`
  const link = (i: Issue) => `/projects/${i.projectId}/issues/${i.id}`
  const responsible = (i: Issue) => db.issuePeople.filter((p) => p.issueId === i.id && p.role === 'responsible').map((p) => p.personId)

  // 1. Due soon and past due reminders
  for (const issue of db.issues) {
    if (issue.status === 'On Hold') continue
    const days = pastDueDays(issue, date)
    if (days === null) continue
    const owners = [issue.assigneeId ?? '', ...responsible(issue)].filter(Boolean)

    if (days <= 0 && -days <= DUE_SOON_DAYS) {
      if (!take(`dueSoon:${issue.id}:${issue.dueDate}`)) continue
      notify(db, {
        event: 'issue.dueSoon',
        // Nobody on it yet: the owner PM hears instead, so nothing slips quietly
        recipientIds: owners.length ? owners : [issue.ownerPmId],
        actorId: SYSTEM,
        title: `${label(issue)} ${dueLabel(-days)}`,
        body: `${issue.title}. Due ${formatDate(issue.dueDate, 'EEE, MMM d')}.${issue.nextStep ? ` Next step: ${issue.nextStep}` : ''}`,
        link: link(issue),
        projectId: issue.projectId,
        at,
      })
      summary.dueSoon += 1
    }

    const step = pastDueStep(days)
    if (step) {
      if (!take(`pastDue:${issue.id}:${issue.dueDate}:${step}`)) continue
      const pm = userName(issue.ownerPmId)
      notify(db, {
        event: 'issue.pastDue',
        recipientIds: [...owners, issue.ownerPmId],
        actorId: SYSTEM,
        title: `${label(issue)} is ${plural(days, 'day')} past due`,
        body: `${issue.title}. It was due ${formatDate(issue.dueDate, 'EEE, MMM d')}.${pm ? ` ${pm} is copied as owner PM.` : ''}`,
        link: link(issue),
        projectId: issue.projectId,
        at,
      })
      summary.pastDue += 1
    }
  }

  // 2. Weekly meeting digest: one email per project with open agenda items, first run of the week
  const week = weekStart(date)
  for (const p of db.projects) {
    const items = db.issues
      .filter((i) => i.projectId === p.id && i.meetingAgenda && pastDueDays(i, date) !== null)
      .map((i) => ({ issue: i, days: pastDueDays(i, date)! }))
      .sort((a, b) => Number(b.days > 0) - Number(a.days > 0) || b.days - a.days || PRIORITY_RANK[a.issue.priority] - PRIORITY_RANK[b.issue.priority])
    if (!items.length) continue
    const team = db.projectMembers.filter((m) => m.projectId === p.id && ['pm', 'de', 'lead'].includes(m.role)).map((m) => m.userId)
    const to = [...new Set([p.pmId, ...team])]
      .map((id) => db.users.find((u) => u.id === id))
      .filter((u) => u && prefFor(db, u.id, 'email') !== 'off')
      .map((u) => u!.email)
    if (!to.length || !take(`meeting:${p.id}:${week}`)) continue
    const late = items.filter((x) => x.days > 0).length
    db.outbox.unshift({
      id: newId('ob'),
      channel: 'email',
      to,
      subject: `${p.code} weekly meeting agenda: ${plural(items.length, 'item')}`,
      body: `Open issues flagged for this week's coordination meeting on ${p.name}, past due first.${late ? ` ${late} ${late === 1 ? 'is' : 'are'} past due.` : ''}`,
      link: `/projects/${p.id}/meeting`,
      event: 'meeting.digest',
      createdAt: at,
      digestKind: 'meeting',
      digestItems: items.map(({ issue, days }) => ({
        title: `${label(issue)} ${issue.title}`,
        link: link(issue),
        meta: [
          issue.status,
          days > 0 ? `${plural(days, 'day')} past due` : issue.dueDate ? `due ${formatDate(issue.dueDate, 'MMM d')}` : 'no due date',
          userName(issue.assigneeId) ?? 'Unassigned',
        ].join(', '),
      })),
    })
    summary.meetingDigests += 1
  }

  // 3. Daily digests last, so they roll up the reminders above
  summary.dailyDigests = queueDailyDigests(db, at, (key) => !take(key)).length

  const run: JobRun = { id: newId('job'), job: 'daily', date, ranAt: now().toISOString(), trigger, ranById, summary, sentKeys }
  db.jobRuns.unshift(run)
  return run
}

/** Total messages a run sent, for toasts and the history table. */
export function jobRunTotal(run: Pick<JobRun, 'summary'>) {
  const s = run.summary
  return s.dueSoon + s.pastDue + s.dailyDigests + s.meetingDigests
}

/** One line a PM can read: "2 due soon, 1 past due, 3 daily digests". */
export function describeJobRun(run: Pick<JobRun, 'summary'>) {
  const s = run.summary
  const parts = [
    s.dueSoon && `${s.dueSoon} due soon`,
    s.pastDue && `${s.pastDue} past due`,
    s.dailyDigests && plural(s.dailyDigests, 'daily digest'),
    s.meetingDigests && plural(s.meetingDigests, 'meeting digest'),
  ].filter(Boolean)
  return parts.length ? parts.join(', ') : 'Nothing new to send'
}

/** Run the daily jobs now. Safe to repeat: anything already sent today is skipped. */
export async function runDailyJobs(date: ISODate = todayISO(), trigger: JobRun['trigger'] = 'manual'): Promise<JobRun> {
  await latency()
  const by = trigger === 'manual' ? (getCurrentUser()?.id ?? null) : null
  return write((db) => runDailyJobsIn(db, date, trigger, by))
}

/** The app calls this on load. Runs the job once per day, the first time anyone opens the demo. */
export async function runDailyJobsIfDue(): Promise<JobRun | null> {
  await latency()
  const today = todayISO()
  if (read().jobRuns.some((r) => r.date === today)) return null
  return write((db) => runDailyJobsIn(db, today, 'auto', null))
}

export interface JobRunRow extends Omit<JobRun, 'sentKeys'> {
  ranByName: string | null
  total: number
  description: string
}

/** Recent runs, newest first. */
export async function listJobRuns(limit = 14): Promise<JobRunRow[]> {
  await latency()
  const db = read()
  return [...db.jobRuns]
    .sort((a, b) => b.ranAt.localeCompare(a.ranAt))
    .slice(0, limit)
    .map(({ sentKeys: _keys, ...r }) => ({
      ...r,
      ranByName: r.ranById ? (db.users.find((u) => u.id === r.ranById)?.name ?? null) : null,
      total: jobRunTotal(r),
      description: describeJobRun(r),
    }))
}

/** When the next automatic run happens, for the admin screen. */
export function nextRunLabel() {
  return `tomorrow at ${format(parseISO(`${todayISO()}T${String(JOB_HOUR).padStart(2, '0')}:00:00`), 'h:mm a')}`
}
