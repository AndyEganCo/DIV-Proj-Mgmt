import { ArrowRight, Check, X } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { UserAvatar } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import type { MoveRequestView } from '@/data/api'
import type { ISODate } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { timeAgo } from '@/features/notifications/events'
import { useApproveMove, useDeclineMove } from '../capacity/hooks'

const span = (start: ISODate, end: ISODate) => `${formatDate(start, 'MMM d')} to ${formatDate(end, 'MMM d')}`
const label = 'grid gap-1.5 text-sm font-medium'

const STATUS_TONE = {
  Pending: 'bg-div-orange/15 text-foreground',
  Approved: 'bg-div-capri/15 text-foreground',
  Declined: 'bg-div-red/10 text-foreground',
} as const

function MoveCard({ r, onApprove, onDecline }: { r: MoveRequestView; onApprove: () => void; onDecline: () => void }) {
  return (
    <Card className="gap-0 rounded-xl py-0" data-testid="move-request">
      <CardContent className="grid gap-2.5 p-4">
        <div className="flex items-start gap-2.5">
          <UserAvatar user={r.person} className="size-8" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold">{r.title}</div>
            <div className="text-xs text-muted-foreground">
              {r.person.name}
              {r.requestedBy.id !== r.person.id && `, asked by ${r.requestedBy.name}`} · {timeAgo(r.createdAt)}
            </div>
          </div>
          <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${STATUS_TONE[r.status]}`}>{r.status}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-sm tabular-nums">
          <span className="text-muted-foreground line-through">{span(r.fromStart, r.fromEnd)}</span>
          <ArrowRight className="size-3.5 text-muted-foreground" aria-hidden />
          <span className="font-semibold">{span(r.start, r.end)}</span>
        </div>
        {r.note && <p className="text-sm">{r.note}</p>}
        {r.decisionNote && (
          <p className="text-xs text-muted-foreground">
            {r.decidedBy?.name}: {r.decisionNote}
          </p>
        )}
        {r.canDecide && (
          <div className="flex gap-2 pt-1">
            <Button size="sm" onClick={onApprove}>
              <Check /> Move it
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

function ApproveMoveDialog({ r, onClose }: { r: MoveRequestView | null; onClose: () => void }) {
  const approve = useApproveMove()
  const [dates, setDates] = useState<{ id: string; start: ISODate; end: ISODate } | null>(null)
  const [note, setNote] = useState('')
  const d = r && dates?.id === r.id ? dates : r ? { id: r.id, start: r.start, end: r.end } : null
  return (
    <Dialog open={!!r} onOpenChange={(o) => !o && (onClose(), setNote(''))}>
      <DialogContent className="rounded-xl">
        {r && d && (
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              approve.mutate(
                { id: r.id, start: d.start, end: d.end, note },
                {
                  onSuccess: () => {
                    toast.success(`${r.title} moved. ${r.person.name.split(' ')[0]} has been told.`)
                    setNote('')
                    onClose()
                  },
                },
              )
            }}
          >
            <DialogHeader>
              <DialogTitle className="font-display">Move {r.title}</DialogTitle>
              <DialogDescription>Asked for {span(r.start, r.end)}. Change the dates if another week works better.</DialogDescription>
            </DialogHeader>
            <div className="grid grid-cols-2 gap-3">
              <label className={label}>
                Start
                <Input type="date" required value={d.start} onChange={(e) => setDates({ ...d, start: e.target.value })} />
              </label>
              <label className={label}>
                End
                <Input type="date" required min={d.start} value={d.end} onChange={(e) => setDates({ ...d, end: e.target.value })} />
              </label>
            </div>
            <label className={label}>
              Note (optional)
              <Textarea value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onClose}>
                Back
              </Button>
              <Button type="submit" disabled={approve.isPending || !d.start || !d.end || d.end < d.start}>
                Move booking
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}

function DeclineMoveDialog({ r, onClose }: { r: MoveRequestView | null; onClose: () => void }) {
  const decline = useDeclineMove()
  const [reason, setReason] = useState('')
  return (
    <Dialog open={!!r} onOpenChange={(o) => !o && (onClose(), setReason(''))}>
      <DialogContent className="rounded-xl">
        {r && (
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              decline.mutate(
                { id: r.id, reason },
                {
                  onSuccess: () => {
                    toast.success(`Kept as is. ${r.requestedBy.name} has been told.`)
                    setReason('')
                    onClose()
                  },
                },
              )
            }}
          >
            <DialogHeader>
              <DialogTitle className="font-display">Keep {r.title} where it is</DialogTitle>
              <DialogDescription>Tell {r.requestedBy.name} why and what would work instead.</DialogDescription>
            </DialogHeader>
            <label className={label}>
              Reason
              <Textarea
                autoFocus
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="The client review is that week. Can we look at the week after?"
              />
            </label>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onClose}>
                Back
              </Button>
              <Button type="submit" disabled={!reason.trim() || decline.isPending}>
                Decline move
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}

/** Requests to move a booking: the ones you sent, and the ones waiting on you as a manager */
export function MoveRequestList({ moves }: { moves: MoveRequestView[] }) {
  const [approving, setApproving] = useState<MoveRequestView | null>(null)
  const [declining, setDeclining] = useState<MoveRequestView | null>(null)
  if (!moves.length)
    return (
      <Card className="rounded-xl border-dashed">
        <CardContent className="py-12 text-center text-sm text-muted-foreground">
          No move requests. To ask for one, open your booking on the schedule and pick Ask to move.
        </CardContent>
      </Card>
    )
  return (
    <>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {moves.map((r) => (
          <MoveCard key={r.id} r={r} onApprove={() => setApproving(r)} onDecline={() => setDeclining(r)} />
        ))}
      </div>
      <ApproveMoveDialog r={approving} onClose={() => setApproving(null)} />
      <DeclineMoveDialog r={declining} onClose={() => setDeclining(null)} />
    </>
  )
}
