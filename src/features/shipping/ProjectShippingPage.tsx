import { useEffect } from 'react'
import { Link, useLocation } from 'react-router'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { isArrived, type PurchaseOrderView, type RoomReceipt } from '@/data/api'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { D365SyncButton, FromD365 } from '@/features/equipment/components'
import { useD365Header } from '@/features/equipment/hooks'
import { LateBadge, ReceivedMeter, ShipmentStatusBadge, StatTile, TrackingCell } from './components'
import { usePurchaseOrders, useRoomReceipts } from './hooks'
import { ReceiveButton } from './ReceiveDialog'
import { useProjectId } from '@/features/projects/ProjectRefRoute'

export function ProjectShippingPage() {
  const projectId = useProjectId() ?? ''
  const { data: pos, isLoading } = usePurchaseOrders(projectId)
  const { data: rooms = [] } = useRoomReceipts(projectId)
  const { data: header } = useD365Header(projectId)
  const { hash } = useLocation()
  // Equipment links here as #PO-4501: bring that PO into view once it renders
  useEffect(() => {
    if (pos && hash) document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView?.({ block: 'start' })
  }, [pos, hash])

  if (isLoading || !pos) return <Skeleton className="h-64 rounded-3xl" />
  if (pos.length === 0)
    return (
      <Empty className="rounded-3xl border border-dashed">
        <EmptyHeader>
          <EmptyTitle>No purchase orders yet</EmptyTitle>
          <EmptyDescription>POs show up here once procurement places them in D365 and they land on the Items Required.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )

  const shipments = pos.flatMap((p) => p.shipments)
  const late = pos.filter((p) => p.lateness.late).length
  const moving = shipments.filter((s) => s.status === 'Shipped' || s.status === 'In Transit').length
  const ordered = pos.reduce((n, p) => n + p.orderedQty, 0)
  const received = pos.reduce((n, p) => n + p.receivedQty, 0)

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <FromD365 />
        <p className="min-w-0 flex-1 text-sm text-muted-foreground">
          POs are built from the D365 Items Required. Tracking from forwarded emails and receiving on site are kept.
        </p>
        <D365SyncButton projectId={projectId} lastSyncedAt={header?.lastSyncedAt ?? null} />
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile label="Purchase orders" value={pos.length} />
        <StatTile label="Late or delayed" value={late} tone="red" hint={late ? 'Will miss needed by' : 'All on track'} />
        <StatTile label="In transit" value={moving} tone="blue" />
        <StatTile label="Items received" value={received} hint={`of ${ordered} ordered`} />
      </div>

      <Tabs defaultValue="po">
        <TabsList>
          <TabsTrigger value="po">By PO</TabsTrigger>
          <TabsTrigger value="room">By rack and room</TabsTrigger>
        </TabsList>
        <TabsContent value="po" className="mt-4 space-y-4">
          {pos.map((po) => (
            <PoCard key={po.id} po={po} />
          ))}
        </TabsContent>
        <TabsContent value="room" className="mt-4">
          <div className="grid gap-4 lg:grid-cols-2">
            {rooms.map((r) => (
              <RoomCard key={r.room} room={r} />
            ))}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  )
}

export function PoCard({ po }: { po: PurchaseOrderView }) {
  return (
    <Card id={po.number} className={cn('scroll-mt-20 gap-4 rounded-3xl', po.lateness.late && 'border-div-red/50')}>
      <CardHeader className="gap-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <CardTitle className="font-display text-base">{po.number}</CardTitle>
          <span className="text-sm text-muted-foreground">{po.vendor}</span>
          <LateBadge lateness={po.lateness} />
          <ReceivedMeter received={po.receivedQty} ordered={po.orderedQty} className="ml-auto" />
          <Link to={`../equipment?po=${encodeURIComponent(po.number)}`} relative="path" className="text-xs font-medium text-div-blue-deep hover:underline dark:text-div-blue">
            IR lines
          </Link>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span>Ordered {formatDate(po.orderedAt)}</span>
          <span className={cn(po.lateness.late && 'font-semibold text-div-red')}>Needed by {formatDate(po.neededBy)}</span>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          {po.shipments.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-muted/50 px-3 py-2">
              <ShipmentStatusBadge status={s.status} />
              <TrackingCell shipment={s} />
              <span className={cn('ml-auto text-xs tabular-nums', s.lateness.late ? 'font-semibold text-div-red' : 'text-muted-foreground')}>
                {s.deliveredDate ? `Delivered ${formatDate(s.deliveredDate)}` : s.eta ? `ETA ${formatDate(s.eta)}` : 'No ETA'}
              </span>
              {s.status !== 'Ordered' && s.status !== 'Received' && <ReceiveButton shipmentId={s.id} />}
            </div>
          ))}
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Part</TableHead>
              <TableHead className="hidden sm:table-cell">Description</TableHead>
              <TableHead className="hidden md:table-cell">IR line</TableHead>
              <TableHead>Room</TableHead>
              <TableHead className="text-right">Received</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {po.lines.map((l) => (
              <TableRow key={l.id}>
                <TableCell className="font-mono text-xs">{l.partNumber}</TableCell>
                <TableCell className="hidden max-w-xs truncate text-xs text-muted-foreground sm:table-cell">{l.description}</TableCell>
                <TableCell className="hidden text-xs tabular-nums md:table-cell">
                  {l.irLineNumber ? (
                    <span className="text-muted-foreground">{l.irLineNumber}</span>
                  ) : po.fromIr ? (
                    <span className="rounded-md bg-div-orange/15 px-1.5 py-0.5 font-semibold text-[#a35a00] dark:text-div-orange" title="On the hub PO but not on the D365 Items Required">
                      Not on IR
                    </span>
                  ) : null}
                </TableCell>
                <TableCell className="max-w-28 truncate text-xs">{l.room}</TableCell>
                <TableCell className="text-right text-xs tabular-nums">
                  <span className={cn(l.receivedQty === l.qty && 'font-semibold text-[#00776f] dark:text-div-capri')}>{l.receivedQty}</span>
                  <span className="text-muted-foreground"> / {l.qty}</span>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}

function RoomCard({ room }: { room: RoomReceipt }) {
  const done = room.receivedQty === room.orderedQty
  return (
    <Card className="gap-3 rounded-3xl">
      <CardHeader>
        <div className="flex flex-wrap items-center gap-3">
          <CardTitle className="font-display text-base">{room.room}</CardTitle>
          {room.lateLines > 0 && <span className="rounded-full bg-div-red/15 px-2.5 py-0.5 text-xs font-semibold text-div-red">{room.lateLines} late</span>}
          {done && <span className="rounded-full bg-div-capri/15 px-2.5 py-0.5 text-xs font-semibold text-[#00776f] dark:text-div-capri">All here</span>}
          <ReceivedMeter received={room.receivedQty} ordered={room.orderedQty} className="ml-auto" />
        </div>
      </CardHeader>
      <CardContent className="divide-y">
        {room.lines.map((l) => (
          <div key={l.id} className="flex items-center gap-3 py-2">
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{l.description}</div>
              <div className="text-xs text-muted-foreground">
                <span className="font-mono">{l.partNumber}</span> · {l.poNumber} · qty {l.qty}
              </div>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center">
              {l.late && l.status && !isArrived(l.status) && <span className="rounded-full bg-div-red px-2 py-0.5 text-xs font-semibold text-white">Late</span>}
              {l.status && <ShipmentStatusBadge status={l.status} />}
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}
