import { AlertTriangle, CheckCircle2, Minus, PackageCheck, Plus, X } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { issueNumber, type NewAttachment, type ReceiveResult, type ReceivingLine, type ReceivingProblem } from '@/data/api'
import type { Issue } from '@/data/types'
import { PhotoInput } from '@/features/issue-photos/PhotoInput'
import { cn } from '@/lib/utils'
import { useLogReceivingIssue, useReceiveShipment, useReceivingSheet } from './hooks'
import { projectRefOf } from '@/lib/projectRef'

type Counts = Record<string, { qty: number; damaged: number }>

/** Receive button plus the check in dialog. Built for a phone in a loading dock. */
export function ReceiveButton({ shipmentId, className }: { shipmentId: string; className?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button size="sm" variant="outline" className={cn('h-7 shrink-0 px-3 text-xs', className)} onClick={() => setOpen(true)}>
        <PackageCheck className="size-3.5" /> Receive
      </Button>
      {open && <ReceiveDialog shipmentId={shipmentId} open={open} onOpenChange={setOpen} />}
    </>
  )
}

export function ReceiveDialog({ shipmentId, open, onOpenChange }: { shipmentId: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { data: sheet, isLoading } = useReceivingSheet(shipmentId, open)
  const receive = useReceiveShipment()
  const [counts, setCounts] = useState<Counts>({})
  const [slip, setSlip] = useState<NewAttachment | null>(null)
  const [result, setResult] = useState<ReceiveResult | null>(null)

  const open_ = sheet?.lines.filter((l) => l.remaining > 0) ?? []
  // Each line starts at what is still to come, so a clean delivery is one tap
  const countFor = (l: ReceivingLine) => counts[l.id] ?? { qty: l.remaining, damaged: 0 }
  const set = (l: ReceivingLine, patch: Partial<Counts[string]>) => setCounts((c) => ({ ...c, [l.id]: { ...countFor(l), ...patch } }))

  const save = () =>
    receive.mutate(
      { shipmentId, input: { lines: open_.map((l) => ({ lineId: l.id, ...countFor(l) })), packingSlip: slip } },
      {
        onSuccess: (r) => {
          setResult(r)
          toast.success(
            r.problems.length
              ? `Checked in ${r.received}, ${r.problems.length === 1 ? '1 problem' : `${r.problems.length} problems`}`
              : `Checked in ${r.received}, all here`,
          )
        },
        onError: (e) => toast.error(e.message),
      },
    )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display">{sheet ? `Receive ${sheet.poNumber}` : 'Receive'}</DialogTitle>
          <DialogDescription>
            {sheet ? `${sheet.vendor} for ${sheet.projectCode} ${sheet.projectName}. Count against the packing slip.` : 'Loading the packing list'}
          </DialogDescription>
        </DialogHeader>

        {isLoading && <Skeleton className="h-48 rounded-2xl" />}

        {sheet && !result && (
          <div className="space-y-4">
            {open_.length === 0 && <p className="text-sm text-muted-foreground">Everything on this shipment is already checked in.</p>}
            <ul className="space-y-3">
              {open_.map((l) => (
                <LineCounter key={l.id} line={l} value={countFor(l)} onChange={(p) => set(l, p)} />
              ))}
            </ul>
            <div className="space-y-2 rounded-2xl border border-dashed p-3">
              <div className="text-sm font-medium">Packing slip</div>
              {slip ? (
                <div className="flex items-center gap-3">
                  <img src={slip.url} alt="Packing slip" className="size-16 rounded-xl object-cover" />
                  <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{slip.name}</span>
                  <Button size="icon" variant="ghost" aria-label="Remove packing slip" onClick={() => setSlip(null)}>
                    <X />
                  </Button>
                </div>
              ) : (
                <PhotoInput size="sm" onPhotos={(p) => setSlip({ ...p[0], name: 'Packing slip' })} />
              )}
            </div>
          </div>
        )}

        {sheet && result && <ReceiptOutcome result={result} projectId={sheet.projectId} shipmentId={shipmentId} />}

        <DialogFooter>
          {!result ? (
            <Button onClick={save} disabled={!sheet || open_.length === 0 || receive.isPending}>
              {receive.isPending ? 'Saving' : 'Save receipt'}
            </Button>
          ) : (
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Done
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function LineCounter({
  line,
  value,
  onChange,
}: {
  line: ReceivingLine
  value: { qty: number; damaged: number }
  onChange: (v: Partial<{ qty: number; damaged: number }>) => void
}) {
  const short = line.remaining - value.qty - value.damaged
  return (
    <li className="rounded-2xl border p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-medium">{line.description}</div>
          <div className="text-xs text-muted-foreground">
            <span className="font-mono">{line.partNumber}</span> · {line.room}
          </div>
        </div>
        <div className="shrink-0 text-right text-xs text-muted-foreground tabular-nums">
          {line.remaining} {line.receivedQty ? `of ${line.qty} left` : 'expected'}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2">
        <Stepper label="Good" value={value.qty} max={line.remaining - value.damaged} onChange={(qty) => onChange({ qty })} />
        <Stepper label="Damaged" value={value.damaged} max={line.remaining - value.qty} onChange={(damaged) => onChange({ damaged })} tone="red" />
        {short > 0 && (
          <span className="rounded-full bg-div-orange/15 px-2.5 py-0.5 text-xs font-semibold text-[#a35a00] dark:text-div-orange">{short} short</span>
        )}
      </div>
    </li>
  )
}

function Stepper({ label, value, max, onChange, tone }: { label: string; value: number; max: number; onChange: (n: number) => void; tone?: 'red' }) {
  return (
    <div className="flex items-center gap-2" role="group" aria-label={label}>
      <span className="w-16 text-xs text-muted-foreground">{label}</span>
      <Button
        type="button"
        size="icon"
        variant="outline"
        className="size-8"
        aria-label={`Less ${label.toLowerCase()}`}
        disabled={value <= 0}
        onClick={() => onChange(value - 1)}
      >
        <Minus />
      </Button>
      <span className={cn('w-6 text-center text-sm font-semibold tabular-nums', tone === 'red' && value > 0 && 'text-div-red')} aria-live="polite">
        {value}
      </span>
      <Button
        type="button"
        size="icon"
        variant="outline"
        className="size-8"
        aria-label={`More ${label.toLowerCase()}`}
        disabled={value >= max}
        onClick={() => onChange(value + 1)}
      >
        <Plus />
      </Button>
    </div>
  )
}

function ReceiptOutcome({ result, projectId, shipmentId }: { result: ReceiveResult; projectId: string; shipmentId: string }) {
  const clean = result.problems.length === 0
  return (
    <div className="space-y-4">
      <div className={cn('flex gap-3 rounded-2xl p-4', clean ? 'bg-div-capri/10' : 'bg-div-orange/10')}>
        {clean ? (
          <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-[#00776f] dark:text-div-capri" />
        ) : (
          <AlertTriangle className="mt-0.5 size-5 shrink-0 text-[#a35a00] dark:text-div-orange" />
        )}
        <div>
          <div className="font-semibold">
            {result.received} {result.received === 1 ? 'item' : 'items'} checked in
          </div>
          <p className="text-sm text-muted-foreground">
            {clean
              ? 'Everything on the packing slip is here. The shipment is marked received.'
              : 'Log each problem so the PM can chase the vendor today.'}
          </p>
        </div>
      </div>
      {!clean && (
        <ul className="space-y-2">
          {result.problems.map((p) => (
            <ProblemRow key={`${p.lineId}-${p.kind}`} problem={p} projectId={projectId} shipmentId={shipmentId} receiptId={result.receipt.id} />
          ))}
        </ul>
      )}
    </div>
  )
}

function ProblemRow({
  problem,
  projectId,
  shipmentId,
  receiptId,
}: {
  problem: ReceivingProblem
  projectId: string
  shipmentId: string
  receiptId: string
}) {
  const log = useLogReceivingIssue()
  const [issue, setIssue] = useState<Issue | null>(null)
  const damage = problem.kind === 'damage'
  return (
    <li className="flex flex-col gap-3 rounded-2xl border p-3 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span
          className={cn(
            'shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold',
            damage ? 'bg-div-red/15 text-div-red' : 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange',
          )}
        >
          {problem.qty} {damage ? 'damaged' : 'short'}
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium">{problem.description}</div>
          <div className="font-mono text-xs text-muted-foreground">{problem.partNumber}</div>
        </div>
      </div>
      {issue ? (
        <Link to={`/projects/${projectRefOf(projectId)}/issues/${issue.id}`} className="text-sm font-medium text-link hover:underline">
          {issueNumber(issue.seq)} logged
        </Link>
      ) : (
        <Button
          size="sm"
          variant="outline"
          className="w-full sm:w-auto"
          disabled={log.isPending}
          onClick={() =>
            log.mutate(
              { shipmentId, receiptId, problem },
              {
                onSuccess: (i) => {
                  setIssue(i)
                  toast.success(`${issueNumber(i.seq)} logged and assigned to the PM`)
                },
                onError: (e) => toast.error(e.message),
              },
            )
          }
        >
          Log {damage ? 'damage' : 'shortage'} issue
        </Button>
      )}
    </li>
  )
}
