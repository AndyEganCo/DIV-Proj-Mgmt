import { BadgeCheck, ChevronRight, Clock, MapPin, MessageSquare, Undo2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { StatusBadge } from '@/components/StatusBadge'
import { initials } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { decideClientApproval, type ApprovalView, type PortalItem } from '@/data/api'
import type { ProjectStage } from '@/data/types'
import { daysPast, formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { STAGE_LABEL, STAGES } from '@/features/projects/stage'
import { usePortalAction } from './hooks'
import { projectRefOf } from '@/lib/projectRef'

const pill = 'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap'

/** Sign off state. Orange while it waits on the client, capri once signed off. */
export function ApprovalBadge({ approval, className }: { approval: Pick<ApprovalView, 'status'> | null; className?: string }) {
  if (!approval) return null
  if (approval.status === 'requested')
    return (
      <span className={cn(pill, 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange', className)}>
        <Clock className="size-3" /> Needs your sign off
      </span>
    )
  if (approval.status === 'approved')
    return (
      <span className={cn(pill, 'bg-div-capri/15 text-[#00776f] dark:text-div-capri', className)}>
        <BadgeCheck className="size-3" /> Signed off
      </span>
    )
  return (
    <span className={cn(pill, 'bg-muted text-muted-foreground', className)}>
      <Undo2 className="size-3" /> Sent back
    </span>
  )
}

/** Where the project is, from handoff to closeout. */
export function StageTrack({ stage, className }: { stage: ProjectStage; className?: string }) {
  const current = STAGES.indexOf(stage)
  return (
    <ol aria-label="Project stage" className={cn('grid grid-cols-6 gap-1.5', className)}>
      {STAGES.map((s, i) => (
        <li key={s} aria-current={i === current ? 'step' : undefined} className="min-w-0">
          <div className={cn('h-1.5 rounded-full', i <= current ? 'bg-div-blue' : 'bg-white/15')} />
          <div
            className={cn(
              'mt-1.5 truncate text-[11px] font-medium',
              i === current ? 'text-white' : 'text-white/50',
              i !== current && 'max-sm:invisible',
            )}
          >
            {STAGE_LABEL[s]}
          </div>
        </li>
      ))}
    </ol>
  )
}

export function PersonChip({ name, color, className }: { name: string; color: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn('inline-flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white', className)}
      style={{ backgroundColor: color }}
    >
      {initials(name)}
    </span>
  )
}

function DueText({ item }: { item: PortalItem }) {
  if (item.closedDate) return <span>Closed {formatDate(item.closedDate, 'MMM d')}</span>
  if (!item.dueDate) return null
  const late = daysPast(item.dueDate)
  return (
    <span className={cn(late > 0 && 'font-semibold text-div-red')}>
      {late > 0 ? `${late}d past due` : `Due ${formatDate(item.dueDate, 'MMM d')}`}
    </span>
  )
}

/** One item in a portal list. The whole row opens the item. */
export function ItemRow({ item }: { item: PortalItem }) {
  return (
    <li>
      <Link
        to={`/portal/projects/${projectRefOf(item.projectId)}/items/${item.id}`}
        className="group flex items-center gap-3 rounded-2xl px-3 py-3 transition hover:bg-muted/70 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none sm:px-4"
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-mono text-xs text-muted-foreground">{item.number}</span>
            {item.isPunch && <span className="text-xs font-semibold text-muted-foreground">Punch</span>}
            <StatusBadge status={item.status} />
            <ApprovalBadge approval={item.approval} />
          </div>
          <div className="mt-1 font-medium group-hover:text-link">{item.title}</div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
            {item.location && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="size-3" /> {item.location}
              </span>
            )}
            <DueText item={item} />
            {item.sharedUpdates > 0 && (
              <span className="inline-flex items-center gap-1">
                <MessageSquare className="size-3" /> {item.sharedUpdates}
              </span>
            )}
          </div>
        </div>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground transition group-hover:translate-x-0.5" />
      </Link>
    </li>
  )
}

/**
 * Sign off or send back. Signing off is the main action; sending back needs a
 * note so the team knows what is left.
 */
export function DecisionPanel({ itemId, approval }: { itemId: string; approval: ApprovalView }) {
  const [note, setNote] = useState('')
  const decide = usePortalAction(decideClientApproval)

  if (approval.status !== 'requested')
    return (
      <div className={cn('rounded-2xl p-4', approval.status === 'approved' ? 'bg-div-capri/10' : 'bg-muted/70')}>
        <ApprovalBadge approval={approval} />
        <p className="mt-2 text-sm">
          {approval.decidedByName} {approval.status === 'approved' ? 'signed off' : 'sent this back'} on{' '}
          {formatDate(approval.decidedAt?.slice(0, 10))}.
        </p>
        {approval.decisionNote && <p className="mt-1 text-sm text-muted-foreground">"{approval.decisionNote}"</p>}
      </div>
    )

  const send = (decision: 'approved' | 'rejected') =>
    decide.mutate([itemId, decision, note], {
      onSuccess: () => {
        toast.success(decision === 'approved' ? 'Signed off. Your project manager has been told.' : 'Sent back. Your project manager has been told.')
        setNote('')
      },
    })

  return (
    <div className="grid gap-3">
      <div className="rounded-2xl bg-div-orange/10 p-4">
        <ApprovalBadge approval={approval} />
        <p className="mt-2 text-sm leading-relaxed">{approval.requestNote}</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Asked by {approval.requestedByName} on {formatDate(approval.requestedAt.slice(0, 10))}
        </p>
      </div>
      <label htmlFor={`decision-${itemId}`} className="text-sm font-medium">
        Note for the team <span className="font-normal text-muted-foreground">(needed to send back)</span>
      </label>
      <Textarea
        id={`decision-${itemId}`}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Looks good from the floor"
        className="min-h-20"
      />
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => send('approved')} disabled={decide.isPending} className="flex-1">
          <BadgeCheck /> Sign off
        </Button>
        <Button variant="outline" onClick={() => send('rejected')} disabled={decide.isPending || !note.trim()} className="flex-1">
          <Undo2 /> Send back
        </Button>
      </div>
    </div>
  )
}
