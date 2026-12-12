import { BadgeCheck, Clock, Stamp, Undo2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { isClosed, requestClientApproval } from '@/data/api'
import type { Issue } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { useClientSignOff, usePortalAction } from './hooks'

const day = (iso: string | null) => formatDate(iso?.slice(0, 10))

function AskDialog({
  issue,
  clientNames,
  open,
  onOpenChange,
}: {
  issue: Issue
  clientNames: string[]
  open: boolean
  onOpenChange: (o: boolean) => void
}) {
  const [note, setNote] = useState('')
  const ask = usePortalAction(requestClientApproval)
  const who = clientNames.join(' and ')
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-3xl">
        <DialogHeader>
          <DialogTitle className="font-display">Ask {who} to sign off</DialogTitle>
          <DialogDescription>
            {issue.clientVisible ? '' : 'This makes the issue client visible. '}
            They get an email and see it at the top of their portal. Internal updates stay internal.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            ask.mutate([issue.id, note], {
              onSuccess: () => {
                toast.success(`Sent to ${who} for sign off`)
                setNote('')
                onOpenChange(false)
              },
            })
          }}
        >
          <div className="grid gap-1.5">
            <label htmlFor="ask-note" className="text-sm font-medium">
              What are you asking them to sign off on?
            </label>
            <Textarea
              id="ask-note"
              autoFocus
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={
                isClosed(issue.status)
                  ? 'Work is done. Please confirm it looks right from the floor.'
                  : 'Please approve this approach so we can order the hardware.'
              }
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Back
            </Button>
            <Button type="submit" disabled={!note.trim() || ask.isPending}>
              Send for sign off
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Internal issue page: client sign off status, and the PM's button to ask for it. */
export function ClientSignOffCard({ issue }: { issue: Issue }) {
  const { data } = useClientSignOff(issue.id)
  const [open, setOpen] = useState(false)
  if (!data || !data.clientNames.length || issue.status === 'Cancelled') return null
  const { approval, canRequest, clientNames } = data
  const askable = canRequest && (!approval || approval.status === 'rejected')

  return (
    <Card className="gap-3 rounded-3xl">
      <CardHeader className="flex items-center justify-between gap-2">
        <CardTitle className="font-display">Client sign off</CardTitle>
        {askable && (
          <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
            <Stamp /> {approval ? 'Ask again' : 'Ask client to sign off'}
          </Button>
        )}
      </CardHeader>
      <CardContent className="text-sm">
        {!approval ? (
          <p className="text-muted-foreground">
            {clientNames.join(' and ')} can sign off in the client portal.{' '}
            {issue.clientVisible ? 'This issue is already visible to them.' : 'Asking makes this issue visible to them.'}
          </p>
        ) : approval.status === 'requested' ? (
          <div className="rounded-2xl bg-div-orange/10 p-3">
            <div className="flex items-center gap-1.5 font-semibold text-[#a35a00] dark:text-div-orange">
              <Clock className="size-4" /> Waiting on {clientNames.join(' and ')}
            </div>
            <p className="mt-1">{approval.requestNote}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Asked by {approval.requestedByName} on {day(approval.requestedAt)}
            </p>
          </div>
        ) : (
          <div className={approval.status === 'approved' ? 'rounded-2xl bg-div-capri/10 p-3' : 'rounded-2xl bg-muted/70 p-3'}>
            <div className={`flex items-center gap-1.5 font-semibold ${approval.status === 'approved' ? 'text-[#00776f] dark:text-div-capri' : ''}`}>
              {approval.status === 'approved' ? <BadgeCheck className="size-4" /> : <Undo2 className="size-4" />}
              {approval.status === 'approved' ? 'Signed off' : 'Sent back'} by {approval.decidedByName} on {day(approval.decidedAt)}
            </div>
            {approval.decisionNote && <p className="mt-1">"{approval.decisionNote}"</p>}
          </div>
        )}
      </CardContent>
      {askable && <AskDialog issue={issue} clientNames={clientNames} open={open} onOpenChange={setOpen} />}
    </Card>
  )
}
