import { AlertTriangle, CheckCircle2, Circle, CloudLightning, ExternalLink, MapPin, RefreshCw, Truck } from 'lucide-react'
import { toast } from 'sonner'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { isArrived, lateLabel, type Lateness, type ShipmentView } from '@/data/api'
import type { ShipmentStatus } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { useCarrierTracking, useRefreshTracking } from './hooks'

const pill = 'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap'

/** Status colors: red delayed, orange on site but not checked in, capri received. */
const STATUS: Record<ShipmentStatus, string> = {
  Ordered: 'bg-muted text-muted-foreground',
  Shipped: 'bg-div-blue/15 text-div-blue-deep dark:text-div-blue',
  'In Transit': 'bg-div-blue/15 text-div-blue-deep dark:text-div-blue',
  Delayed: 'bg-div-red/15 text-div-red',
  Delivered: 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange',
  Received: 'bg-div-capri/15 text-[#00776f] dark:text-div-capri',
}

export function ShipmentStatusBadge({ status, className }: { status: ShipmentStatus; className?: string }) {
  return <span className={cn(pill, STATUS[status], className)}>{status}</span>
}

export function LateBadge({ lateness, className }: { lateness: Lateness; className?: string }) {
  if (!lateness.late) return null
  return (
    <span className={cn(pill, 'bg-div-red text-white', className)}>
      <AlertTriangle className="size-3" />
      {lateLabel(lateness)}
    </span>
  )
}

/** Quantity received out of ordered, as a small bar. */
export function ReceivedMeter({ received, ordered, className }: { received: number; ordered: number; className?: string }) {
  const pct = ordered ? Math.round((received / ordered) * 100) : 0
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-muted" aria-hidden>
        <div className={cn('h-full rounded-full', pct === 100 ? 'bg-div-capri' : 'bg-div-blue')} style={{ width: `${pct}%` }} />
      </div>
      <span className="text-xs text-muted-foreground tabular-nums">
        {received} of {ordered}
      </span>
    </div>
  )
}

export function StatTile({ label, value, tone, hint }: { label: string; value: number; tone?: 'red' | 'blue' | 'orange'; hint?: string }) {
  return (
    <div className="rounded-2xl border bg-card p-4">
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      <div
        className={cn(
          'font-display mt-1 text-3xl font-bold tabular-nums text-div-navy dark:text-white',
          tone === 'red' && value > 0 && 'text-div-red dark:text-div-red',
          tone === 'orange' && value > 0 && 'text-[#a35a00] dark:text-div-orange',
          tone === 'blue' && 'text-div-blue-deep dark:text-div-blue',
        )}
      >
        {value}
      </div>
      {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
    </div>
  )
}

/** Carrier, tracking number and a Track button that opens the mock carrier lookup. */
export function TrackingCell({ shipment }: { shipment: ShipmentView }) {
  if (!shipment.trackingNumber) return <span className="text-xs text-muted-foreground">Not shipped yet</span>
  return (
    <div className="flex min-w-0 items-center gap-2">
      <div className="min-w-0 flex-1">
        <div className="truncate text-xs font-medium">{shipment.carrier}</div>
        <div className="truncate font-mono text-xs text-muted-foreground">{shipment.trackingNumber}</div>
      </div>
      <TrackButton shipment={shipment} />
    </div>
  )
}

export function TrackButton({ shipment }: { shipment: ShipmentView }) {
  const [open, setOpen] = useState(false)
  const { data: events, isLoading } = useCarrierTracking(shipment.id, open)
  const refresh = useRefreshTracking()
  const run = (delayDays?: number) =>
    refresh.mutate(
      { shipmentId: shipment.id, delayDays },
      {
        onSuccess: (r) => {
          if (r.lateNoticeSent) toast.warning(r.summary, { description: 'Now lands after the needed by date. Late notice sent to the PM and install lead.' })
          else toast.success(r.summary)
        },
        onError: (e) => toast.error(e.message),
      },
    )
  return (
    <>
      <Button size="sm" variant="outline" className="h-7 shrink-0 px-3 text-xs" onClick={() => setOpen(true)}>
        <Truck className="size-3.5" /> Track
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display">
              {shipment.carrier} {shipment.trackingNumber}
            </DialogTitle>
            <DialogDescription>
              {shipment.deliveredDate ? `Delivered ${formatDate(shipment.deliveredDate)}` : shipment.eta ? `ETA ${formatDate(shipment.eta)}` : 'No ETA from carrier'}
            </DialogDescription>
          </DialogHeader>
          {isLoading && <Skeleton className="h-40 rounded-2xl" />}
          <ol className="space-y-4">
            {events?.map((e, i) => (
              <li key={i} className="flex gap-3">
                {e.label.startsWith('Exception') ? (
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-div-red" />
                ) : e.done ? (
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-div-capri" />
                ) : (
                  <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                )}
                <div className="min-w-0 flex-1">
                  <div className={cn('text-sm font-medium', !e.done && 'text-muted-foreground')}>{e.label}</div>
                  <div className="flex items-center gap-1 text-xs text-muted-foreground">
                    <MapPin className="size-3" /> {e.location}
                  </div>
                </div>
                <div className="text-xs text-muted-foreground tabular-nums">{formatDate(e.date, 'MMM d')}</div>
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap items-center gap-2 border-t pt-4">
            {!isArrived(shipment.status) && (
              <>
                <Button size="sm" variant="outline" disabled={refresh.isPending} onClick={() => run()}>
                  <RefreshCw className={cn(refresh.isPending && 'animate-spin')} /> Refresh tracking
                </Button>
                <Button size="sm" variant="ghost" disabled={refresh.isPending} onClick={() => run(5)}>
                  <CloudLightning /> Simulate a delay
                </Button>
              </>
            )}
            {shipment.trackingUrl && (
              <Button variant="ghost" size="sm" asChild className="sm:ml-auto">
                <a href={shipment.trackingUrl} target="_blank" rel="noreferrer">
                  Open on {shipment.carrier} <ExternalLink />
                </a>
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
