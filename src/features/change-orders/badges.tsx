import { CHANGE_ORDER_STATUS_LABEL } from '@/data/api'
import type { ChangeOrderStatus } from '@/data/types'
import { cn } from '@/lib/utils'

const pill = 'inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap'

/** Waiting is orange, with the client is plum, signed is capri, declined is red. Work in progress stays quiet. */
const STATUS: Record<ChangeOrderStatus, string> = {
  requested: 'bg-muted text-muted-foreground',
  pricing: 'bg-div-blue/15 text-div-blue-deep dark:text-div-blue',
  review: 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange',
  approved: 'bg-div-blue/15 text-div-blue-deep dark:text-div-blue',
  sent: 'bg-div-plum/15 text-div-plum',
  signed: 'bg-div-capri/15 text-[#00776f] dark:text-div-capri',
  declined: 'bg-div-red/15 text-div-red',
  void: 'bg-muted text-muted-foreground line-through',
}

export function ChangeOrderStatusBadge({ status, className }: { status: ChangeOrderStatus; className?: string }) {
  return <span className={cn(pill, STATUS[status], className)}>{CHANGE_ORDER_STATUS_LABEL[status]}</span>
}

const usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
const usd2 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const formatUsd = (n: number) => usd0.format(n)
export const formatUsdCents = (n: number) => usd2.format(n)
export const formatPct = (n: number) => `${Math.round(n * 100)}%`
