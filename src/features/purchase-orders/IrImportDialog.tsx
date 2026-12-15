import { CircleAlert, FileSpreadsheet } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Spinner } from '@/components/ui/spinner'
import type { IrImportPreview } from '@/data/api'
import { cn } from '@/lib/utils'
import { useApplyIrImport, usePreviewIrImport } from './hooks'

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** A PC or PM uploads the D365 Items Required export. Shows what changes, saves on Import. */
export function IrImportDialog({ projectId, open, onOpenChange }: { projectId: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [preview, setPreview] = useState<IrImportPreview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const read = usePreviewIrImport()
  const save = useApplyIrImport()

  const close = (next: boolean) => {
    if (!next) {
      setPreview(null)
      setError(null)
    }
    onOpenChange(next)
  }
  const pick = (file: File) => {
    setError(null)
    read.mutate({ projectId, file }, { onSuccess: setPreview, onError: (e) => setError(e.message) })
  }
  const total = preview ? preview.pos.filter((p) => !p.existingId || p.changes.length).length + preview.tracking.length : 0
  const apply = () => {
    if (!preview) return
    save.mutate(
      { projectId, rows: preview.rows },
      {
        onSuccess: (r) => {
          const parts = [
            r.posAdded && `${plural(r.posAdded, 'PO')} added`,
            r.posUpdated && `${plural(r.posUpdated, 'PO')} updated`,
            r.trackingAdded && `${plural(r.trackingAdded, 'tracking number')} added`,
            r.trackingLinked && `${r.trackingLinked} linked to a PO`,
          ].filter(Boolean)
          toast.success(parts.length ? parts.join(', ') : 'Nothing to change')
          close(false)
        },
        onError: (e) => toast.error('Nothing was imported', { description: e.message }),
      },
    )
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="flex max-h-[90dvh] flex-col gap-0 p-0 sm:max-w-2xl">
        <DialogHeader className="border-b px-5 py-4 text-left sm:px-6">
          <DialogTitle className="font-display text-lg">{preview ? 'Check the IR upload' : 'Upload the Items Required'}</DialogTitle>
          <DialogDescription>
            {preview
              ? `${preview.fileName}. POs are matched on the PO number and items on the IR line, so uploading again updates them instead of adding copies. Nothing is removed. Costs and prices are not brought in.`
              : 'In D365 open the project, go to Items Required (Order lines) and choose Export to Excel. Upload that file here. You will see what changes before anything is saved.'}
          </DialogDescription>
        </DialogHeader>
        {preview ? <IrPreview preview={preview} /> : <PickFile reading={read.isPending} error={error} onFile={pick} />}
        <DialogFooter className="border-t px-5 py-3 sm:px-6">
          {preview ? (
            <>
              <Button variant="outline" onClick={() => setPreview(null)} disabled={save.isPending}>
                Choose another file
              </Button>
              <Button onClick={apply} disabled={save.isPending || total === 0}>
                {save.isPending && <Spinner />}
                {total === 0 ? 'Nothing to import' : 'Import'}
              </Button>
            </>
          ) : (
            <Button variant="outline" onClick={() => close(false)}>
              Cancel
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function PickFile({ reading, error, onFile }: { reading: boolean; error: string | null; onFile: (file: File) => void }) {
  const inputId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const take = (file: File | undefined) => {
    if (!file) return
    onFile(file)
    if (inputRef.current) inputRef.current.value = ''
  }
  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-5 sm:px-6">
      <label
        htmlFor={inputId}
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragging(false)
          take(e.dataTransfer.files[0])
        }}
        className={cn(
          'flex cursor-pointer flex-col items-center gap-3 rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors',
          'focus-within:ring-2 focus-within:ring-ring hover:border-div-blue hover:bg-div-blue/5',
          dragging && 'border-div-blue bg-div-blue/5',
        )}
      >
        <span className="flex size-11 items-center justify-center rounded-lg bg-div-blue/10 text-div-blue-deep dark:text-div-blue">
          {reading ? <Spinner className="size-5" /> : <FileSpreadsheet className="size-6" />}
        </span>
        <span className="font-display text-base font-semibold">{reading ? 'Reading the export' : 'Drop the .xlsx here or choose a file'}</span>
        <span className="max-w-md text-sm text-muted-foreground">
          We use the PO, vendor, part, description, quantity, received, ETA and tracking columns. Lines with no PO, OFE lines and TBD lines are skipped.
        </span>
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="sr-only"
          aria-label="D365 Items Required export"
          disabled={reading}
          onChange={(e) => take(e.target.files?.[0])}
        />
      </label>
      {error && (
        <Alert variant="destructive" className="rounded-xl">
          <CircleAlert />
          <AlertTitle>That file did not work</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
    </div>
  )
}

function IrPreview({ preview }: { preview: IrImportPreview }) {
  const added = preview.pos.filter((p) => !p.existingId)
  const changed = preview.pos.filter((p) => p.existingId && p.changes.length)
  const same = preview.pos.length - added.length - changed.length
  const newTracking = preview.tracking.filter((t) => !t.linkShipmentId)
  const linked = preview.tracking.filter((t) => t.linkShipmentId)
  const s = preview.skipped
  const skipped = [s.noPo && `${plural(s.noPo, 'line')} with no PO yet`, s.ofe && `${s.ofe} OFE`, s.tbd && `${s.tbd} TBD`, s.otherProject && `${s.otherProject} from another project`].filter(Boolean)
  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-5 sm:px-6">
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          ['New POs', added.length],
          ['POs updated', changed.length],
          ['No change', same],
          ['Tracking to add', newTracking.length + linked.length],
        ].map(([label, n]) => (
          <div key={label} className="rounded-lg border p-3">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="font-display text-2xl font-semibold">{n}</dd>
          </div>
        ))}
      </dl>
      {skipped.length > 0 && <p className="text-xs text-muted-foreground">Skipped: {skipped.join(', ')}.</p>}
      {(added.length > 0 || changed.length > 0) && (
        <ul aria-label="POs in the upload" className="divide-y rounded-lg border">
          {[...added, ...changed].map((p) => (
            <li key={p.number} className="flex items-start gap-3 px-3 py-2.5 text-sm">
              <span className="mt-0.5 shrink-0 rounded-md bg-div-blue/10 px-1.5 py-0.5 text-xs font-medium text-div-blue-deep dark:text-div-blue">{p.existingId ? 'Update' : 'New'}</span>
              <div className="min-w-0 flex-1">
                <div className="font-medium">{p.number}</div>
                <div className="truncate text-xs text-muted-foreground">
                  {p.vendor}, {plural(p.lines.length, 'item')}, {p.status}
                </div>
                {p.existingId && <div className="text-xs text-muted-foreground">Changes: {p.changes.join(', ')}</div>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {preview.tracking.length > 0 && (
        <ul aria-label="Tracking in the upload" className="divide-y rounded-lg border">
          {preview.tracking.map((t) => (
            <li key={t.trackingNumber} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-2 text-sm">
              <span className="font-medium">
                {t.carrier} {t.trackingNumber}
              </span>
              <span className="text-xs text-muted-foreground">
                {t.linkShipmentId ? `already here with no PO, link to ${t.po}` : `on ${t.po}, ${t.status}`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
