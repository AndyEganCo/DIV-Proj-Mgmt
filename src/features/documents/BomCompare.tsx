import { ArrowRight } from 'lucide-react'
import { useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { NativeSelect } from '@/components/ui/native-select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { BomChange, BomDiff } from '@/data/api'
import type { DocumentRevision } from '@/data/types'
import { cn } from '@/lib/utils'
import { useBomCompare } from './hooks'

const CHANGE: Record<BomChange, { label: string; className: string }> = {
  added: { label: 'Added', className: 'bg-div-capri/15 text-[#00776f] dark:text-div-capri' },
  removed: { label: 'Removed', className: 'bg-div-red/15 text-div-red' },
  qty: { label: 'Qty changed', className: 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange' },
  same: { label: 'No change', className: 'bg-muted text-muted-foreground' },
}

const signed = (n: number) => (n > 0 ? `+${n}` : String(n))

function Total({ label, value, className }: { label: string; value: string | number; className?: string }) {
  return (
    <div className="rounded-xl bg-muted/60 px-3 py-2">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn('font-display text-lg font-bold tabular-nums', className)}>{value}</div>
    </div>
  )
}

export function BomCompare({ revisions, currentId }: { revisions: DocumentRevision[]; currentId?: string }) {
  // revisions arrive newest first
  const boms = revisions.filter((r) => r.bomLines)
  const [toId, setToId] = useState(currentId ?? boms[0]?.id)
  const [fromId, setFromId] = useState(boms.find((r) => r.id !== (currentId ?? boms[0]?.id))?.id)
  const [showAll, setShowAll] = useState(false)
  const { data: diff, isLoading, error } = useBomCompare(fromId, toId)


  return (
    <Card id="bom-compare" className="scroll-mt-6 gap-4 rounded-2xl py-5">
      <CardHeader className="px-5">
        <CardTitle className="font-display">BOM compare</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 px-5">
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label htmlFor="bom-from" className="text-xs text-muted-foreground">
              From
            </Label>
            <NativeSelect id="bom-from" value={fromId} onChange={(e) => setFromId(e.target.value)}>
              {boms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </NativeSelect>
          </div>
          <ArrowRight className="mb-2.5 size-4 text-muted-foreground" />
          <div className="space-y-1">
            <Label htmlFor="bom-to" className="text-xs text-muted-foreground">
              To
            </Label>
            <NativeSelect id="bom-to" value={toId} onChange={(e) => setToId(e.target.value)}>
              {boms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="mb-2 ml-auto flex items-center gap-2">
            <Switch id="bom-all" checked={showAll} onCheckedChange={setShowAll} />
            <Label htmlFor="bom-all" className="text-sm">
              Show unchanged lines
            </Label>
          </div>
        </div>

        {error && <p className="text-sm text-div-red">{(error as Error).message}</p>}
        {isLoading && <Skeleton className="h-40 rounded-xl" />}
        {diff && <BomDiffView diff={diff} fromLabel={diff.from.label} toLabel={diff.to.label} showAll={showAll} same={fromId === toId} />}
      </CardContent>
    </Card>
  )
}

/** Totals and the line by line table for a BOM diff. Used by the compare card and the issue revision preview. */
export function BomDiffView({ diff, fromLabel, toLabel, showAll = false, same = false }: { diff: BomDiff; fromLabel: string; toLabel: string; showAll?: boolean; same?: boolean }) {
  const rows = diff.rows.filter((r) => showAll || r.change !== 'same')
  return (
    <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Total label="Lines added" value={diff.totals.added} className={diff.totals.added ? 'text-[#00776f] dark:text-div-capri' : undefined} />
        <Total label="Lines removed" value={diff.totals.removed} className={diff.totals.removed ? 'text-div-red' : undefined} />
        <Total label="Qty changed" value={diff.totals.changed} className={diff.totals.changed ? 'text-[#a35a00] dark:text-div-orange' : undefined} />
        <Total label="Total qty" value={`${diff.totals.qtyFrom} to ${diff.totals.qtyTo}`} />
      </div>
      {same ? (
        <p className="text-sm text-muted-foreground">Pick two different revisions to see what changed.</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No line changes between {fromLabel} and {toLabel}.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="hidden sm:table-cell">Change</TableHead>
              <TableHead>Part</TableHead>
              <TableHead className="hidden md:table-cell">Room</TableHead>
              <TableHead className="text-right">{fromLabel}</TableHead>
              <TableHead className="text-right">{toLabel}</TableHead>
              <TableHead className="text-right">Net</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.key} className={cn(r.change === 'removed' && 'text-muted-foreground')}>
                <TableCell className="hidden sm:table-cell">
                  <span className={cn('inline-flex rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap', CHANGE[r.change].className)}>{CHANGE[r.change].label}</span>
                </TableCell>
                <TableCell>
                  <div className={cn('font-mono text-xs', r.change === 'removed' && 'line-through')}>{r.partNumber}</div>
                  <div className="max-w-32 truncate text-xs text-muted-foreground sm:max-w-56">
                    {[r.manufacturer, r.description].filter(Boolean).join(', ')}
                  </div>
                  <div className="text-xs text-muted-foreground md:hidden">{r.room}</div>
                  <span className={cn('mt-1 inline-flex rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap sm:hidden', CHANGE[r.change].className)}>{CHANGE[r.change].label}</span>
                </TableCell>
                <TableCell className="hidden text-xs md:table-cell">{r.room}</TableCell>
                <TableCell className="text-right tabular-nums">{r.change === 'added' ? '' : r.qtyFrom}</TableCell>
                <TableCell className="text-right tabular-nums">{r.change === 'removed' ? '' : r.qtyTo}</TableCell>
                <TableCell className="text-right font-semibold tabular-nums">{r.delta === 0 ? '' : signed(r.delta)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  )
}
