import { AlertTriangle, CheckCircle2, Inbox, MailPlus, Sparkles } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { previewForwardedEmail, SHIPPING_MAILBOX, type ExtractedFields, type IngestResult } from '@/data/api'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { ShipmentStatusBadge } from './components'
import { useIngestEmail, usePurchaseOrders, useSampleEmails } from './hooks'
import { projectRefOf } from '@/lib/projectRef'

export const EXTRACTED_LABELS: [keyof ExtractedFields, string][] = [
  ['poNumber', 'PO'],
  ['vendor', 'Vendor'],
  ['carrier', 'Carrier'],
  ['trackingNumber', 'Tracking'],
  ['shipDate', 'Ship date'],
  ['eta', 'ETA'],
]

const showValue = (k: keyof ExtractedFields, v: string) => (k === 'shipDate' || k === 'eta' ? formatDate(v, 'MMM d, yyyy') : v)

/** The fields the rules found, as pills. Missing ones are shown muted so people see what the rules look for. */
export function ExtractedFieldList({ extracted }: { extracted: ExtractedFields }) {
  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3" aria-label="Extracted fields">
      {EXTRACTED_LABELS.map(([k, label]) => {
        const v = extracted[k]
        return (
          <div key={k} className={cn('min-w-0 rounded-2xl border px-3 py-2', v ? 'bg-card' : 'border-dashed bg-transparent')}>
            <dt className="text-[11px] font-medium text-muted-foreground">{label}</dt>
            <dd className={cn('truncate text-sm', v ? 'font-semibold' : 'text-muted-foreground')} title={v}>
              {v ? showValue(k, v) : 'Not found'}
            </dd>
          </div>
        )
      })}
    </dl>
  )
}

/**
 * Demo of the shipping mailbox. Paste a vendor or carrier email, or pick a
 * sample, and the app finds the PO, carrier, tracking and ETA.
 */
export function ForwardEmailDialog() {
  const [open, setOpen] = useState(false)
  const [raw, setRaw] = useState('')
  const [result, setResult] = useState<IngestResult | null>(null)
  const { data: samples = [] } = useSampleEmails()
  const { data: pos = [] } = usePurchaseOrders()
  const ingest = useIngestEmail()
  const vendors = useMemo(() => [...new Set(pos.map((p) => p.vendor))], [pos])
  const preview = useMemo(() => (raw.trim() ? previewForwardedEmail(raw, vendors) : null), [raw, vendors])
  const po = result?.poNumber ? pos.find((p) => p.number === result.poNumber) : undefined

  const reset = () => {
    setRaw('')
    setResult(null)
    ingest.reset()
  }

  const submit = () =>
    ingest.mutate(raw, {
      onSuccess: (r) => {
        setResult(r)
        if (r.lateNoticeSent) toast.warning(`${r.poNumber} is now late`, { description: 'Notice sent to the PM and install lead.' })
      },
      onError: (e) => toast.error(e.message),
    })

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        if (!o) reset()
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <MailPlus /> Simulate forwarded email
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="font-display">Forward an email, get a shipment</DialogTitle>
          <DialogDescription>
            Vendors and carriers email {SHIPPING_MAILBOX} and the app reads each one. Paste an email or pick a sample.
          </DialogDescription>
        </DialogHeader>

        {!result ? (
          <div className="space-y-4">
            <div className="grid gap-2 sm:grid-cols-3">
              {samples.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => setRaw(s.raw)}
                  className={cn(
                    'rounded-2xl border p-3 text-left transition-colors hover:border-div-blue hover:bg-div-blue/5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                    raw === s.raw && 'border-div-blue bg-div-blue/10',
                  )}
                >
                  <div className="text-sm font-semibold">{s.label}</div>
                  <div className="mt-0.5 text-xs text-muted-foreground">{s.hint}</div>
                </button>
              ))}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="forwarded-email">Email</Label>
              <Textarea
                id="forwarded-email"
                value={raw}
                onChange={(e) => setRaw(e.target.value)}
                rows={10}
                placeholder="Paste the whole email here, headers and all"
                className="max-h-72 font-mono text-xs"
              />
            </div>

            {preview && (
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-div-blue-deep dark:text-div-blue">
                  <Sparkles className="size-3.5" /> What the app found
                </div>
                <ExtractedFieldList extracted={preview.extracted} />
                <p className="text-xs text-muted-foreground">
                  {preview.extracted.poNumber && pos.some((p) => p.number === preview.extracted.poNumber)
                    ? `Matches ${preview.extracted.poNumber}. The shipment updates as soon as you process it.`
                    : 'No matching PO number. It will go to the review queue with suggested POs.'}
                </p>
              </div>
            )}
          </div>
        ) : (
          <IngestOutcome result={result} projectId={po?.projectId} neededBy={po?.neededBy} />
        )}

        <DialogFooter>
          {!result ? (
            <Button onClick={submit} disabled={!raw.trim() || ingest.isPending}>
              {ingest.isPending ? 'Reading email' : 'Process email'}
            </Button>
          ) : (
            <>
              <Button variant="outline" onClick={reset}>
                Forward another
              </Button>
              <Button variant="secondary" onClick={() => setOpen(false)}>
                Done
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function IngestOutcome({ result, projectId, neededBy }: { result: IngestResult; projectId?: string; neededBy?: string }) {
  const s = result.shipment
  if (!result.poNumber)
    return (
      <div className="space-y-4">
        <div className="flex gap-3 rounded-2xl bg-div-orange/10 p-4">
          <Inbox className="mt-0.5 size-5 shrink-0 text-[#a35a00] dark:text-div-orange" />
          <div>
            <div className="font-semibold">Sent to the review queue</div>
            <p className="text-sm text-muted-foreground">No PO number in the email. Pick the PO from the suggestions in the inbound email queue on this page.</p>
          </div>
        </div>
        <ExtractedFieldList extracted={result.email.extracted} />
      </div>
    )
  return (
    <div className="space-y-4">
      <div className="flex gap-3 rounded-2xl bg-div-capri/10 p-4">
        <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-[#00776f] dark:text-div-capri" />
        <div className="min-w-0 flex-1">
          <div className="font-semibold">Matched to {result.poNumber}</div>
          {s && (
            <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
              <ShipmentStatusBadge status={s.status} />
              <span className="text-muted-foreground">
                {s.carrier} <span className="font-mono">{s.trackingNumber}</span>
              </span>
              {s.eta && <span className="tabular-nums">ETA {formatDate(s.eta, 'MMM d')}</span>}
              {neededBy && <span className="text-muted-foreground tabular-nums">Needed {formatDate(neededBy, 'MMM d')}</span>}
            </div>
          )}
          {projectId && (
            <Link to={`/projects/${projectRefOf(projectId)}/shipping`} className="mt-2 inline-block text-sm font-medium text-link hover:underline">
              Open project shipping
            </Link>
          )}
        </div>
      </div>
      {result.lateNoticeSent && (
        <div className="flex gap-3 rounded-2xl border border-div-red/40 bg-div-red/10 p-4">
          <AlertTriangle className="mt-0.5 size-5 shrink-0 text-div-red" />
          <div>
            <div className="font-semibold text-div-red">Lands after the needed by date</div>
            <p className="text-sm text-muted-foreground">Late notice sent to the PM and install lead. It shows in their bell and the Email and Teams outbox.</p>
          </div>
        </div>
      )}
      <ExtractedFieldList extracted={result.email.extracted} />
    </div>
  )
}
