import { AudioLines, MonitorPlay, Network, Server, Tablet, type LucideIcon } from 'lucide-react'
import type { ChecklistProgress, ChecklistStatus } from '@/data/api'
import type { ChecklistCategory } from '@/data/types'
import { cn } from '@/lib/utils'

export const CATEGORY_ICON: Record<ChecklistCategory, LucideIcon> = {
  'Rack build': Server,
  Audio: AudioLines,
  Video: MonitorPlay,
  Control: Tablet,
  Network: Network,
}

const STATUS_CLASS: Record<ChecklistStatus, string> = {
  'Not started': 'bg-muted text-muted-foreground',
  'In progress': 'bg-div-blue/15 text-div-blue-deep dark:text-div-blue',
  'Needs fixes': 'bg-div-red/15 text-div-red',
  'Ready for sign off': 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange',
  Signing: 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange',
  'Signed off': 'bg-div-capri/15 text-[#00776f] dark:text-div-capri',
}

export function ChecklistStatusBadge({ status, className }: { status: ChecklistStatus; className?: string }) {
  return <span className={cn('inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap', STATUS_CLASS[status], className)}>{status}</span>
}

/** Stacked bar: passed and N/A in capri, failed in red, open lines left empty. */
export function ProgressBar({ progress, className }: { progress: ChecklistProgress; className?: string }) {
  const { total, passed, na, failed } = progress
  const pct = (n: number) => (total ? `${(n / total) * 100}%` : '0%')
  return (
    <div
      className={cn('flex h-2 overflow-hidden rounded-full bg-muted', className)}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={progress.percent}
      aria-label={`${progress.percent} percent complete, ${failed} failed, ${progress.open} open`}
    >
      <div className="h-full bg-div-capri" style={{ width: pct(passed) }} />
      <div className="h-full bg-div-capri/45" style={{ width: pct(na) }} />
      <div className="h-full bg-div-red" style={{ width: pct(failed) }} />
    </div>
  )
}

export function progressNote(p: ChecklistProgress) {
  const parts = [`${p.checked} of ${p.total} checked`]
  if (p.failed) parts.push(`${p.failed} failed`)
  return parts.join(', ')
}
