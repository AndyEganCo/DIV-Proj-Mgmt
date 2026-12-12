import type { BillingContractStatus, HealthStatus, MilestoneState, PaymentStatus } from '@/data/types'
import { cn } from '@/lib/utils'

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
export const money = (n: number) => usd.format(n)

const pill = 'inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-semibold whitespace-nowrap'

/** Status colors carry meaning only: capri on track, orange needs attention, red at risk. */
export const HEALTH_DOT: Record<HealthStatus, string> = {
  'On track': 'bg-div-capri',
  'Needs attention': 'bg-div-orange',
  'At risk': 'bg-div-red',
}
const HEALTH_PILL: Record<HealthStatus, string> = {
  'On track': 'bg-div-capri/15 text-[#00776f] dark:text-div-capri',
  'Needs attention': 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange',
  'At risk': 'bg-div-red/15 text-div-red',
}

export function HealthBadge({ status, className }: { status: HealthStatus; className?: string }) {
  return (
    <span className={cn(pill, HEALTH_PILL[status], className)}>
      <span className={cn('size-1.5 rounded-full', HEALTH_DOT[status])} aria-hidden />
      {status}
    </span>
  )
}

const MILESTONE: Record<MilestoneState, string> = {
  Complete: 'bg-div-capri/15 text-[#00776f] dark:text-div-capri',
  'In progress': 'bg-div-blue/15 text-div-blue-deep dark:text-div-blue',
  Behind: 'bg-div-red/15 text-div-red',
  'Not started': 'bg-muted text-muted-foreground',
}
export function MilestoneBadge({ state }: { state: MilestoneState }) {
  return <span className={cn(pill, MILESTONE[state])}>{state}</span>
}

const PAYMENT: Record<PaymentStatus, string> = {
  Paid: 'bg-div-capri/15 text-[#00776f] dark:text-div-capri',
  'Partly paid': 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange',
  Invoiced: 'bg-div-blue/15 text-div-blue-deep dark:text-div-blue',
  'Not invoiced': 'bg-muted text-muted-foreground',
}
export function PaymentBadge({ status }: { status: PaymentStatus }) {
  return <span className={cn(pill, PAYMENT[status])}>{status}</span>
}

export function ContractStatusText({ status }: { status: BillingContractStatus }) {
  return <span className={cn(status === 'Not issued' && 'text-muted-foreground')}>{status}</span>
}
