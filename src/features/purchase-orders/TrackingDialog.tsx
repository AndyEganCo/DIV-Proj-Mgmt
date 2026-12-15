import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { CARRIERS, detectCarrier, SHIPMENT_STATUSES, type PurchaseOrderView, type ShipmentView, type TrackingInput } from '@/data/api'
import type { ShipmentStatus } from '@/data/types'
import { todayISO } from '@/lib/dates'
import { useAddTracking, useDeleteShipment, useUpdateShipment } from './hooks'

function draftFrom(s?: ShipmentView, initial?: Partial<TrackingInput>): TrackingInput {
  return {
    ...blank(s),
    ...(s ? {} : initial),
  }
}

function blank(s?: ShipmentView): TrackingInput {
  return {
    trackingNumber: s?.trackingNumber ?? '',
    carrier: s?.carrier ?? '',
    status: s?.status ?? 'Shipped',
    shipDate: s?.shipDate ?? todayISO(),
    eta: s?.eta ?? '',
    deliveredDate: s?.deliveredDate ?? '',
    lineIds: s?.lineIds ?? [],
    note: s?.note ?? '',
  }
}

/** Picker value for tracking that goes on the project with no PO */
const NO_PO = '__no_po'

/**
 * Add a tracking number to a PO, or change one. The carrier fills in from the number's format
 * until the person picks one themselves. With `pos` (and no `po`) the person picks the PO first,
 * or No PO; leaving it empty asks them to confirm they want it without one. A shipment with no PO
 * can be linked to one of `pos` later.
 */
export function TrackingDialog({
  po,
  pos,
  shipment,
  projectId,
  initial,
  open,
  onOpenChange,
}: {
  po?: PurchaseOrderView
  pos?: PurchaseOrderView[]
  shipment?: ShipmentView
  /** The project, for tracking added with no PO */
  projectId?: string
  /** Values to start a new tracking number with, such as one found in a forwarded email */
  initial?: Partial<TrackingInput>
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [draft, setDraft] = useState<TrackingInput>(() => draftFrom(shipment, initial))
  const [poId, setPoId] = useState(po?.id ?? '')
  const [carrierPicked, setCarrierPicked] = useState(!!shipment || !!initial?.carrier)
  const [error, setError] = useState('')
  const [askNoPo, setAskNoPo] = useState(false)
  const add = useAddTracking()
  const update = useUpdateShipment()
  const remove = useDeleteShipment()
  const target = po ?? pos?.find((p) => p.id === poId)
  const guess = detectCarrier(draft.trackingNumber)
  const set = <K extends keyof TrackingInput>(k: K, v: TrackingInput[K]) => setDraft((d) => ({ ...d, [k]: v }))

  function reset(next: boolean) {
    if (next) {
      setDraft(draftFrom(shipment, initial))
      setPoId(po?.id ?? '')
      setCarrierPicked(!!shipment || !!initial?.carrier)
      setError('')
      setAskNoPo(false)
    }
    onOpenChange(next)
  }

  function setNumber(v: string) {
    const g = detectCarrier(v)
    setDraft((d) => ({ ...d, trackingNumber: v, carrier: carrierPicked ? d.carrier : (g?.carrier ?? '') }))
  }

  async function save(noPo = false) {
    setError('')
    try {
      if (shipment) {
        await update.mutateAsync({ id: shipment.id, input: draft, linkPoId: !shipment.poId && target ? target.id : undefined })
        toast.success(!shipment.poId && target ? `Tracking linked to ${target.number}` : 'Tracking saved')
      } else if (target) {
        await add.mutateAsync({ poId: target.id, input: draft })
        toast.success(`Tracking added to ${target.number}`)
      } else if (noPo && projectId) {
        await add.mutateAsync({ poId: null, input: draft, projectId })
        toast.success('Tracking added with no PO')
      } else return setError('Pick the PO this tracking number is for.')
      onOpenChange(false)
    } catch (err) {
      setAskNoPo(false)
      setError((err as Error).message)
    }
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (shipment || target) return save()
    if (poId === NO_PO) return save(true)
    // Nothing picked: make sure they mean it before it goes on with no PO
    if (projectId) setAskNoPo(true)
    else setError('Pick the PO this tracking number is for.')
  }

  async function drop() {
    if (!shipment) return
    try {
      await remove.mutateAsync(shipment.id)
      toast.success('Tracking removed')
      onOpenChange(false)
    } catch (err) {
      setError((err as Error).message)
    }
  }

  const arrived = draft.status === 'Delivered' || draft.status === 'Received'
  const lines = target?.lines ?? []

  return (
    <Dialog open={open} onOpenChange={reset}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display">{shipment ? `${shipment.carrier} ${shipment.trackingNumber}` : 'Add tracking'}</DialogTitle>
          <DialogDescription>
            {target
              ? `${target.number}, ${target.vendor}`
              : shipment
                ? 'No PO yet. Pick one to link this tracking to it.'
                : 'Paste the tracking number from the vendor email. The carrier fills in from the number.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4" noValidate>
          {!po && pos && (!shipment || !shipment.poId) && (
            <div className="grid gap-1.5">
              <Label htmlFor="tr-po">PO</Label>
              <SearchSelect
                id="tr-po"
                className="w-full"
                value={poId}
                placeholder={shipment ? 'No PO, pick one to link' : 'Pick a PO'}
                onValueChange={(v) => {
                  setPoId(v)
                  setAskNoPo(false)
                }}
              >
                {[
                  ...pos.map((p) => (
                    <SearchSelectOption key={p.id} value={p.id}>
                      {`${p.number}, ${p.vendor}`}
                    </SearchSelectOption>
                  )),
                  ...(!shipment && projectId
                    ? [
                        <SearchSelectOption key={NO_PO} value={NO_PO}>
                          No PO
                        </SearchSelectOption>,
                      ]
                    : []),
                ]}
              </SearchSelect>
            </div>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="tr-number">Tracking number</Label>
            <Input id="tr-number" value={draft.trackingNumber} maxLength={60} autoComplete="off" onChange={(e) => setNumber(e.target.value)} className="font-mono" autoFocus={!shipment} />
            {guess && !carrierPicked && (
              <p className="text-xs text-muted-foreground">{guess.sure ? `Looks like ${guess.carrier}.` : `Could be ${guess.carrier}. Check the carrier.`}</p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="tr-carrier">Carrier</Label>
              <SearchSelect
                id="tr-carrier"
                className="w-full"
                value={draft.carrier}
                placeholder="Pick a carrier"
                onValueChange={(v) => {
                  setCarrierPicked(true)
                  set('carrier', v)
                }}
              >
                {CARRIERS.map((c) => (
                  <SearchSelectOption key={c} value={c}>
                    {c}
                  </SearchSelectOption>
                ))}
              </SearchSelect>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="tr-status">Status</Label>
              <SearchSelect id="tr-status" className="w-full" value={draft.status} onValueChange={(v) => set('status', v as ShipmentStatus)}>
                {SHIPMENT_STATUSES.map((s) => (
                  <SearchSelectOption key={s} value={s}>
                    {s}
                  </SearchSelectOption>
                ))}
              </SearchSelect>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="tr-ship">Shipped</Label>
              <Input id="tr-ship" type="date" value={draft.shipDate} onChange={(e) => set('shipDate', e.target.value)} />
            </div>
            {arrived ? (
              <div className="grid gap-1.5">
                <Label htmlFor="tr-delivered">Delivered</Label>
                <Input id="tr-delivered" type="date" value={draft.deliveredDate} onChange={(e) => set('deliveredDate', e.target.value)} />
              </div>
            ) : (
              <div className="grid gap-1.5">
                <Label htmlFor="tr-eta">ETA</Label>
                <Input id="tr-eta" type="date" value={draft.eta} onChange={(e) => set('eta', e.target.value)} />
              </div>
            )}
          </div>
          {lines.length > 0 && (
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-sm font-medium">What is in this shipment</legend>
              <p className="text-xs text-muted-foreground">Leave all unticked when the whole PO ships together.</p>
              <div className="grid max-h-48 gap-1.5 overflow-y-auto rounded-lg border p-2">
                {lines.map((l) => (
                  <label key={l.id} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={draft.lineIds.includes(l.id)}
                      onCheckedChange={(c) => set('lineIds', c ? [...draft.lineIds, l.id] : draft.lineIds.filter((x) => x !== l.id))}
                    />
                    <span className="min-w-0 flex-1 truncate">
                      {l.partNumber && <span className="font-mono text-xs">{l.partNumber} </span>}
                      <span className="text-muted-foreground">{l.description}</span>
                    </span>
                    <span className="text-xs text-muted-foreground tabular-nums">qty {l.qty}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="tr-note">Note</Label>
            <Textarea id="tr-note" rows={2} maxLength={1000} value={draft.note} onChange={(e) => set('note', e.target.value)} />
          </div>
          {draft.status === 'Received' && shipment?.status !== 'Received' && (
            <p className="text-xs text-muted-foreground">Received marks every item in this shipment as here in full.</p>
          )}
          {askNoPo && (
            <div role="alertdialog" aria-labelledby="tr-nopo" className="grid gap-2 rounded-lg border border-div-orange/40 bg-div-orange/5 p-3">
              <p id="tr-nopo" className="text-sm">
                Add this tracking with no PO? You can link it to a PO later.
              </p>
              <div className="flex flex-wrap justify-end gap-2">
                <Button type="button" size="sm" variant="ghost" onClick={() => setAskNoPo(false)}>
                  Pick a PO
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => save(true)} disabled={add.isPending}>
                  Add with no PO
                </Button>
              </div>
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm text-div-red">
              {error}
            </p>
          )}
          <DialogFooter className="gap-2 sm:justify-between">
            {shipment ? (
              <Button type="button" variant="ghost" className="text-div-red" onClick={drop} disabled={remove.isPending}>
                <Trash2 /> Remove tracking
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => reset(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={add.isPending || update.isPending}>
                {shipment ? 'Save' : 'Add tracking'}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
