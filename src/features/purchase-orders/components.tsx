import { ExternalLink } from 'lucide-react'
import { poShippingState, type PurchaseOrderView, type ShipmentView } from '@/data/api'
import { cn } from '@/lib/utils'

/** Carrier and tracking number, linking to the carrier's own tracking page. */
export function TrackingLink({ shipment, className }: { shipment: Pick<ShipmentView, 'carrier' | 'trackingNumber' | 'trackingUrl'>; className?: string }) {
  return (
    <div className={cn('min-w-0', className)}>
      <div className="truncate text-xs font-medium">{shipment.carrier}</div>
      {shipment.trackingUrl ? (
        <a
          href={shipment.trackingUrl}
          target="_blank"
          rel="noreferrer noopener"
          className="inline-flex max-w-full items-center gap-1 font-mono text-xs text-div-blue-deep hover:underline dark:text-div-blue"
          title={`Track on ${shipment.carrier}`}
        >
          <span className="truncate">{shipment.trackingNumber}</span>
          <ExternalLink className="size-3 shrink-0" aria-hidden />
        </a>
      ) : (
        <span className="truncate font-mono text-xs text-muted-foreground">{shipment.trackingNumber || 'No tracking number'}</span>
      )}
    </div>
  )
}

const badge = 'inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap'

/** The PO's D365 status (Open order, Received, Invoiced, Canceled). */
export function PoStatusBadge({ status }: { status?: string }) {
  const s = status ?? 'Open order'
  return (
    <span
      className={cn(
        badge,
        s === 'Canceled' ? 'bg-muted text-muted-foreground line-through' : s === 'Open order' ? 'bg-muted text-foreground' : 'bg-div-capri/15 text-[#00776f] dark:text-div-capri',
      )}
    >
      {s}
    </span>
  )
}

/** Where the PO's gear is, in a word: No tracking yet, In transit, Delayed, Delivered... */
export function PoShippingBadge({ po }: { po: PurchaseOrderView }) {
  const state = poShippingState(po)
  const tone =
    state === 'Delayed'
      ? 'bg-div-red/15 text-div-red'
      : state === 'In transit' || state === 'Partly delivered'
        ? 'bg-div-blue/15 text-div-blue-deep dark:text-div-blue'
        : state === 'Delivered'
          ? 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange'
          : state === 'Received' || state === 'All received'
            ? 'bg-div-capri/15 text-[#00776f] dark:text-div-capri'
            : 'bg-muted text-muted-foreground'
  return <span className={cn(badge, tone)}>{state}</span>
}
