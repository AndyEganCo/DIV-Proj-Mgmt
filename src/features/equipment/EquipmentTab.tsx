import { AlertTriangle, ExternalLink, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { EQUIPMENT_STATES, type ItemRequirementRow, type ItemsRequiredView } from '@/data/api'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { D365SyncButton, EquipmentStateBadge, FromD365, money } from './components'
import { ItemSheet } from './ItemSheet'
import { ToldVsSoldCard } from './ToldVsSoldCard'
import { useItemsRequired } from './hooks'
import { useProjectId } from '@/features/projects/ProjectRefRoute'

type Filter = 'all' | (typeof EQUIPMENT_STATES)[number] | 'late' | 'other'

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  ...EQUIPMENT_STATES.map((s) => ({ key: s as Filter, label: s })),
  { key: 'late', label: 'Late' },
  { key: 'other', label: 'TBD and OFE' },
]

function matchesFilter(l: ItemRequirementRow, f: Filter) {
  if (f === 'all') return true
  if (f === 'late') return l.late
  if (f === 'other') return l.fulfilment === 'TBD' || l.fulfilment === 'OFE'
  return l.fulfilment === f
}

/**
 * The project's equipment, read from the D365 Items Required (IR). Every line
 * of gear is here, ready to order or not, with its PO, tracking and late flag.
 */
export function EquipmentTab() {
  const projectId = useProjectId()
  const { data, isLoading } = useItemsRequired(projectId)
  const [params, setParams] = useSearchParams()
  const filter = (params.get('state') as Filter) || 'all'
  const po = params.get('po')
  const [q, setQ] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)

  const lines = useMemo(() => {
    if (!data) return []
    const needle = q.trim().toLowerCase()
    return data.lines.filter(
      (l) =>
        matchesFilter(l, filter) &&
        (!po || l.poNumber === po) &&
        (!needle || [l.partNumber, l.manufacturer, l.description, l.task, l.poNumber ?? '', l.itemNumber].some((s) => s.toLowerCase().includes(needle))),
    )
  }, [data, filter, po, q])

  if (isLoading || !data) return <Skeleton className="h-64 rounded-xl" />
  if (data.lines.length === 0)
    return (
      <Empty className="rounded-xl border border-dashed">
        <EmptyHeader>
          <EmptyTitle>No Items Required yet</EmptyTitle>
          <EmptyDescription>Equipment shows up here once the IR is built in D365.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )

  const setFilter = (f: Filter) => {
    const next = new URLSearchParams(params)
    if (f === 'all') next.delete('state')
    else next.set('state', f)
    setParams(next, { replace: true })
  }
  const clearPo = () => {
    const next = new URLSearchParams(params)
    next.delete('po')
    setParams(next, { replace: true })
  }
  const open = data.lines.find((l) => l.id === openId) ?? null

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <FromD365 />
          <span>Items Required, {data.lines.length} lines</span>
        </div>
        <D365SyncButton projectId={data.projectId} lastSyncedAt={data.lastSyncedAt} />
      </div>

      <Pipeline data={data} active={filter} onPick={setFilter} />

      <ToldVsSoldCard projectId={data.projectId} />

      <Card className="min-w-0 gap-3 py-4">
        <CardHeader className="min-w-0 px-4">
          <div className="flex flex-wrap items-center gap-3">
            <CardTitle className="font-display text-base">Equipment</CardTitle>
            <span className="text-xs text-muted-foreground">
              Sell {money(data.totals.price)} · cost {money(data.totals.cost)} · margin {data.totals.margin}%
            </span>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-2 pt-1">
            <div className="flex w-full min-w-0 overflow-x-auto rounded-lg border p-0.5 sm:w-auto" role="tablist" aria-label="Equipment status">
              {FILTERS.map((f) => (
                <button
                  key={f.key}
                  role="tab"
                  aria-selected={filter === f.key}
                  onClick={() => setFilter(f.key)}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap',
                    filter === f.key ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="relative ml-auto w-full sm:w-56">
              <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" aria-hidden />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Part, maker or PO" aria-label="Search equipment" className="h-9 pl-8" />
            </div>
          </div>
          {po && (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-muted-foreground">Showing lines on {po}</span>
              <button className="font-medium text-div-blue-deep hover:underline dark:text-div-blue" onClick={clearPo}>
                Show all POs
              </button>
            </div>
          )}
        </CardHeader>
        <CardContent className="px-0">
          {lines.length === 0 ? (
            <p className="px-4 py-6 text-sm text-muted-foreground">No lines match.</p>
          ) : (
            <>
              <DesktopTable lines={lines} onOpen={setOpenId} />
              <MobileList lines={lines} onOpen={setOpenId} />
            </>
          )}
        </CardContent>
      </Card>

      <ItemSheet line={open} onClose={() => setOpenId(null)} />
    </div>
  )
}

/** Not ready to received, as one row of counts. Each count filters the list. */
function Pipeline({ data, active, onPick }: { data: ItemsRequiredView; active: Filter; onPick: (f: Filter) => void }) {
  const inFlow = EQUIPMENT_STATES.reduce((n, s) => n + data.counts[s], 0)
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6" aria-label="Equipment by status">
      {EQUIPMENT_STATES.map((s) => (
        <button
          key={s}
          onClick={() => onPick(active === s ? 'all' : s)}
          aria-pressed={active === s}
          className={cn('rounded-xl border bg-card p-3 text-left hover:border-div-blue/50', active === s && 'border-div-blue ring-1 ring-div-blue')}
        >
          <div className="text-xs font-medium text-muted-foreground">{s}</div>
          <div className="font-display mt-0.5 text-2xl font-bold text-div-navy tabular-nums dark:text-white">{data.counts[s]}</div>
          <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div
              className={cn('h-full rounded-full', s === 'Received' ? 'bg-div-capri' : s === 'Ready to order' ? 'bg-div-orange' : 'bg-div-blue')}
              style={{ width: `${inFlow ? Math.round((data.counts[s] / inFlow) * 100) : 0}%` }}
            />
          </div>
        </button>
      ))}
      <button
        onClick={() => onPick(active === 'late' ? 'all' : 'late')}
        aria-pressed={active === 'late'}
        className={cn(
          'rounded-xl border bg-card p-3 text-left hover:border-div-red/50',
          data.late > 0 && 'border-div-red/40',
          active === 'late' && 'border-div-red ring-1 ring-div-red',
        )}
      >
        <div className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
          {data.late > 0 && <AlertTriangle className="size-3.5 text-div-red" aria-hidden />} Late
        </div>
        <div className={cn('font-display mt-0.5 text-2xl font-bold tabular-nums', data.late > 0 ? 'text-div-red' : 'text-div-navy dark:text-white')}>
          {data.late}
        </div>
        <div className="mt-1 text-[11px] text-muted-foreground">{data.late ? 'Will miss needed by' : 'All on track'}</div>
      </button>
    </div>
  )
}

function PoLink({ l }: { l: ItemRequirementRow }) {
  if (!l.poNumber) return <span className="text-xs text-muted-foreground">No PO</span>
  return (
    <Link to={`../shipping#${l.poNumber}`} relative="path" className="font-mono text-xs text-div-blue-deep hover:underline dark:text-div-blue" onClick={(e) => e.stopPropagation()}>
      {l.poNumber}
    </Link>
  )
}

function Tracking({ l }: { l: ItemRequirementRow }) {
  if (l.fulfilment === 'Received') return <span className="text-xs text-muted-foreground">Received {l.poReceiptDate ? formatDate(l.poReceiptDate) : ''}</span>
  return (
    <div className="min-w-0 text-xs">
      {l.trackingNumber && l.trackingUrl ? (
        <a href={l.trackingUrl} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="inline-flex items-center gap-1 font-mono text-div-blue-deep hover:underline dark:text-div-blue">
          {l.carrier} {l.trackingNumber.slice(-8)} <ExternalLink className="size-3" aria-hidden />
        </a>
      ) : (
        l.poNumber && <span className="text-muted-foreground">No tracking yet</span>
      )}
      {l.eta && <div className={cn('tabular-nums', l.late ? 'font-semibold text-div-red' : 'text-muted-foreground')}>ETA {formatDate(l.eta)}</div>}
    </div>
  )
}

function DesktopTable({ lines, onOpen }: { lines: ItemRequirementRow[]; onOpen: (id: string) => void }) {
  return (
    <Table className="hidden md:table">
      <TableHeader>
        <TableRow>
          <TableHead className="w-12 pl-4">Line</TableHead>
          <TableHead>Item</TableHead>
          <TableHead className="hidden lg:table-cell">WBS task</TableHead>
          <TableHead className="text-right">Qty</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>PO</TableHead>
          <TableHead className="pr-4">Tracking</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {lines.map((l) => (
          <TableRow key={l.id} className="cursor-pointer" onClick={() => onOpen(l.id)}>
            <TableCell className="pl-4 font-mono text-xs text-muted-foreground">{l.lineNumber}</TableCell>
            <TableCell className="max-w-sm">
              <button className="block max-w-full text-left" onClick={() => onOpen(l.id)}>
                <span className="block truncate text-sm font-medium">
                  {l.manufacturer} <span className="font-mono">{l.partNumber}</span>
                </span>
                <span className="block truncate text-xs text-muted-foreground">{l.description}</span>
              </button>
            </TableCell>
            <TableCell className="hidden max-w-40 truncate text-xs text-muted-foreground lg:table-cell">
              {l.wbsId} {l.task}
            </TableCell>
            <TableCell className="text-right text-xs tabular-nums">
              {l.fulfilment === 'TBD' || l.fulfilment === 'OFE' ? l.qty : (
                <>
                  <span className={cn(l.receivedQty === l.qty && 'font-semibold text-[#00776f] dark:text-div-capri')}>{l.receivedQty}</span>
                  <span className="text-muted-foreground"> / {l.qty}</span>
                </>
              )}
            </TableCell>
            <TableCell>
              <div className="flex flex-wrap items-center gap-1">
                <EquipmentStateBadge state={l.fulfilment} />
                {l.late && <span className="rounded-md bg-div-red px-1.5 py-0.5 text-xs font-semibold text-white">Late</span>}
                {l.rma.open && <span className="rounded-md bg-div-orange/15 px-1.5 py-0.5 text-xs font-semibold text-[#a35a00] dark:text-div-orange">RMA</span>}
              </div>
            </TableCell>
            <TableCell>
              <PoLink l={l} />
            </TableCell>
            <TableCell className="pr-4">
              <Tracking l={l} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

function MobileList({ lines, onOpen }: { lines: ItemRequirementRow[]; onOpen: (id: string) => void }) {
  return (
    <ul className="divide-y border-t md:hidden">
      {lines.map((l) => (
        <li key={l.id}>
          <button className="flex w-full items-start gap-3 px-4 py-3 text-left" onClick={() => onOpen(l.id)}>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">
                {l.manufacturer} <span className="font-mono">{l.partNumber}</span>
              </div>
              <div className="truncate text-xs text-muted-foreground">{l.description}</div>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                <span className="tabular-nums">
                  {l.receivedQty} / {l.qty}
                </span>
                {l.poNumber && <span className="font-mono">{l.poNumber}</span>}
                {l.eta && l.fulfilment !== 'Received' && <span className={cn(l.late && 'font-semibold text-div-red')}>ETA {formatDate(l.eta)}</span>}
              </div>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              <EquipmentStateBadge state={l.fulfilment} />
              {l.late && <span className="rounded-md bg-div-red px-1.5 py-0.5 text-xs font-semibold text-white">Late</span>}
            </div>
          </button>
        </li>
      ))}
    </ul>
  )
}
