import { CalendarPlus, Check, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { UserAvatar } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { canApproveRequests, getCurrentUser, requestSpan, workingDaysIn, type RequestView } from '@/data/api'
import type { AssignmentRequestStatus } from '@/data/types'
import { todayISO } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { timeAgo } from '@/features/notifications/events'
import { useHeatMap, useMoveRequests, useRequests } from '../capacity/hooks'
import { sprintSpan } from '../capacity/HeatMap'
import { ScheduleTabs } from '../ScheduleTabs'
import { ApproveDialog, DeclineDialog, NewRequestDialog } from './RequestDialogs'
import { MoveRequestList } from './MoveRequests'

const STATUS_STYLE: Record<AssignmentRequestStatus, string> = {
  Pending: 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange',
  Approved: 'bg-div-capri/15 text-[#00776f] dark:text-div-capri',
  Declined: 'bg-muted text-muted-foreground',
}

function RequestStatus({ status }: { status: AssignmentRequestStatus }) {
  return (
    <span className={cn('inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold', STATUS_STYLE[status])}>
      {status === 'Pending' ? 'Waiting' : status}
    </span>
  )
}

function RequestCard({
  r,
  approver,
  mine,
  onApprove,
  onDecline,
}: {
  r: RequestView
  approver: boolean
  mine: boolean
  onApprove: () => void
  onDecline: () => void
}) {
  const days = r.start && r.end ? workingDaysIn({ start: r.start, end: r.end }) : null
  return (
    <Card className="gap-0 overflow-hidden rounded-xl py-0" data-testid="request-card" aria-label={`${r.project.code} ${r.workType} request`} role="article">
      <div className="h-1.5" style={{ backgroundColor: r.project.color }} />
      <CardContent className="space-y-3 px-4 py-4 sm:px-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
              {r.project.number}
            </div>
            <h3 className="truncate font-display text-base font-bold">
              {r.workType} for {r.project.name}
            </h3>
          </div>
          <RequestStatus status={r.status} />
        </div>

        <dl className="grid grid-cols-3 gap-2 text-sm">
          <div>
            <dt className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">Dates</dt>
            <dd className={cn('font-medium', !r.start && 'text-muted-foreground')}>{requestSpan(r)}</dd>
          </div>
          <div>
            <dt className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">Time</dt>
            <dd className="font-medium tabular-nums">{r.allocation}%</dd>
          </div>
          <div>
            <dt className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">Days</dt>
            <dd className="font-medium tabular-nums">{days ?? 'Not set'}</dd>
          </div>
        </dl>

        {r.notes && <p className="rounded-lg bg-muted/60 px-3 py-2 text-sm">{r.notes}</p>}

        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <UserAvatar user={r.requestedBy} className="size-6 text-[10px]" />
          <span>
            {mine ? 'You' : r.requestedBy.name} asked {timeAgo(r.createdAt)}
          </span>
        </div>

        {r.status === 'Approved' && r.assignedUser && (
          <div className="flex items-center gap-2 rounded-lg border border-div-capri/40 px-3 py-2 text-sm">
            <UserAvatar user={r.assignedUser} className="size-7 text-[10px]" />
            <div className="min-w-0">
              <div className="truncate font-semibold">{r.assignedUser.name} booked</div>
              <div className="truncate text-xs text-muted-foreground">
                by {r.decidedBy?.name}
                {r.decidedAt && `, ${timeAgo(r.decidedAt)}`}
                {r.decisionNote && `. ${r.decisionNote}`}
              </div>
              {r.changes && r.changes.length > 0 && (
                <ul className="mt-1 list-disc pl-4 text-xs text-muted-foreground" aria-label="Changed on approval">
                  {r.changes.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
        {r.status === 'Declined' && (
          <div className="rounded-lg border px-3 py-2 text-sm">
            <div className="font-semibold">
              Declined by {r.decidedBy?.name}
              {r.decidedAt && <span className="font-normal text-muted-foreground">, {timeAgo(r.decidedAt)}</span>}
            </div>
            {r.decisionNote && <div className="text-muted-foreground">{r.decisionNote}</div>}
          </div>
        )}

        {r.status === 'Pending' && approver && (
          <div className="flex flex-wrap gap-2 pt-1">
            <Button size="sm" onClick={onApprove}>
              <Check /> Approve and book
            </Button>
            <Button size="sm" variant="outline" onClick={onDecline}>
              <X /> Decline
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

type View = 'pending' | 'decided' | 'mine' | 'moves'

export function RequestsPage() {
  const me = getCurrentUser()
  const approver = canApproveRequests(me)
  const { data = [], isLoading } = useRequests()
  const { data: heat } = useHeatMap({})
  const { data: moves = [] } = useMoveRequests()
  const [params] = useSearchParams()
  const [view, setView] = useState<View>(params.get('tab') === 'moves' ? 'moves' : approver ? 'pending' : 'mine')
  const [creating, setCreating] = useState(false)
  const [approving, setApproving] = useState<RequestView | null>(null)
  const [declining, setDeclining] = useState<RequestView | null>(null)

  const nextSprint = useMemo(() => {
    const today = todayISO()
    return heat?.sprints.find((s) => s.start > today) ?? null
  }, [heat])
  const defaultRange = nextSprint ? { start: nextSprint.start, end: nextSprint.end } : { start: todayISO(), end: todayISO() }

  const pending = data.filter((r) => r.status === 'Pending')
  const movesWaiting = moves.filter((m) => m.canDecide).length
  const lists: Record<Exclude<View, 'moves'>, RequestView[]> = {
    pending,
    decided: data.filter((r) => r.status !== 'Pending'),
    mine: data.filter((r) => r.requestedById === me?.id),
  }
  const shown = view === 'moves' ? [] : lists[view]
  const views: { key: View; label: string }[] = [
    { key: 'pending', label: `Waiting (${pending.length})` },
    { key: 'mine', label: `Mine (${lists.mine.length})` },
    { key: 'decided', label: 'Decided' },
    { key: 'moves', label: movesWaiting ? `Moves (${movesWaiting} waiting)` : `Moves (${moves.length})` },
  ]

  return (
    <div className="space-y-4">
      <PageHeader
        title="Booking requests"
        description={
          approver
            ? `${pending.length} ${pending.length === 1 ? 'request waits' : 'requests wait'} on you. Approve by picking who to book.`
            : 'Ask for engineering time. The director of engineering books someone or tells you why not.'
        }
        actions={
          <Button onClick={() => setCreating(true)}>
            <CalendarPlus /> New request
          </Button>
        }
      />
      <ScheduleTabs />

      <div className="inline-flex w-fit max-w-full overflow-x-auto rounded-lg border bg-card p-0.5" role="group" aria-label="Show requests">
        {views.map((v) => (
          <button
            key={v.key}
            type="button"
            aria-pressed={view === v.key}
            onClick={() => setView(v.key)}
            className={cn(
              'rounded-md px-3 py-1 text-xs font-semibold whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground',
              view === v.key && 'bg-div-navy text-white hover:text-white dark:bg-accent',
            )}
          >
            {v.label}
          </button>
        ))}
      </div>

      {view === 'moves' ? (
        <MoveRequestList moves={moves} />
      ) : isLoading ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          <Skeleton className="h-56 rounded-xl" />
          <Skeleton className="h-56 rounded-xl" />
        </div>
      ) : shown.length === 0 ? (
        <Card className="rounded-xl border-dashed">
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            {view === 'pending' ? 'Nothing waiting. Every request has an answer.' : view === 'mine' ? 'You have not asked for anyone yet.' : 'No decided requests yet.'}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {shown.map((r) => (
            <RequestCard
              key={r.id}
              r={r}
              approver={approver}
              mine={r.requestedById === me?.id}
              onApprove={() => setApproving(r)}
              onDecline={() => setDeclining(r)}
            />
          ))}
        </div>
      )}

      {nextSprint && (
        <p className="text-xs text-muted-foreground">
          New requests default to the next sprint, Sprint {nextSprint.number}, {sprintSpan(nextSprint)}.
        </p>
      )}

      <NewRequestDialog open={creating} onOpenChange={setCreating} defaultRange={defaultRange} />
      <ApproveDialog request={approving} onOpenChange={(o) => !o && setApproving(null)} />
      <DeclineDialog request={declining} onOpenChange={(o) => !o && setDeclining(null)} />
    </div>
  )
}
