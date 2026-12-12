import { ArrowLeft, CloudUpload, FileSpreadsheet, FileText, TriangleAlert, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { bomLinesToCsv, parseBomCsv, REVISION_PURPOSES, type DocumentSummary, type RevisionDraftContext, type RevisionRecipient } from '@/data/api'
import type { RevisionPurpose } from '@/data/types'
import { cn } from '@/lib/utils'
import { BomDiffView } from './BomCompare'
import { useBomPreview, useIssueRevision, useRevisionDraftContext } from './hooks'

function FieldLabel({ children, htmlFor, hint }: { children: React.ReactNode; htmlFor?: string; hint?: string }) {
  return (
    <label
      htmlFor={htmlFor}
      className="mb-1 flex items-baseline justify-between gap-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase"
    >
      {children}
      {hint && <span className="font-normal tracking-normal normal-case">{hint}</span>}
    </label>
  )
}

const readFile = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(reader.error)
    reader.readAsText(file)
  })

function RecipientGroup({
  title,
  people,
  selected,
  onToggle,
}: {
  title: string
  people: RevisionRecipient[]
  selected: Set<string>
  onToggle: (id: string) => void
}) {
  if (!people.length) return null
  return (
    <fieldset className="space-y-1">
      <legend className="mb-1 text-xs font-semibold text-muted-foreground">{title}</legend>
      <div className="grid gap-1 sm:grid-cols-2">
        {people.map((p) => (
          <label key={p.id} className="flex cursor-pointer items-center gap-2.5 rounded-xl px-2 py-1.5 hover:bg-muted">
            <Checkbox checked={selected.has(p.id)} onCheckedChange={() => onToggle(p.id)} aria-label={p.name} />
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium">{p.name}</span>
              <span className="block truncate text-xs text-muted-foreground">{p.detail}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function RevisionForm({ doc, ctx, onDone }: { doc: DocumentSummary; ctx: RevisionDraftContext; onDone: (newRevisionId: string) => void }) {
  const isBom = doc.type === 'BOM'
  const isCo = doc.type === 'Change Order'
  const current = doc.current
  const purposes = REVISION_PURPOSES[doc.type]

  const [label, setLabel] = useState(ctx.suggestedLabel)
  const [purpose, setPurpose] = useState<RevisionPurpose>(purposes.includes(ctx.suggestedPurpose) ? ctx.suggestedPurpose : purposes[0])
  const [summary, setSummary] = useState('')
  const [value, setValue] = useState(current?.value !== undefined ? String(current.value) : '')
  const [fileName, setFileName] = useState<string | null>(null)
  const [bomText, setBomText] = useState('')
  const [note, setNote] = useState('')
  const [selected, setSelected] = useState(() => new Set(ctx.recipients.filter((r) => r.defaultSelected).map((r) => r.id)))
  const [step, setStep] = useState<'details' | 'review'>('details')
  const fileRef = useRef<HTMLInputElement>(null)
  const csvRef = useRef<HTMLInputElement>(null)

  const parsed = isBom ? parseBomCsv(bomText) : null
  const { data: preview, isLoading: previewLoading } = useBomPreview(doc.id, step === 'review' ? (parsed?.lines ?? null) : null)
  const issue = useIssueRevision()

  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const team = ctx.recipients.filter((r) => r.kind === 'user')
  const outside = ctx.recipients.filter((r) => r.kind === 'contact')
  const bomReady = !isBom || (!!parsed?.lines.length && !parsed.errors.length)
  const ready = !!label.trim() && !!summary.trim() && bomReady

  const submit = () =>
    issue.mutate(
      {
        documentId: doc.id,
        label,
        purpose,
        changeSummary: summary,
        fileName,
        bomLines: parsed?.lines,
        value: isCo && value !== '' ? Number(value) : undefined,
        recipientIds: [...selected],
        note,
      },
      {
        onSuccess: ({ revision, superseded, transmittal, issuesOnSupersededRev }) => {
          const people = transmittal.sentTo.length
          toast.success(`${doc.number} ${revision.label} issued`, {
            description: [
              superseded ? `${superseded.label} is now superseded.` : null,
              people ? `Sent to ${people} ${people === 1 ? 'person' : 'people'}.` : 'Not sent to anyone.',
              issuesOnSupersededRev
                ? `${issuesOnSupersededRev} open ${issuesOnSupersededRev === 1 ? 'issue needs' : 'issues need'} a check against ${revision.label}.`
                : null,
            ]
              .filter(Boolean)
              .join(' '),
          })
          onDone(revision.id)
        },
        onError: (e) => toast.error((e as Error).message),
      },
    )

  if (step === 'review' && isBom)
    return (
      <>
        <DialogHeader className="px-5 pt-5 sm:px-6 sm:pt-6">
          <DialogTitle className="font-display">Review BOM changes for {label}</DialogTitle>
          <DialogDescription>
            {parsed?.lines.length} lines compared with {current?.label ?? 'nothing issued yet'}. Check the changes before you issue.
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 sm:px-6">
          {previewLoading || !preview ? (
            <Skeleton className="h-48 rounded-xl" />
          ) : (
            <BomDiffView diff={preview} fromLabel={preview.fromLabel} toLabel={label} />
          )}
        </div>
        <DialogFooter className="border-t px-5 py-4 sm:px-6">
          <Button type="button" variant="ghost" onClick={() => setStep('details')}>
            <ArrowLeft /> Back
          </Button>
          <Button type="button" onClick={submit} disabled={issue.isPending || !preview}>
            Issue {label}
          </Button>
        </DialogFooter>
      </>
    )

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault()
        if (!ready) return
        if (isBom) setStep('review')
        else submit()
      }}
    >
      <DialogHeader className="px-5 pt-5 sm:px-6 sm:pt-6">
        <DialogTitle className="font-display">Issue new revision</DialogTitle>
        <DialogDescription>
          {doc.number}, {doc.title}.{' '}
          {current ? `${current.label} becomes superseded and the new revision becomes current.` : 'This will be the first revision.'}
        </DialogDescription>
      </DialogHeader>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4 sm:px-6">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div>
            <FieldLabel htmlFor="rev-label">Label</FieldLabel>
            <Input id="rev-label" value={label} onChange={(e) => setLabel(e.target.value)} required autoComplete="off" />
          </div>
          <div className="[&_[data-slot=native-select-wrapper]]:w-full">
            <FieldLabel htmlFor="rev-purpose">Purpose</FieldLabel>
            <NativeSelect id="rev-purpose" value={purpose} onChange={(e) => setPurpose(e.target.value as RevisionPurpose)} className="w-full">
              {purposes.map((p) => (
                <NativeSelectOption key={p} value={p}>
                  {p}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          {isCo && (
            <div className="col-span-2 sm:col-span-1">
              <FieldLabel htmlFor="rev-value">Value (USD)</FieldLabel>
              <Input id="rev-value" type="number" min={0} step={100} inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} />
            </div>
          )}
        </div>

        <div>
          <FieldLabel htmlFor="rev-summary">What changed</FieldLabel>
          <Textarea
            id="rev-summary"
            required
            rows={3}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder={
              isBom ? 'Added two wireless receivers for the choir, dropped the spare DSP' : 'Relocated camera 3, added floor pockets FP-4 and FP-5'
            }
          />
          <p className="mt-1 text-xs text-muted-foreground">Goes in the email and Teams notice and on the revision history.</p>
        </div>

        {isBom ? (
          <div>
            <FieldLabel htmlFor="rev-bom" hint={parsed?.lines.length ? `${parsed.lines.length} lines read` : undefined}>
              BOM lines
            </FieldLabel>
            <Textarea
              id="rev-bom"
              rows={6}
              value={bomText}
              onChange={(e) => setBomText(e.target.value)}
              placeholder={'Paste from Excel, or upload a CSV.\nPart, Manufacturer, Description, Qty, Room'}
              className="font-mono text-xs"
            />
            <div className="mt-2 flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => csvRef.current?.click()}>
                <FileSpreadsheet /> Upload CSV
              </Button>
              {!!ctx.currentBomLines?.length && (
                <Button type="button" size="sm" variant="ghost" onClick={() => setBomText(bomLinesToCsv(ctx.currentBomLines!))}>
                  Start from {current?.label}
                </Button>
              )}
              <input
                ref={csvRef}
                type="file"
                accept=".csv,.tsv,.txt,text/csv"
                className="hidden"
                aria-label="BOM CSV file"
                onChange={async (e) => {
                  const file = e.target.files?.[0]
                  if (file) setBomText(await readFile(file))
                  e.target.value = ''
                }}
              />
            </div>
            {!!parsed?.errors.length && (
              <ul className="mt-2 space-y-0.5 rounded-xl bg-div-red/10 px-3 py-2 text-xs text-div-red" role="alert">
                {parsed.errors.slice(0, 5).map((err) => (
                  <li key={err.row}>
                    Row {err.row}: {err.message}
                  </li>
                ))}
                {parsed.errors.length > 5 && <li>{parsed.errors.length - 5} more rows need fixing</li>}
              </ul>
            )}
          </div>
        ) : (
          <div>
            <FieldLabel>File</FieldLabel>
            {fileName ? (
              <div className="flex items-center gap-2 rounded-xl border px-3 py-2">
                <FileText className="size-4 shrink-0 text-div-blue" />
                <span className="min-w-0 flex-1 truncate text-sm">{fileName}</span>
                <span className="hidden text-xs text-muted-foreground sm:inline">Uploads to SharePoint as v{ctx.nextSharePointVersion}</span>
                <Button type="button" size="icon" variant="ghost" className="size-7" aria-label="Remove file" onClick={() => setFileName(null)}>
                  <X />
                </Button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed px-3 py-4 text-sm text-muted-foreground transition-colors hover:border-div-blue hover:text-foreground"
              >
                <CloudUpload className="size-4" /> Choose a file to upload to SharePoint (optional)
              </button>
            )}
            <input
              ref={fileRef}
              type="file"
              className="hidden"
              aria-label="Revision file"
              onChange={(e) => setFileName(e.target.files?.[0]?.name ?? null)}
            />
          </div>
        )}

        {ctx.openIssuesOnCurrent > 0 && current && (
          <div className="flex gap-2.5 rounded-2xl bg-div-orange/10 px-3 py-2.5 text-sm text-[#a35a00] dark:text-div-orange">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" />
            <span>
              {ctx.openIssuesOnCurrent} open {ctx.openIssuesOnCurrent === 1 ? 'issue was' : 'issues were'} found on {current.label}. They will show as
              found on a superseded rev so the team checks them against {label || 'the new revision'}.
            </span>
          </div>
        )}

        <div className="space-y-3">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Send to</h3>
            <span className="text-xs text-muted-foreground">{selected.size} selected</span>
          </div>
          <RecipientGroup title="Project team, in app, email and Teams" people={team} selected={selected} onToggle={toggle} />
          <RecipientGroup title="Owner and GC, email only" people={outside} selected={selected} onToggle={toggle} />
          <div>
            <FieldLabel htmlFor="rev-note">Transmittal note</FieldLabel>
            <Input
              id="rev-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={`${label || 'New revision'} issued for ${purpose}`}
            />
          </div>
        </div>
      </div>

      <DialogFooter className="border-t px-5 py-4 sm:px-6">
        <DialogClose asChild>
          <Button type="button" variant="ghost">
            Cancel
          </Button>
        </DialogClose>
        <Button type="submit" disabled={!ready || issue.isPending} className={cn(!ready && 'opacity-60')}>
          {isBom ? 'Review BOM changes' : `Issue ${label.trim() || 'revision'}`}
        </Button>
      </DialogFooter>
    </form>
  )
}

/**
 * Issue a new document revision: label, purpose, what changed, an optional file
 * (mock SharePoint upload) and who to send it to. BOMs take pasted or uploaded
 * lines and show the compare before issuing.
 */
export function IssueRevisionDialog({
  doc,
  open,
  onOpenChange,
  onIssued,
}: {
  doc: DocumentSummary
  open: boolean
  onOpenChange: (open: boolean) => void
  onIssued: (revisionId: string) => void
}) {
  const { data: ctx } = useRevisionDraftContext(open ? doc.id : undefined)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          'flex max-h-[min(92dvh,860px)] flex-col gap-0 overflow-hidden rounded-3xl p-0 sm:max-w-2xl',
          'max-sm:top-0 max-sm:left-0 max-sm:h-dvh max-sm:max-h-dvh max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:border-0',
        )}
      >
        {ctx ? (
          <RevisionForm
            key={doc.currentRevisionId}
            doc={doc}
            ctx={ctx}
            onDone={(id) => {
              onOpenChange(false)
              onIssued(id)
            }}
          />
        ) : (
          <div className="grid gap-4 p-6" aria-busy>
            <DialogTitle className="sr-only">Issue new revision</DialogTitle>
            <DialogDescription className="sr-only">Loading the form</DialogDescription>
            <Skeleton className="h-8 w-48" />
            <Skeleton className="h-10" />
            <Skeleton className="h-24" />
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
