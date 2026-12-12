import type { RiskLevel } from '@/data/api'
import type { RiskStatus } from '@/data/types'
import { cn } from '@/lib/utils'

const pill = 'inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap'

const LEVEL: Record<RiskLevel, string> = {
  High: 'bg-div-red/15 text-div-red dark:bg-div-red dark:text-white',
  Medium: 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange',
  Low: 'bg-muted text-muted-foreground',
}

const STATUS: Record<RiskStatus, string> = {
  Open: 'bg-div-blue/15 text-div-blue-deep dark:text-div-blue',
  Mitigating: 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange',
  Closed: 'bg-div-capri/15 text-[#00776f] dark:text-div-capri',
}

export function RiskLevelBadge({ level, score, className }: { level: RiskLevel; score?: number; className?: string }) {
  return (
    <span className={cn(pill, 'tabular-nums', LEVEL[level], className)}>
      {level}
      {score !== undefined && ` ${score}`}
    </span>
  )
}

export function RiskStatusBadge({ status }: { status: RiskStatus }) {
  return <span className={cn(pill, STATUS[status])}>{status}</span>
}

/** Cell tint on the 5 by 5 grid, by the score the cell represents */
export function cellTone(score: number) {
  if (score >= 15) return 'bg-div-red/15 text-div-red'
  if (score >= 8) return 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange'
  return 'bg-muted/60 text-muted-foreground'
}
