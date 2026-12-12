import { format, parseISO } from 'date-fns'
import { AlarmClock, ClipboardList, Inbox, Play, TriangleAlert, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { describeJobRun, DUE_SOON_DAYS, jobRunTotal, nextRunLabel, type JobRunRow } from '@/data/api'
import { formatDate, todayISO } from '@/lib/dates'
import { useJobRuns, useRunDailyJobs } from '@/features/notifications/hooks'
import { TONE_CLASS } from '@/features/notifications/events'

const RULES: { icon: LucideIcon; tone: keyof typeof TONE_CLASS; title: string; detail: string }[] = [
  {
    icon: AlarmClock,
    tone: 'warn',
    title: 'Due soon',
    detail: `${DUE_SOON_DAYS} days before an issue is due, the assignee and responsible people get a reminder. If nobody is assigned, the owner PM gets it.`,
  },
  {
    icon: TriangleAlert,
    tone: 'danger',
    title: 'Past due escalation',
    detail: 'The day an issue slips, the assignee, responsible people and owner PM hear about it. Again at 3 days, then weekly until it closes. On hold issues are skipped.',
  },
  {
    icon: Inbox,
    tone: 'info',
    title: 'Daily digest',
    detail: 'People who chose a daily digest get one email or Teams message with everything from the last 24 hours, instead of one per update.',
  },
  {
    icon: ClipboardList,
    tone: 'info',
    title: 'Weekly meeting digest',
    detail: 'The first run each week emails each project team its meeting agenda, the same one the meeting view sends: flagged and past due items, past due first.',
  },
]

const ranAtLabel = (r: JobRunRow, inline = false) => {
  const day = r.date === todayISO() ? (inline ? 'today' : 'Today') : formatDate(r.date, 'EEE, MMM d')
  return `${day}, ${format(parseISO(r.ranAt), 'h:mm a')}`
}

export function RemindersTab() {
  const { data: runs = [], isLoading } = useJobRuns()
  const run = useRunDailyJobs()
  const last = runs[0]

  const runNow = async () => {
    try {
      const r = await run.mutateAsync()
      const total = jobRunTotal(r)
      if (total) toast.success(`Daily job sent ${total} ${total === 1 ? 'message' : 'messages'}`, { description: describeJobRun(r) })
      else toast.success('Nothing new to send', { description: 'Everything due today already went out.' })
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'The daily job did not run')
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Card className="gap-4 rounded-3xl">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start">
          <div className="flex-1 space-y-1.5">
            <CardTitle className="font-display text-lg">Reminders and digests</CardTitle>
            <CardDescription>
              Due dates chase themselves. The daily job runs at 7 AM and sends anything that has not gone out yet, so running it again never repeats a
              reminder.
            </CardDescription>
          </div>
          <Button onClick={runNow} disabled={run.isPending} className="self-start">
            <Play /> {run.isPending ? 'Running' : 'Run daily job now'}
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col gap-1 rounded-2xl border border-div-blue/30 bg-div-blue/5 px-4 py-3 text-sm">
            {isLoading ? (
              <Skeleton className="h-5 w-64" />
            ) : last ? (
              <>
                <div>
                  <span className="font-semibold">Last run {ranAtLabel(last, true)}</span>
                  <span className="text-muted-foreground">. {last.description}.</span>
                </div>
                <div className="text-xs text-muted-foreground">Next automatic run {nextRunLabel()}.</div>
              </>
            ) : (
              <span className="text-muted-foreground">The job has not run yet.</span>
            )}
          </div>
          <ul className="divide-y rounded-2xl border">
            {RULES.map(({ icon: Icon, tone, title, detail }) => (
              <li key={title} className="flex gap-3 px-4 py-3">
                <span className={`mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full ${TONE_CLASS[tone]}`}>
                  <Icon className="size-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-semibold">{title}</div>
                  <p className="text-sm text-muted-foreground">{detail}</p>
                </div>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card className="gap-4 self-start rounded-3xl">
        <CardHeader className="flex flex-row items-baseline justify-between gap-2">
          <CardTitle className="font-display text-lg">Run history</CardTitle>
          <Link to="/outbox" className="text-sm font-medium text-div-blue-deep hover:underline dark:text-div-blue">
            Open outbox
          </Link>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <Skeleton className="h-40 rounded-2xl" />
          ) : runs.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No runs yet.</p>
          ) : (
            <ol className="divide-y rounded-2xl border" aria-label="Run history">
              {runs.map((r) => (
                <li key={r.id} className="flex items-start gap-3 px-4 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 text-sm font-medium">
                      {ranAtLabel(r)}
                      <Badge variant="secondary" className="font-normal">
                        {r.trigger === 'auto' ? 'Automatic' : `Run by ${r.ranByName ?? 'an admin'}`}
                      </Badge>
                    </div>
                    <div className="text-xs text-muted-foreground">{r.description}</div>
                  </div>
                  <div className="text-right">
                    <div className="font-display text-lg leading-none font-bold">{r.total}</div>
                    <div className="text-[11px] text-muted-foreground">sent</div>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
