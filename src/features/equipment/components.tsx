import { formatDistanceStrict, parseISO } from 'date-fns'
import { RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import type { ItemFulfilment } from '@/data/api'
import { now } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { useSyncFromD365 } from './hooks'

const pill = 'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold whitespace-nowrap'

/** Status colors only: orange waiting, blue moving, capri done. Not ready and TBD stay grey. */
const STATE: Record<ItemFulfilment, string> = {
  'Not ready': 'bg-muted text-muted-foreground',
  'Ready to order': 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange',
  Ordered: 'bg-div-blue/10 text-div-blue-deep dark:text-div-blue',
  Shipped: 'bg-div-blue/15 text-div-blue-deep dark:text-div-blue',
  Received: 'bg-div-capri/15 text-[#00776f] dark:text-div-capri',
  TBD: 'border border-dashed text-muted-foreground',
  OFE: 'bg-div-plum/10 text-div-plum',
}

export function EquipmentStateBadge({ state, className }: { state: ItemFulfilment; className?: string }) {
  return <span className={cn(pill, STATE[state], className)}>{state === 'OFE' ? 'Owner furnished' : state}</span>
}

/** The "From D365" marker on any data the hub reads from Dynamics. */
export function FromD365({ className }: { className?: string }) {
  return <span className={cn(pill, 'bg-div-lavender text-div-navy dark:bg-div-lavender/15 dark:text-div-lavender', className)}>From D365</span>
}

/** Last sync time with a Sync now button (mock: re-stamps the time). */
export function D365SyncButton({ projectId, lastSyncedAt }: { projectId: string; lastSyncedAt: string | null }) {
  const sync = useSyncFromD365()
  return (
    <div className="flex items-center gap-2 text-xs text-muted-foreground">
      {lastSyncedAt && <span>Synced {formatDistanceStrict(parseISO(lastSyncedAt), now(), { addSuffix: true })}</span>}
      <Button
        variant="outline"
        size="sm"
        disabled={sync.isPending}
        onClick={() => sync.mutate(projectId, { onSuccess: () => toast.success('Synced from D365', { description: 'Project header, Items Required and purchase orders are up to date.' }) })}
      >
        <RefreshCw className={cn(sync.isPending && 'animate-spin')} /> Sync now
      </Button>
    </div>
  )
}

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
const usdCents = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
export const money = (n: number, cents = false) => (cents ? usdCents : usd).format(n)
