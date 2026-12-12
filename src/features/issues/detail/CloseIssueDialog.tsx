import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { closeIssue, isClosed, reopenIssue } from '@/data/api'
import { ISSUE_STATUSES, type IssueStatus } from '@/data/types'
import { useAction } from './hooks'
import { FieldLabel } from './parts'

type CloseStatus = Extract<IssueStatus, 'Complete' | 'Cancelled'>

function CloseForm({ issueId, label, status, onDone }: { issueId: string; label: string; status: CloseStatus; onDone: () => void }) {
  const [note, setNote] = useState('')
  const close = useAction(closeIssue)
  const complete = status === 'Complete'
  return (
    <>
      <DialogHeader>
        <DialogTitle className="font-display">{complete ? 'Close as complete' : 'Cancel this issue'}</DialogTitle>
        <DialogDescription>
          {complete
            ? 'Add a short note on what was done. It is saved as an update and sent to everyone on the inform on complete list.'
            : 'Add a short note on why this is no longer needed. It is saved as an update.'}
        </DialogDescription>
      </DialogHeader>
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          close.mutate([issueId, status, note], {
            onSuccess: () => {
              toast.success(`${label} ${complete ? 'closed as complete' : 'cancelled'}`)
              onDone()
            },
          })
        }}
      >
        <div>
          <FieldLabel htmlFor="close-note">Note</FieldLabel>
          <Textarea
            id="close-note"
            autoFocus
            required
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={complete ? 'Replaced the cable and tested from FOH' : 'Covered by the CO 3 scope change'}
          />
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onDone}>
            Back
          </Button>
          <Button type="submit" disabled={!note.trim() || close.isPending}>
            {complete ? 'Close as complete' : 'Cancel issue'}
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}

/** Closing or cancelling asks for a short note, saved as an update. */
export function CloseIssueDialog({
  issueId,
  label,
  status,
  onOpenChange,
}: {
  issueId: string
  label: string
  status: CloseStatus | null
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={!!status} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-3xl">
        {status && <CloseForm key={status} issueId={issueId} label={label} status={status} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function ReopenForm({ issueId, label, initialStatus, onDone }: { issueId: string; label: string; initialStatus: IssueStatus; onDone: () => void }) {
  const [status, setStatus] = useState<IssueStatus>(isClosed(initialStatus) ? 'In Progress' : initialStatus)
  const [note, setNote] = useState('')
  const reopen = useAction(reopenIssue)
  return (
    <>
      <DialogHeader>
        <DialogTitle className="font-display">Reopen {label}</DialogTitle>
        <DialogDescription>The closed date clears and the issue goes back on everyone's open list.</DialogDescription>
      </DialogHeader>
      <form
        className="grid gap-4 [&_[data-slot=native-select-wrapper]]:w-full"
        onSubmit={(e) => {
          e.preventDefault()
          reopen.mutate([issueId, status, note], {
            onSuccess: () => {
              toast.success(`${label} reopened`)
              onDone()
            },
          })
        }}
      >
        <div>
          <FieldLabel htmlFor="reopen-status">New status</FieldLabel>
          <NativeSelect id="reopen-status" value={status} onChange={(e) => setStatus(e.target.value as IssueStatus)} className="w-full">
            {ISSUE_STATUSES.filter((s) => !isClosed(s)).map((s) => (
              <NativeSelectOption key={s} value={s}>
                {s}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <div>
          <FieldLabel htmlFor="reopen-note">Note (optional)</FieldLabel>
          <Textarea id="reopen-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Buzz came back after the GC moved the dimmer rack" />
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onDone}>
            Back
          </Button>
          <Button type="submit" disabled={reopen.isPending}>
            Reopen
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}

/** Reopen a closed issue into an open status, with an optional note. */
export function ReopenIssueDialog({
  issueId,
  label,
  open,
  initialStatus,
  onOpenChange,
}: {
  issueId: string
  label: string
  open: boolean
  initialStatus: IssueStatus
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-3xl">
        {open && <ReopenForm issueId={issueId} label={label} initialStatus={initialStatus} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}
