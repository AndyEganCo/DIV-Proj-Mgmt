import { Check, Copy, Paperclip } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { openProjectEmailFile, PROJECTS_INBOX, type ProjectEmailView, type PurchaseOrderView, type TrackingSuggestion } from '@/data/api'
import { formatDateTime } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { useProjectEmails, useSetEmailStatus } from './emailHooks'
import { PoFormDialog } from './PoFormDialog'
import { TrackingDialog } from './TrackingDialog'

type View = 'new' | 'all'

/** Vendor emails forwarded to the projects inbox with this project's number in the subject. */
export function ProjectEmails({ projectId, projectNumber, pos, canEdit }: { projectId: string; projectNumber: string; pos: PurchaseOrderView[]; canEdit: boolean }) {
  const { data, isLoading, error } = useProjectEmails(projectId)
  const [view, setView] = useState<View>('new')
  const [open, setOpen] = useState<ProjectEmailView | null>(null)
  const [adding, setAdding] = useState<TrackingSuggestion | null>(null)
  const [newPo, setNewPo] = useState<{ number: string; vendor: string } | null>(null)
  const emails = data ?? []
  const shown = view === 'new' ? emails.filter((e) => e.status === 'new') : emails
  const fresh = emails.filter((e) => e.status === 'new').length

  return (
    <section className="grid gap-3" aria-labelledby="project-emails">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h3 id="project-emails" className="font-display text-base font-bold text-div-navy dark:text-white">
            Forwarded emails
          </h3>
          <ForwardHint projectNumber={projectNumber} />
        </div>
        <div role="group" aria-label="Which emails" className="flex w-fit rounded-lg border p-0.5">
          {(
            [
              ['new', `New${fresh ? ` (${fresh})` : ''}`],
              ['all', 'All emails'],
            ] as [View, string][]
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={view === k}
              onClick={() => setView(k)}
              className={cn('rounded-md px-2.5 py-1 text-xs font-medium text-muted-foreground', view === k && 'bg-div-blue/10 text-div-blue-deep dark:text-div-blue')}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {isLoading ? (
        <Skeleton className="h-24 rounded-xl" />
      ) : error ? (
        <p className="text-sm text-muted-foreground">{(error as Error).message}</p>
      ) : shown.length === 0 ? (
        <Card className="p-6 text-center text-sm text-muted-foreground">{view === 'new' ? 'No new emails.' : 'No emails forwarded to this project yet.'}</Card>
      ) : (
        <Card className="gap-0 py-0">
          <ul className="divide-y">
            {shown.map((e) => (
              <li key={e.id} className={cn('grid gap-2 px-4 py-3', e.status !== 'new' && 'opacity-70')}>
                <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
                  <button type="button" onClick={() => setOpen(e)} className="min-w-0 flex-1 text-left">
                    <div className="truncate text-sm font-semibold text-div-navy hover:underline dark:text-white">{e.subject || '(no subject)'}</div>
                    <div className="text-xs text-muted-foreground">
                      {e.from_name}, {formatDateTime(e.received_at)}
                      {e.attachments.length > 0 && (
                        <span className="ml-2 inline-flex items-center gap-0.5">
                          <Paperclip className="size-3" aria-hidden /> {e.attachments.length}
                        </span>
                      )}
                    </div>
                  </button>
                  {e.status !== 'new' && <span className="rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground">{e.status === 'done' ? 'Done' : 'Dismissed'}</span>}
                </div>
                <Suggestions email={e} canEdit={canEdit} onAdd={setAdding} onNewPo={setNewPo} />
              </li>
            ))}
          </ul>
        </Card>
      )}
      {open && <EmailDialog email={open} canEdit={canEdit} onClose={() => setOpen(null)} onAdd={(s) => setAdding(s)} onNewPo={setNewPo} />}
      {adding && (
        <TrackingDialog
          po={adding.poId ? pos.find((p) => p.id === adding.poId) : undefined}
          pos={adding.poId ? undefined : pos.filter((p) => p.status !== 'Canceled')}
          projectId={projectId}
          initial={{ trackingNumber: adding.number, carrier: adding.carrier }}
          open
          onOpenChange={(o) => !o && setAdding(null)}
        />
      )}
      {newPo && <PoFormDialog projectId={projectId} initial={newPo} open onOpenChange={(o) => !o && setNewPo(null)} />}
    </section>
  )
}

function ForwardHint({ projectNumber }: { projectNumber: string }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(PROJECTS_INBOX)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error('Could not copy. Select the address instead.')
    }
  }
  return (
    <p className="mt-1 flex flex-wrap items-center gap-x-1 text-sm text-muted-foreground">
      Forward vendor emails to
      <span className="font-medium text-foreground select-all">{PROJECTS_INBOX}</span>
      <Button type="button" variant="ghost" size="icon" className="size-6" aria-label="Copy the address" onClick={copy}>
        {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
      </Button>
      with <span className="font-medium text-foreground">{projectNumber}</span> in the subject.
    </p>
  )
}

type NewPo = { number: string; vendor: string }

/**
 * Tracking numbers found in the email, each with one click to put it on a PO. Most are added by
 * the receiver already (shown as On PO-x); the rest, and PO numbers the project lacks, get a button.
 */
function Suggestions({
  email,
  canEdit,
  onAdd,
  onNewPo,
}: {
  email: ProjectEmailView
  canEdit: boolean
  onAdd: (s: TrackingSuggestion) => void
  onNewPo: (po: NewPo) => void
}) {
  const po = email.found.poNumbers ?? []
  if (!email.suggestions.length && !po.length && !email.newPos.length) return null
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      {email.suggestions.map((s) => (
        <span key={s.number} className="inline-flex items-center gap-2 rounded-lg border px-2 py-1">
          <span className="text-muted-foreground">{s.carrier}</span>
          <span className="font-mono">{s.number}</span>
          {s.onPo ? (
            <span className="text-[#00776f] dark:text-div-capri">{s.onPo === 'no PO' ? 'Added, no PO' : `On ${s.onPo}`}</span>
          ) : canEdit ? (
            <Button size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={() => onAdd(s)}>
              {s.poNumber ? `Add to ${s.poNumber}` : 'Add tracking'}
            </Button>
          ) : null}
        </span>
      ))}
      {canEdit &&
        email.newPos.map((n) => (
          <Button key={n} size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={() => onNewPo({ number: n, vendor: email.vendor ?? '' })}>
            Add {n}
          </Button>
        ))}
      {po.length > 0 && email.newPos.length === 0 && (
        <span className="text-muted-foreground">
          PO in email: {po.join(', ')}
          {email.matchedPos.length === 0 && ', not on this project'}
        </span>
      )}
    </div>
  )
}

function EmailDialog({
  email,
  canEdit,
  onClose,
  onAdd,
  onNewPo,
}: {
  email: ProjectEmailView
  canEdit: boolean
  onClose: () => void
  onAdd: (s: TrackingSuggestion) => void
  onNewPo: (po: NewPo) => void
}) {
  const status = useSetEmailStatus()
  const set = (s: ProjectEmailView['status']) =>
    status.mutate(
      { id: email.id, status: s },
      {
        onSuccess: () => {
          toast.success(s === 'done' ? 'Marked done' : s === 'dismissed' ? 'Dismissed' : 'Moved back to new')
          onClose()
        },
        onError: (e) => toast.error(e.message),
      },
    )
  async function openFile(path: string) {
    // Open the tab first so the browser does not block it, then point it at the signed link
    const w = window.open('', '_blank')
    try {
      const url = await openProjectEmailFile(path)
      if (w) {
        w.opener = null
        w.location.href = url
      } else window.location.href = url
    } catch (e) {
      w?.close()
      toast.error((e as Error).message)
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="pr-6 font-display">{email.subject || '(no subject)'}</DialogTitle>
          <DialogDescription>
            Forwarded by {email.from_name} on {formatDateTime(email.received_at)}
          </DialogDescription>
        </DialogHeader>
        <Suggestions
          email={email}
          canEdit={canEdit}
          onAdd={(s) => {
            onClose()
            onAdd(s)
          }}
          onNewPo={(p) => {
            onClose()
            onNewPo(p)
          }}
        />
        {email.attachments.length > 0 && (
          <ul className="flex flex-wrap gap-2">
            {email.attachments.map((a) => (
              <li key={a.path}>
                <Button variant="outline" size="sm" onClick={() => openFile(a.path)}>
                  <Paperclip /> <span className="max-w-48 truncate">{a.name}</span>
                  <span className="text-xs text-muted-foreground">{Math.max(1, Math.round(a.size / 1024))} KB</span>
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div className="max-h-[50dvh] overflow-y-auto rounded-lg border bg-muted/30 p-3 text-sm break-words whitespace-pre-wrap">
          {email.body_text || <span className="text-muted-foreground">No text in this email.</span>}
        </div>
        {canEdit && (
          <div className="flex flex-wrap justify-end gap-2 border-t pt-4">
            {email.status === 'new' ? (
              <>
                <Button variant="ghost" onClick={() => set('dismissed')} disabled={status.isPending}>
                  Dismiss
                </Button>
                <Button variant="outline" onClick={() => set('done')} disabled={status.isPending}>
                  <Check /> Mark done
                </Button>
              </>
            ) : (
              <Button variant="outline" onClick={() => set('new')} disabled={status.isPending}>
                Move back to new
              </Button>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
