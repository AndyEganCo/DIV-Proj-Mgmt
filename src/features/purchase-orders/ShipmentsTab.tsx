import { Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { useProjectId } from '@/features/projects/ProjectRefRoute'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { isArrived, type PurchaseOrderView, type ShipmentView } from '@/data/api'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { useCanEditProject } from '@/features/issue-form/hooks'
import { ViewOnlyNote } from '@/features/issues/ViewOnlyNote'
import { LateBadge, ShipmentStatusBadge, StatTile } from '@/features/shipping/components'
import { featureOn } from '@/app/features'
import { useProject } from '@/features/projects/hooks'
import { TrackingLink } from './components'
import { ProjectEmails } from './ProjectEmails'
import { usePurchaseOrders, useShipmentsWithoutPo } from './hooks'
import { TrackingDialog } from './TrackingDialog'

type View = 'open' | 'arrived' | 'all'
const VIEWS: { key: View; label: string }[] = [
  { key: 'open', label: 'On the way' },
  { key: 'arrived', label: 'Arrived' },
  { key: 'all', label: 'All' },
]

interface Row {
  shipment: ShipmentView
  /** Null for tracking on the project with no PO */
  po: PurchaseOrderView | null
}

/** /projects/:projectId/shipping on real data: every tracking number on the project, on a PO or not. */
export function ShipmentsTab() {
  const projectId = useProjectId() ?? ''
  const { data: pos, isLoading } = usePurchaseOrders(projectId)
  const { data: loose } = useShipmentsWithoutPo(projectId)
  const { data: canEdit = false } = useCanEditProject(projectId)
  const { data: project } = useProject(projectId)
  const [view, setView] = useState<View>('open')
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<Row | null>(null)

  const rows = useMemo<Row[]>(
    () =>
      [...(pos ?? []).flatMap((po) => po.shipments.map((shipment) => ({ shipment, po }))), ...(loose ?? []).map((shipment) => ({ shipment, po: null }))]
        .sort(
          (a, b) =>
            Number(b.shipment.lateness.late) - Number(a.shipment.lateness.late) ||
            (a.shipment.deliveredDate ?? a.shipment.eta ?? '9999').localeCompare(b.shipment.deliveredDate ?? b.shipment.eta ?? '9999'),
        ),
    [pos, loose],
  )

  if (isLoading || !pos) return <Skeleton className="h-64 rounded-xl" />
  const open = rows.filter((r) => !isArrived(r.shipment.status))
  const shown = view === 'open' ? open : view === 'arrived' ? rows.filter((r) => isArrived(r.shipment.status)) : rows
  const late = open.filter((r) => r.shipment.lateness.late).length
  const waiting = pos.filter((p) => p.status !== 'Canceled' && p.status !== 'Received' && p.shipments.length === 0 && p.receivedQty < p.orderedQty).length
  const toCheckIn = rows.filter((r) => r.shipment.status === 'Delivered').length

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-xl font-bold text-div-navy dark:text-white">Shipping</h2>
          <p className="mt-1 text-sm text-muted-foreground">Every tracking number on this project. Open one on the carrier's site to see where it is.</p>
        </div>
        {canEdit && (
          <Button onClick={() => setAdding(true)}>
            <Plus /> Add tracking
          </Button>
        )}
      </div>
      {!canEdit && <ViewOnlyNote />}

      {pos.length === 0 && rows.length === 0 ? (
        <Card className="p-8 text-center text-sm text-muted-foreground">
          No tracking yet. Add tracking here as things ship, or add POs on the{' '}
          <Link to="../purchase-orders" relative="path" className="font-medium text-div-blue-deep hover:underline dark:text-div-blue">
            Purchase orders
          </Link>{' '}
          tab first.
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatTile label="On the way" value={open.length} tone="blue" />
            <StatTile label="Late or delayed" value={late} tone="red" hint={late ? 'Will miss needed by' : 'All on track'} />
            <StatTile label="Delivered, not checked in" value={toCheckIn} tone="orange" />
            <StatTile label="POs with no tracking" value={waiting} />
          </div>
          <div role="group" aria-label="Show" className="flex w-fit rounded-lg border p-0.5">
            {VIEWS.map((v) => (
              <button
                key={v.key}
                type="button"
                aria-pressed={view === v.key}
                onClick={() => setView(v.key)}
                className={cn('rounded-md px-2.5 py-1 text-xs font-medium text-muted-foreground', view === v.key && 'bg-div-blue/10 text-div-blue-deep dark:text-div-blue')}
              >
                {v.label}
              </button>
            ))}
          </div>
          {shown.length === 0 ? (
            <Card className="p-8 text-center text-sm text-muted-foreground">
              {view === 'open' ? 'Nothing on the way right now.' : view === 'arrived' ? 'Nothing has arrived yet.' : 'No tracking numbers yet.'}
            </Card>
          ) : (
            <Card className="gap-0 py-0">
              <ul className="divide-y">
                {shown.map(({ shipment: s, po }) => (
                  <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                    <ShipmentStatusBadge status={s.status} className="w-24 justify-center" />
                    <TrackingLink shipment={s} className="w-44 max-w-full" />
                    <div className="min-w-0 flex-1">
                      {po ? (
                        <>
                          <Link to={`../purchase-orders?po=${encodeURIComponent(po.id)}`} relative="path" className="text-sm font-semibold text-div-navy hover:underline dark:text-white">
                            {po.number}
                          </Link>
                          <div className="truncate text-xs text-muted-foreground">
                            {po.vendor}
                            {s.lineIds.length > 0 ? `, ${s.lineIds.length} of ${po.lines.length} items` : po.lines.length ? `, ${po.lines.length} items` : ''}
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="text-sm font-semibold text-muted-foreground">No PO</div>
                          {s.note && <div className="truncate text-xs text-muted-foreground">{s.note}</div>}
                        </>
                      )}
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <span className={cn('text-xs tabular-nums', s.lateness.late ? 'font-semibold text-div-red' : 'text-muted-foreground')}>
                        {s.deliveredDate ? `Delivered ${formatDate(s.deliveredDate)}` : s.eta ? `ETA ${formatDate(s.eta)}` : 'No ETA'}
                      </span>
                      <LateBadge lateness={s.lateness} />
                    </div>
                    {canEdit && (
                      <Button size="sm" variant="outline" className="h-7 px-3 text-xs" onClick={() => setEditing({ shipment: s, po })}>
                        Update
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}

      {featureOn('emailIntake') && <ProjectEmails projectId={projectId} projectNumber={project?.code ?? 'the project number'} pos={pos} canEdit={canEdit} />}

      {adding && <TrackingDialog pos={pos.filter((p) => p.status !== 'Canceled')} projectId={projectId} open={adding} onOpenChange={setAdding} />}
      {editing && (
        <TrackingDialog
          po={editing.po ?? undefined}
          pos={editing.po ? undefined : pos.filter((p) => p.status !== 'Canceled')}
          shipment={editing.shipment}
          open
          onOpenChange={(o) => !o && setEditing(null)}
        />
      )}
    </div>
  )
}
