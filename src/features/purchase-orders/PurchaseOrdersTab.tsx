import { Pencil, Plus, Search, Trash2, Truck, Upload } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useProjectId } from '@/features/projects/ProjectRefRoute'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { PurchaseOrderView, ShipmentView } from '@/data/api'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { useCanEditProject } from '@/features/issue-form/hooks'
import { ViewOnlyNote } from '@/features/issues/ViewOnlyNote'
import { LateBadge, ReceivedMeter, ShipmentStatusBadge, StatTile } from '@/features/shipping/components'
import { PoShippingBadge, PoStatusBadge, TrackingLink } from './components'
import { useDeletePurchaseOrder, usePurchaseOrders, useSetReceivedQty } from './hooks'
import { IrImportDialog } from './IrImportDialog'
import { PoFormDialog } from './PoFormDialog'
import { TrackingDialog } from './TrackingDialog'

/** /projects/:projectId/purchase-orders: the project's POs, their items and tracking. */
export function PurchaseOrdersTab() {
  const projectId = useProjectId() ?? ''
  const { data: pos, isLoading } = usePurchaseOrders(projectId)
  const { data: canEdit = false } = useCanEditProject(projectId)
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState('')
  const [adding, setAdding] = useState(false)
  const [uploading, setUploading] = useState(false)
  const openId = params.get('po')
  const open = pos?.find((p) => p.id === openId)
  const show = (id: string | null) =>
    setParams(
      (p) => {
        if (id) p.set('po', id)
        else p.delete('po')
        return p
      },
      { replace: true },
    )

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = [...(pos ?? [])].sort((a, b) => Number(a.status === 'Canceled') - Number(b.status === 'Canceled'))
    if (!q) return list
    return list.filter((p) => `${p.number} ${p.vendor} ${p.lines.map((l) => `${l.partNumber} ${l.description}`).join(' ')} ${p.shipments.map((s) => s.trackingNumber).join(' ')}`.toLowerCase().includes(q))
  }, [pos, query])

  if (isLoading || !pos) return <Skeleton className="h-64 rounded-xl" />
  const live = pos.filter((p) => p.status !== 'Canceled')
  const late = live.filter((p) => p.lateness.late).length
  const noTracking = live.filter((p) => p.shipments.length === 0 && p.receivedQty < p.orderedQty && p.status !== 'Received').length
  const ordered = live.reduce((n, p) => n + p.orderedQty, 0)
  const received = live.reduce((n, p) => n + p.receivedQty, 0)

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-xl font-bold text-div-navy dark:text-white">Purchase orders</h2>
          <p className="mt-1 text-sm text-muted-foreground">POs for this project and what is on them. Add tracking numbers as vendors ship.</p>
        </div>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setUploading(true)}>
              <Upload /> Upload IR
            </Button>
            <Button onClick={() => setAdding(true)}>
              <Plus /> New PO
            </Button>
          </div>
        )}
      </div>
      {!canEdit && <ViewOnlyNote />}

      {pos.length === 0 ? (
        <Card className="p-8 text-center text-sm text-muted-foreground">
          {canEdit ? 'No POs yet. Upload the Items Required export from D365, or add each PO by hand.' : 'No POs yet.'}
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatTile label="Open POs" value={live.filter((p) => p.receivedQty < p.orderedQty || p.orderedQty === 0).length} />
            <StatTile label="Late or delayed" value={late} tone="red" hint={late ? 'Will miss needed by' : 'All on track'} />
            <StatTile label="No tracking yet" value={noTracking} tone="orange" />
            <StatTile label="Items received" value={received} hint={`of ${ordered} ordered`} />
          </div>
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input aria-label="Search POs" placeholder="PO, vendor, part or tracking number" value={query} onChange={(e) => setQuery(e.target.value)} className="pl-8" />
          </div>
          <Card className="gap-0 overflow-hidden py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>PO</TableHead>
                  <TableHead className="hidden sm:table-cell">Status</TableHead>
                  <TableHead>Shipping</TableHead>
                  <TableHead className="hidden md:table-cell">Items</TableHead>
                  <TableHead className="hidden md:table-cell">Needed by</TableHead>
                  <TableHead className="hidden lg:table-cell">Tracking</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((po) => (
                  <TableRow key={po.id} className={cn('cursor-pointer', po.status === 'Canceled' && 'opacity-60')} onClick={() => show(po.id)}>
                    <TableCell className="max-w-48">
                      <button type="button" className="text-left text-sm font-semibold text-div-navy hover:underline dark:text-white" onClick={() => show(po.id)}>
                        {po.number}
                      </button>
                      <div className="truncate text-xs text-muted-foreground">{po.vendor}</div>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      <PoStatusBadge status={po.status} />
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col items-start gap-1">
                        <PoShippingBadge po={po} />
                        {po.status !== 'Canceled' && <LateBadge lateness={po.lateness} />}
                      </div>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      <ReceivedMeter received={po.receivedQty} ordered={po.orderedQty} />
                    </TableCell>
                    <TableCell className={cn('hidden text-xs tabular-nums md:table-cell', po.lateness.late && 'font-semibold text-div-red')}>
                      {po.neededBy ? formatDate(po.neededBy) : <span className="text-muted-foreground">Not set</span>}
                    </TableCell>
                    <TableCell className="hidden max-w-56 lg:table-cell">
                      {po.shipments.length === 0 ? (
                        <span className="text-xs text-muted-foreground">None</span>
                      ) : (
                        <div onClick={(e) => e.stopPropagation()}>
                          <TrackingLink shipment={po.shipments[0]} />
                          {po.shipments.length > 1 && <div className="text-xs text-muted-foreground">and {po.shipments.length - 1} more</div>}
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
                {shown.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} className="py-6 text-center text-sm text-muted-foreground">
                      No POs match.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </Card>
        </>
      )}

      {uploading && <IrImportDialog projectId={projectId} open={uploading} onOpenChange={setUploading} />}
      {adding && <PoFormDialog projectId={projectId} open={adding} onOpenChange={setAdding} onSaved={(id) => show(id)} />}
      {open && <PoDetailDialog key={open.id} po={open} canEdit={canEdit} onClose={() => show(null)} />}
    </div>
  )
}

/** One PO: its details, items with received counts, and tracking. */
export function PoDetailDialog({ po, canEdit, onClose }: { po: PurchaseOrderView; canEdit: boolean; onClose: () => void }) {
  const [editing, setEditing] = useState(false)
  const [tracking, setTracking] = useState<ShipmentView | 'new' | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const del = useDeletePurchaseOrder()

  async function remove() {
    if (!confirmDelete) return setConfirmDelete(true)
    try {
      await del.mutateAsync(po.id)
      toast.success(`${po.number} deleted`)
      onClose()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <>
      <Dialog open={!editing && !tracking} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <div className="flex flex-wrap items-center gap-2 pr-6">
              <DialogTitle className="font-display">{po.number}</DialogTitle>
              <PoStatusBadge status={po.status} />
              <PoShippingBadge po={po} />
              {po.status !== 'Canceled' && <LateBadge lateness={po.lateness} />}
            </div>
            <DialogDescription>{po.vendor}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
            <span>Ordered {po.orderedAt ? formatDate(po.orderedAt) : 'not set'}</span>
            <span className={cn(po.lateness.late && 'font-semibold text-div-red')}>Needed by {po.neededBy ? formatDate(po.neededBy) : 'not set'}</span>
            <ReceivedMeter received={po.receivedQty} ordered={po.orderedQty} />
          </div>
          {po.notes && <p className="text-sm whitespace-pre-wrap">{po.notes}</p>}

          <section className="grid gap-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Tracking</h3>
              {canEdit && (
                <Button size="sm" onClick={() => setTracking('new')}>
                  <Truck /> Add tracking
                </Button>
              )}
            </div>
            {po.shipments.length === 0 ? (
              <p className="rounded-lg border border-dashed px-3 py-3 text-sm text-muted-foreground">No tracking yet. Add the tracking number when the vendor ships.</p>
            ) : (
              <ul className="grid gap-2">
                {po.shipments.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-muted/50 px-3 py-2">
                    <ShipmentStatusBadge status={s.status} />
                    <TrackingLink shipment={s} className="flex-1" />
                    <span className={cn('text-xs tabular-nums', s.lateness.late ? 'font-semibold text-div-red' : 'text-muted-foreground')}>
                      {s.deliveredDate ? `Delivered ${formatDate(s.deliveredDate)}` : s.eta ? `ETA ${formatDate(s.eta)}` : 'No ETA'}
                    </span>
                    {s.lineIds.length > 0 && <span className="text-xs text-muted-foreground">{s.lineIds.length} of {po.lines.length} items</span>}
                    {canEdit && (
                      <Button size="sm" variant="outline" className="h-7 px-3 text-xs" onClick={() => setTracking(s)}>
                        Update
                      </Button>
                    )}
                    {s.note && <p className="basis-full text-xs text-muted-foreground">{s.note}</p>}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="grid gap-2">
            <h3 className="text-sm font-semibold">Items</h3>
            {po.lines.length === 0 ? (
              <p className="text-sm text-muted-foreground">No items on this PO.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Part</TableHead>
                    <TableHead className="hidden sm:table-cell">Description</TableHead>
                    <TableHead className="hidden sm:table-cell">Room</TableHead>
                    <TableHead className="text-right">Received</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {po.lines.map((l) => (
                    <TableRow key={l.id}>
                      <TableCell className="max-w-40">
                        <div className="truncate font-mono text-xs">{l.partNumber || '-'}</div>
                        <div className="truncate text-xs text-muted-foreground sm:hidden">{l.description}</div>
                      </TableCell>
                      <TableCell className="hidden max-w-xs truncate text-xs text-muted-foreground sm:table-cell">{l.description}</TableCell>
                      <TableCell className="hidden max-w-28 truncate text-xs sm:table-cell">{l.room}</TableCell>
                      <TableCell className="text-right text-xs tabular-nums">
                        {canEdit ? <ReceivedInput key={`${l.id}-${l.receivedQty}`} lineId={l.id} received={l.receivedQty} qty={l.qty} /> : <ReceivedText received={l.receivedQty} qty={l.qty} />}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </section>

          {canEdit && (
            <div className="flex flex-wrap justify-between gap-2 border-t pt-4">
              <Button variant="ghost" className="text-div-red" onClick={remove} disabled={del.isPending}>
                <Trash2 /> {confirmDelete ? `Delete ${po.number} and its tracking` : 'Delete PO'}
              </Button>
              <Button variant="outline" onClick={() => setEditing(true)}>
                <Pencil /> Edit PO
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
      {editing && <PoFormDialog projectId={po.projectId} po={po} open={editing} onOpenChange={setEditing} />}
      {tracking && (
        <TrackingDialog po={po} shipment={tracking === 'new' ? undefined : tracking} open={!!tracking} onOpenChange={(o) => !o && setTracking(null)} />
      )}
    </>
  )
}

function ReceivedText({ received, qty }: { received: number; qty: number }) {
  return (
    <>
      <span className={cn(received === qty && qty > 0 && 'font-semibold text-[#00776f] dark:text-div-capri')}>{received}</span>
      <span className="text-muted-foreground"> / {qty}</span>
    </>
  )
}

/** Received count typed in on site, saved when the field loses focus. */
function ReceivedInput({ lineId, received, qty }: { lineId: string; received: number; qty: number }) {
  const [value, setValue] = useState(String(received))
  const set = useSetReceivedQty()
  function commit() {
    const n = Number(value)
    if (value === String(received)) return
    if (!Number.isInteger(n) || n < 0 || n > qty) {
      setValue(String(received))
      return toast.error(`Received must be 0 to ${qty}.`)
    }
    set.mutate({ lineId, qty: n }, { onError: (e) => toast.error(e.message) })
  }
  return (
    <span className="inline-flex items-center gap-1">
      <Input
        aria-label="Received"
        inputMode="numeric"
        value={value}
        onChange={(e) => setValue(e.target.value.replace(/[^0-9]/g, ''))}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
        className={cn('h-7 w-14 px-2 text-right text-xs tabular-nums', received === qty && qty > 0 && 'font-semibold text-[#00776f] dark:text-div-capri')}
      />
      <span className="text-muted-foreground">/ {qty}</span>
    </span>
  )
}
