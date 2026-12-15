import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { PO_STATUSES, type PoLineInput, type PurchaseOrderInput, type PurchaseOrderView } from '@/data/api'
import type { ItemPoLineStatus } from '@/data/types'
import { todayISO } from '@/lib/dates'
import { useSavePurchaseOrder } from './hooks'

type LineDraft = Omit<PoLineInput, 'qty'> & { key: string; qty: string }

let keySeq = 0
const blankLine = (): LineDraft => ({ key: `n${++keySeq}`, partNumber: '', description: '', qty: '1', room: '' })

function draftFrom(po?: PurchaseOrderView, initial?: { number?: string; vendor?: string }) {
  return {
    number: po?.number ?? initial?.number ?? '',
    vendor: po?.vendor ?? initial?.vendor ?? '',
    status: (po?.status ?? 'Open order') as ItemPoLineStatus,
    orderedAt: po?.orderedAt ?? todayISO(),
    neededBy: po?.neededBy ?? '',
    notes: po?.notes ?? '',
    lines: po?.lines.length
      ? po.lines.map((l) => ({ key: l.id, id: l.id, partNumber: l.partNumber, description: l.description, qty: String(l.qty), room: l.room }))
      : [blankLine()],
  }
}

/** Add or change a PO by hand: number, vendor, status, dates and items. */
export function PoFormDialog({
  projectId,
  po,
  initial,
  open,
  onOpenChange,
  onSaved,
}: {
  projectId: string
  po?: PurchaseOrderView
  /** Values to start a new PO with, such as the number and vendor found in a forwarded email */
  initial?: { number?: string; vendor?: string }
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved?: (id: string) => void
}) {
  const [draft, setDraft] = useState(() => draftFrom(po, initial))
  const [error, setError] = useState('')
  const save = useSavePurchaseOrder()
  const set = <K extends keyof typeof draft>(k: K, v: (typeof draft)[K]) => setDraft((d) => ({ ...d, [k]: v }))
  const setLine = (key: string, patch: Partial<LineDraft>) => setDraft((d) => ({ ...d, lines: d.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }))

  function reset(next: boolean) {
    if (next) {
      setDraft(draftFrom(po, initial))
      setError('')
    }
    onOpenChange(next)
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    // Rows left completely empty are dropped rather than refused
    const lines = draft.lines
      .filter((l) => l.partNumber.trim() || l.description.trim() || l.room.trim())
      .map(({ key: _key, qty, ...l }) => ({ ...l, qty: qty.trim() === '' ? NaN : Number(qty) }))
    const input: PurchaseOrderInput = { ...draft, lines }
    try {
      const saved = await save.mutateAsync({ projectId, input, id: po?.id })
      toast.success(po ? `${saved.number} saved` : `${saved.number} added`)
      onOpenChange(false)
      onSaved?.(saved.id)
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <Dialog open={open} onOpenChange={reset}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="font-display">{po ? `Edit ${po.number}` : 'New purchase order'}</DialogTitle>
          <DialogDescription>Enter the PO as it is in D365. Tracking numbers are added on the PO once it ships.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4" noValidate>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="po-number">PO number</Label>
              <Input id="po-number" value={draft.number} maxLength={40} onChange={(e) => set('number', e.target.value)} placeholder="PO-0012345" autoFocus={!po} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="po-vendor">Vendor</Label>
              <Input id="po-vendor" value={draft.vendor} maxLength={200} onChange={(e) => set('vendor', e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="po-status">Status</Label>
              <SearchSelect id="po-status" className="w-full" value={draft.status} onValueChange={(v) => set('status', v as ItemPoLineStatus)}>
                {PO_STATUSES.map((s) => (
                  <SearchSelectOption key={s} value={s}>
                    {s}
                  </SearchSelectOption>
                ))}
              </SearchSelect>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="po-ordered">Ordered</Label>
                <Input id="po-ordered" type="date" value={draft.orderedAt} onChange={(e) => set('orderedAt', e.target.value)} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="po-needed">Needed by</Label>
                <Input id="po-needed" type="date" value={draft.neededBy} onChange={(e) => set('neededBy', e.target.value)} />
              </div>
            </div>
          </div>

          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">Items</legend>
            <div className="hidden grid-cols-[8rem_minmax(0,1fr)_4rem_7rem_2rem] gap-2 text-xs text-muted-foreground sm:grid">
              <span>Part number</span>
              <span>Description</span>
              <span>Qty</span>
              <span>Room</span>
              <span />
            </div>
            {draft.lines.map((l, i) => (
              <div key={l.key} className="grid grid-cols-[minmax(0,1fr)_4rem_2rem] gap-2 rounded-lg border p-2 sm:grid-cols-[8rem_minmax(0,1fr)_4rem_7rem_2rem] sm:border-0 sm:p-0">
                <Input aria-label={`Item ${i + 1} part number`} placeholder="Part number" value={l.partNumber} maxLength={100} onChange={(e) => setLine(l.key, { partNumber: e.target.value })} className="col-span-3 sm:col-span-1" />
                <Input aria-label={`Item ${i + 1} description`} placeholder="Description" value={l.description} maxLength={500} onChange={(e) => setLine(l.key, { description: e.target.value })} className="col-span-3 sm:col-span-1" />
                <Input aria-label={`Item ${i + 1} quantity`} inputMode="numeric" value={l.qty} onChange={(e) => setLine(l.key, { qty: e.target.value.replace(/[^0-9]/g, '') })} className="tabular-nums" />
                <Input aria-label={`Item ${i + 1} room`} placeholder="Room" value={l.room} maxLength={100} onChange={(e) => setLine(l.key, { room: e.target.value })} className="col-start-1 row-start-3 sm:col-start-auto sm:row-start-auto" />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-9"
                  aria-label={`Remove item ${i + 1}`}
                  onClick={() => setDraft((d) => ({ ...d, lines: d.lines.filter((x) => x.key !== l.key) }))}
                >
                  <Trash2 />
                </Button>
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" className="w-fit" onClick={() => setDraft((d) => ({ ...d, lines: [...d.lines, blankLine()] }))}>
              <Plus /> Add item
            </Button>
          </fieldset>

          <div className="grid gap-1.5">
            <Label htmlFor="po-notes">Notes</Label>
            <Textarea id="po-notes" rows={2} maxLength={4000} value={draft.notes} onChange={(e) => set('notes', e.target.value)} />
          </div>
          {error && (
            <p role="alert" className="text-sm text-div-red">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => reset(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {po ? 'Save PO' : 'Add PO'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
