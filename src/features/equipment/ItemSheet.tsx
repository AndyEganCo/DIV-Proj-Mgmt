import type { ReactNode } from 'react'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import type { ItemRequirementRow } from '@/data/api'
import { formatDate } from '@/lib/dates'
import { EquipmentStateBadge, FromD365, money } from './components'

const yn = (b: boolean) => (b ? 'Yes' : 'No')
const d = (v: string | null) => (v ? formatDate(v) : null)

/** Every D365 field of one IR line, grouped like the order line form. */
export function ItemSheet({ line, onClose }: { line: ItemRequirementRow | null; onClose: () => void }) {
  return (
    <Sheet open={!!line} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        {line && (
          <>
            <SheetHeader>
              <div className="flex flex-wrap items-center gap-2">
                <FromD365 />
                <EquipmentStateBadge state={line.fulfilment} />
                {line.late && <span className="rounded-md bg-div-red px-1.5 py-0.5 text-xs font-semibold text-white">Late {line.daysLate ? `${line.daysLate}d` : ''}</span>}
              </div>
              <SheetTitle className="font-display">
                {line.manufacturer} {line.partNumber}
              </SheetTitle>
              <SheetDescription>
                Line {line.lineNumber} · {line.description}
              </SheetDescription>
            </SheetHeader>
            <div className="space-y-5 px-4 pb-6">
              <Group title="Item">
                <F label="Item number" value={line.itemNumber} mono />
                <F label="WBS" value={`${line.wbsId} ${line.task}`} />
                <F label="CRM system" value={line.crmSystem} />
                <F label="Category" value={line.category} />
                <F label="Quantity" value={line.qty} />
                <F label="Original quantity" value={line.originalQty} />
                <F label="Net quantity" value={line.netQty} />
                <F label="Owner furnished (OFE)" value={yn(line.ofe)} />
                <F label="Released to order" value={yn(line.releasedToOrder)} />
                <F label="Line status" value={line.lineStatus} />
                <F label="Notes" value={line.notes} wide />
                <F label="Engineering notes" value={line.engineeringNotes} wide />
                <F label="WBS notes" value={line.wbsNotes} wide />
                <F label="Misc. / Freeform" value={line.freeform} wide />
              </Group>
              <Group title="Purchasing">
                <F label="Purchase order" value={line.poNumber} mono />
                <F label="PO line status" value={line.poLineStatus} />
                <F label="PO vendor" value={line.poVendorName} />
                <F label="PO vendor account" value={line.poVendorAccount} mono />
                <F label="VSP vendor account" value={line.vspVendorAccount} mono />
                <F label="Vendor quote" value={line.vendorQuote} wide />
                <F label="Requested ship date" value={d(line.requestedShipDate)} />
                <F label="Needed by (PO)" value={d(line.neededBy)} />
              </Group>
              <Group title="Shipping and receiving">
                <F label="Carrier" value={line.carrier} />
                <F label="Tracking number" value={line.trackingNumber ?? line.poTrackingNumber} mono />
                <F label="ETA" value={d(line.eta)} />
                <F label="PO confirmed delivery" value={d(line.poConfirmedDeliveryDate)} />
                <F label="Product receipt date" value={d(line.poReceiptDate)} />
                <F label="Received quantity" value={line.receivedQty} />
                <F label="Deliver remainder" value={line.deliverRemainder} />
                <F label="Reservation quantity" value={line.reservationQty} />
              </Group>
              <Group title="Money">
                <F label="Unit cost" value={money(line.unitCost, true)} />
                <F label="Ext cost" value={money(line.extCost, true)} />
                <F label="Unit price" value={money(line.unitPrice, true)} />
                <F label="Ext price" value={money(line.extPrice, true)} />
                <F label="Line property" value={line.lineProperty} />
                <F label="Activity number" value={line.activityNumber} mono />
              </Group>
              <Group title="RMA">
                <F label="RMA" value={yn(line.rma.open)} />
                <F label="Replacement" value={yn(line.rma.replacement)} />
                <F label="Returned quantity" value={line.rma.returnedQty} />
                <F label="Consumed" value={`${yn(line.rma.consumed)}, ${line.rma.qtyConsumed}`} />
                <F label="Not consumed" value={`${yn(line.rma.nonConsumed)}, ${line.rma.qtyNonConsumed}`} />
              </Group>
              <p className="text-xs text-muted-foreground">
                Last changed in D365 by {line.modifiedBy} on {formatDate(line.modifiedAt.slice(0, 10))}. Edit this line in D365; the hub reads it on the next sync.
              </p>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{title}</h3>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2">{children}</dl>
    </section>
  )
}

export function F({ label, value, mono, wide }: { label: string; value: ReactNode; mono?: boolean; wide?: boolean }) {
  return (
    <div className={wide ? 'col-span-2' : undefined}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={mono ? 'font-mono text-sm break-all' : 'text-sm whitespace-pre-line'}>{value === null || value === '' ? <span className="text-muted-foreground">None</span> : value}</dd>
    </div>
  )
}
