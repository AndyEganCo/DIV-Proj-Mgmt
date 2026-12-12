import { Link2 } from 'lucide-react'
import type { DocumentRevision, RevisionPurpose } from '@/data/types'
import { cn } from '@/lib/utils'

const pill = 'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap'

/** Purpose reads as status: waiting on review is orange, released for build is blue, final is capri. */
const PURPOSE: Record<RevisionPurpose, string> = {
  Draft: 'bg-muted text-muted-foreground',
  'For Review': 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange',
  IFC: 'bg-div-blue/15 text-div-blue-deep dark:text-div-blue',
  'As Built': 'bg-div-capri/15 text-[#00776f] dark:text-div-capri',
  Signed: 'bg-div-capri/15 text-[#00776f] dark:text-div-capri',
}

export function PurposeBadge({ purpose, className }: { purpose: RevisionPurpose; className?: string }) {
  return <span className={cn(pill, PURPOSE[purpose], className)}>{purpose}</span>
}

/** The revision label as a pill. Current revisions are solid navy, older ones are muted. */
export function RevisionPill({ revision, className }: { revision: Pick<DocumentRevision, 'label' | 'status'>; className?: string }) {
  return (
    <span
      className={cn(
        pill,
        'font-display',
        revision.status === 'current' && 'bg-div-navy text-white dark:bg-white dark:text-div-navy',
        revision.status === 'superseded' && 'border border-border text-muted-foreground',
        revision.status === 'void' && 'border border-border text-muted-foreground line-through',
        className,
      )}
    >
      {revision.label}
    </span>
  )
}

export function SupersededBadge() {
  return <span className={cn(pill, 'bg-div-red/15 text-div-red')}>Superseded</span>
}

export function D365Badge({ className }: { className?: string }) {
  return (
    <span className={cn(pill, 'bg-div-lavender text-div-navy dark:bg-div-lavender/15 dark:text-div-lavender', className)}>
      <Link2 className="size-3" />
      Linked to D365
    </span>
  )
}

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
export const formatUsd = (n: number) => usd.format(n)
