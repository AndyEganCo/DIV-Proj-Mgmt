import { useMutation, useQuery } from '@tanstack/react-query'
import { Mail, Send } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { getClientUpdateDraft, sendClientUpdate, type ClientUpdateDraft } from '@/data/api'
import { formatDate } from '@/lib/dates'
import { joinParts } from '@/lib/utils'

/** Button plus dialog: the weekly client email, built from the latest published report */
export function ClientUpdateButton({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Mail /> Weekly client email
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
          {open && <Loader projectId={projectId} onDone={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </>
  )
}

function Loader({ projectId, onDone }: { projectId: string; onDone: () => void }) {
  const { data } = useQuery({ queryKey: ['client-update-draft', projectId], queryFn: () => getClientUpdateDraft(projectId), staleTime: Infinity })
  if (!data)
    return (
      <div className="grid gap-3">
        <DialogTitle className="sr-only">Weekly client email</DialogTitle>
        <DialogDescription className="sr-only">Loading</DialogDescription>
        <Skeleton className="h-8 w-60" />
        <Skeleton className="h-64" />
      </div>
    )
  return <Composer draft={data} onDone={onDone} />
}

function Composer({ draft, onDone }: { draft: ClientUpdateDraft; onDone: () => void }) {
  const [subject, setSubject] = useState(draft.subject)
  const [body, setBody] = useState(draft.body)
  const [to, setTo] = useState<string[]>(draft.recipients.map((c) => c.id))
  const send = useMutation({
    mutationFn: () => sendClientUpdate(draft.projectId, { subject, body, toContactIds: to, statusReportId: draft.statusReportId }),
  })

  async function onSend() {
    try {
      await send.mutateAsync()
      toast.success(`Weekly update sent to ${to.length} ${to.length === 1 ? 'person' : 'people'}`, { description: 'It is in Email and Teams' })
      onDone()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <div className="grid gap-4">
      <DialogHeader>
        <DialogTitle className="font-display">Weekly client email</DialogTitle>
        <DialogDescription>
          {draft.blocked
            ? draft.blocked
            : `Built from the status report for the week of ${formatDate(draft.weekOf, 'MMM d')}. Edit anything, then send.`}
          {draft.lastSent && ` Last sent ${formatDate(draft.lastSent.sentAt.slice(0, 10), 'EEE, MMM d')} by ${draft.lastSent.sentByName}.`}
        </DialogDescription>
      </DialogHeader>
      {!draft.blocked && (
        <>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">To</legend>
            {draft.recipients.length === 0 && <p className="text-sm text-muted-foreground">No client contacts on this project yet.</p>}
            {draft.recipients.map((c) => (
              <label key={c.id} className="flex items-center gap-2 text-sm">
                <Checkbox checked={to.includes(c.id)} onCheckedChange={(v) => setTo(v ? [...to, c.id] : to.filter((x) => x !== c.id))} />
                <span className="font-medium">{c.name}</span>
                <span className="truncate text-muted-foreground">
                  {joinParts([c.role, c.email])}
                </span>
              </label>
            ))}
          </fieldset>
          <div className="grid gap-1.5">
            <Label htmlFor="cu-subject">Subject</Label>
            <Input id="cu-subject" value={subject} onChange={(e) => setSubject(e.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="cu-body">Message</Label>
            <Textarea id="cu-body" rows={16} className="font-sans text-sm leading-relaxed" value={body} onChange={(e) => setBody(e.target.value)} />
          </div>
        </>
      )}
      <DialogFooter>
        <Button variant="outline" onClick={onDone}>
          {draft.blocked ? 'Close' : 'Cancel'}
        </Button>
        {!draft.blocked && (
          <Button onClick={onSend} disabled={!to.length || send.isPending}>
            <Send /> Send to {to.length}
          </Button>
        )}
      </DialogFooter>
    </div>
  )
}
