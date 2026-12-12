import { CalendarClock } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { validateMove, type ScheduledAssignment } from '@/data/api'
import type { ISODate } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { useMoveRequests, useRequestMove } from './capacity/hooks'

const label = 'grid gap-1.5 text-sm font-medium'

/** For people who cannot move bookings: propose new dates and a manager decides */
export function AskToMove({ a }: { a: ScheduledAssignment }) {
  const { data: moves = [] } = useMoveRequests()
  const ask = useRequestMove()
  const [open, setOpen] = useState(false)
  const [start, setStart] = useState<ISODate>(a.start)
  const [end, setEnd] = useState<ISODate>(a.end)
  const [note, setNote] = useState('')
  const waiting = moves.find((m) => m.assignmentId === a.id && m.status === 'Pending')
  const error = validateMove(a, { start, end })

  if (waiting)
    return (
      <div className="rounded-lg border bg-muted/40 px-3 py-2.5 text-sm" role="status">
        Move to {formatDate(waiting.start, 'MMM d')} to {formatDate(waiting.end, 'MMM d')} is waiting on a manager.{' '}
        <Link to="/schedule/requests?tab=moves" className="font-semibold text-div-blue-deep hover:underline dark:text-div-blue">
          See request
        </Link>
      </div>
    )

  if (!open)
    return (
      <div className="space-y-1.5">
        <Button variant="outline" onClick={() => setOpen(true)}>
          <CalendarClock /> Ask to move
        </Button>
        <p className="text-xs text-muted-foreground">Managers move bookings. Suggest new dates and they decide.</p>
      </div>
    )

  return (
    <form
      className="grid gap-3 rounded-lg border p-3"
      aria-label="Ask to move"
      onSubmit={(e) => {
        e.preventDefault()
        ask.mutate(
          { id: a.id, input: { start, end, note } },
          {
            onSuccess: () => {
              toast.success('Sent to your manager', { description: `${a.title}, ${formatDate(start, 'MMM d')} to ${formatDate(end, 'MMM d')}` })
              setOpen(false)
              setNote('')
            },
          },
        )
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <label className={label}>
          New start
          <Input type="date" required value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <label className={label}>
          New end
          <Input type="date" required min={start} value={end} onChange={(e) => setEnd(e.target.value)} />
        </label>
      </div>
      <label className={label}>
        Why
        <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Site walk moved to the 18th" />
      </label>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!!error || ask.isPending} title={error ?? undefined}>
          Send request
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
