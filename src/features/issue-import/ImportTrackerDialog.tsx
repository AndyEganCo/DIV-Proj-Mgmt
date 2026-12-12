import { AlertTriangle, ArrowLeft, CircleAlert, Download, FileSpreadsheet, History, Upload, UserPlus } from 'lucide-react'
import { useId, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { PriorityBadge, StatusBadge } from '@/components/StatusBadge'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import {
  issueNumber,
  rowHasErrors,
  rowHasWarnings,
  SAMPLE_TRACKER_URL,
  type ImportPreview,
  type ImportRow,
  type ImportSummary,
  type TrackerField,
} from '@/data/api'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { useImports, useImportTracker, usePreviewImport, useUndoImport } from './hooks'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: string
  projectCode: string
}

/**
 * Import an existing Project Issues Tracker workbook. Pick a file, check every
 * row in the preview, then save the good rows as one batch that can be undone.
 */
export function ImportTrackerDialog({ open, onOpenChange, projectId, projectCode }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          'flex max-h-[min(92dvh,900px)] flex-col gap-0 overflow-hidden rounded-3xl p-0 sm:max-w-4xl',
          'max-sm:top-0 max-sm:left-0 max-sm:h-dvh max-sm:max-h-dvh max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:border-0',
        )}
      >
        {/* Mounted only while open, so every open starts at the file step */}
        {open && <ImportFlow projectId={projectId} projectCode={projectCode} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function ImportFlow({ projectId, projectCode, onDone }: { projectId: string; projectCode: string; onDone: () => void }) {
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const read = usePreviewImport(projectId)
  const save = useImportTracker()
  const undo = useUndoImport()

  const load = async (name: string, data: () => Promise<ArrayBuffer>) => {
    setError(null)
    try {
      setPreview(await read.mutateAsync({ name, data: await data() }))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The file could not be read.')
    }
  }

  const loadSample = () =>
    load('project-issues-tracker-sample.xlsx', async () => {
      const res = await fetch(SAMPLE_TRACKER_URL)
      if (!res.ok) throw new Error('The sample workbook is not available right now.')
      return res.arrayBuffer()
    })

  const runImport = async () => {
    if (!preview) return
    try {
      const batch = await save.mutateAsync(preview)
      const n = batch.issueIds.length
      onDone()
      toast.success(`${n} ${n === 1 ? 'issue' : 'issues'} imported to ${projectCode}`, {
        description: `From ${batch.fileName}. Imported issues are tagged "imported".`,
        duration: 10_000,
        action: {
          label: 'Undo',
          onClick: () =>
            undo.mutate(batch.id, {
              onSuccess: () => toast(`Import undone. ${n} ${n === 1 ? 'issue' : 'issues'} removed.`),
              onError: (e) => toast.error('Undo failed', { description: e.message }),
            }),
        },
      })
    } catch (e) {
      toast.error('Nothing was imported', { description: e instanceof Error ? e.message : undefined })
    }
  }

  if (preview)
    return (
      <PreviewStep
        preview={preview}
        projectCode={projectCode}
        saving={save.isPending}
        onBack={() => setPreview(null)}
        onImport={runImport}
      />
    )
  return <PickStep projectId={projectId} projectCode={projectCode} reading={read.isPending} error={error} onFile={load} onSample={loadSample} />
}

// ---------- Step 1: pick a file ----------

function PickStep({
  projectId,
  projectCode,
  reading,
  error,
  onFile,
  onSample,
}: {
  projectId: string
  projectCode: string
  reading: boolean
  error: string | null
  onFile: (name: string, data: () => Promise<ArrayBuffer>) => void
  onSample: () => void
}) {
  const inputId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)

  const take = (file: File | undefined) => {
    if (!file) return
    onFile(file.name, () => file.arrayBuffer())
    if (inputRef.current) inputRef.current.value = ''
  }

  return (
    <>
      <DialogHeader className="border-b px-5 py-4 text-left sm:px-6">
        <DialogTitle className="font-display text-lg">
          Import a <span className="text-div-blue">tracker</span>
        </DialogTitle>
        <DialogDescription>
          Bring an existing Project Issues Tracker workbook into {projectCode}. You will see every row before anything is saved.
        </DialogDescription>
      </DialogHeader>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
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
            'flex cursor-pointer flex-col items-center gap-3 rounded-3xl border-2 border-dashed px-6 py-10 text-center transition-colors',
            'focus-within:ring-2 focus-within:ring-ring hover:border-div-blue hover:bg-div-blue/5',
            dragging && 'border-div-blue bg-div-blue/5',
          )}
        >
          <span className="flex size-12 items-center justify-center rounded-2xl bg-div-gradient text-white">
            {reading ? <Spinner className="size-5" /> : <FileSpreadsheet className="size-6" />}
          </span>
          <span className="font-display text-base font-semibold">{reading ? 'Reading the workbook' : 'Drop the .xlsx here or choose a file'}</span>
          <span className="max-w-md text-sm text-muted-foreground">
            We read the Tracker tab and match the standard columns, from TASK NUM to Inform (Keep in the loop). Task numbers carry over.
          </span>
          <input
            ref={inputRef}
            id={inputId}
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="sr-only"
            aria-label="Tracker workbook"
            disabled={reading}
            onChange={(e) => take(e.target.files?.[0])}
          />
        </label>

        {error && (
          <Alert variant="destructive" className="rounded-2xl">
            <CircleAlert />
            <AlertTitle>That file did not work</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <div className="flex flex-col gap-3 rounded-2xl bg-muted/60 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-sm">
            <div className="font-semibold">No tracker handy?</div>
            <div className="text-muted-foreground">Try a sample tracker with a few rows that need a second look.</div>
          </div>
          <div className="flex shrink-0 gap-2">
            <Button variant="outline" size="sm" asChild>
              <a href={SAMPLE_TRACKER_URL} download>
                <Download /> Download
              </a>
            </Button>
            <Button variant="secondary" size="sm" onClick={onSample} disabled={reading}>
              <Upload /> Use the sample
            </Button>
          </div>
        </div>

        <PastImports projectId={projectId} />
      </div>
    </>
  )
}

function PastImports({ projectId }: { projectId: string }) {
  const { data: imports = [] } = useImports(projectId)
  const undo = useUndoImport()
  const [confirming, setConfirming] = useState<string | null>(null)
  if (!imports.length) return null

  const runUndo = (b: ImportSummary) =>
    undo.mutate(b.id, {
      onSuccess: () => {
        setConfirming(null)
        toast(`Import undone. ${b.issueIds.length} ${b.issueIds.length === 1 ? 'issue' : 'issues'} removed.`)
      },
      onError: (e) => toast.error('Undo failed', { description: e.message }),
    })

  return (
    <section aria-labelledby="past-imports" className="space-y-2">
      <h3 id="past-imports" className="flex items-center gap-2 font-display text-sm font-semibold">
        <History className="size-4 text-muted-foreground" /> Past imports
      </h3>
      <ul className="divide-y rounded-2xl border">
        {imports.map((b) => (
          <li key={b.id} className="flex flex-col gap-2 px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="truncate font-medium">{b.fileName}</div>
              <div className="text-xs text-muted-foreground">
                {b.issueIds.length} {b.issueIds.length === 1 ? 'issue' : 'issues'} by {b.importedByName} on {formatDate(b.importedAt.slice(0, 10))}
                {b.undoneAt && `. Undone by ${b.undoneByName} on ${formatDate(b.undoneAt.slice(0, 10))}`}
              </div>
            </div>
            {b.undoneAt ? (
              <span className="self-start rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground sm:self-center">Undone</span>
            ) : confirming === b.id ? (
              <div className="flex gap-2">
                <Button size="sm" variant="ghost" onClick={() => setConfirming(null)}>
                  Keep
                </Button>
                <Button size="sm" variant="destructive" onClick={() => runUndo(b)} disabled={undo.isPending}>
                  Remove {b.issueIds.length} {b.issueIds.length === 1 ? 'issue' : 'issues'}
                </Button>
              </div>
            ) : (
              <Button size="sm" variant="outline" className="self-start sm:self-center" onClick={() => setConfirming(b.id)}>
                Undo import
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

// ---------- Step 2: preview ----------

function PreviewStep({
  preview,
  projectCode,
  saving,
  onBack,
  onImport,
}: {
  preview: ImportPreview
  projectCode: string
  saving: boolean
  onBack: () => void
  onImport: () => void
}) {
  const [problemsOnly, setProblemsOnly] = useState(false)
  const ready = preview.rows.filter((r) => !rowHasErrors(r))
  const warned = preview.rows.filter(rowHasWarnings)
  const failed = preview.rows.filter(rowHasErrors)
  const blank = preview.skipped.filter((s) => s.reason === 'blank').length
  const example = preview.skipped.filter((s) => s.reason === 'example').length
  const rows = useMemo(() => (problemsOnly ? preview.rows.filter((r) => r.problems.length) : preview.rows), [preview.rows, problemsOnly])
  const switchId = useId()

  const skippedNote = [blank && `${blank} blank ${blank === 1 ? 'row' : 'rows'}`, example && 'the example row'].filter(Boolean).join(' and ')

  return (
    <>
      <DialogHeader className="border-b px-5 py-4 text-left sm:px-6">
        <DialogTitle className="font-display text-lg">
          Check the <span className="text-div-blue">import</span>
        </DialogTitle>
        <DialogDescription>
          {preview.fileName}, {preview.sheetName} tab, headers on row {preview.headerRow}.{skippedNote && ` Skipped ${skippedNote}.`}
        </DialogDescription>
      </DialogHeader>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Import summary" role="group">
          <Stat label="Ready to import" value={ready.length} />
          <Stat label="With warnings" value={warned.length} tone={warned.length ? 'orange' : undefined} />
          <Stat label="Will not import" value={failed.length} tone={failed.length ? 'red' : undefined} />
          <Stat label="New contacts" value={preview.newContacts.length} tone={preview.newContacts.length ? 'orange' : undefined} />
        </div>

        {preview.missingColumns.length > 0 && (
          <Alert className="mt-4 rounded-2xl">
            <AlertTriangle className="text-div-orange" />
            <AlertTitle>Some columns are missing</AlertTitle>
            <AlertDescription>{preview.missingColumns.join(', ')}. Those fields will be blank.</AlertDescription>
          </Alert>
        )}

        {preview.newContacts.length > 0 && (
          <p className="mt-4 flex items-start gap-2 rounded-2xl bg-div-orange/10 px-4 py-3 text-sm">
            <UserPlus className="mt-0.5 size-4 shrink-0 text-div-orange" />
            <span>
              <span className="font-semibold">{preview.newContacts.join(', ')}</span> {preview.newContacts.length === 1 ? 'is' : 'are'} not in the
              directory and will be added as outside {preview.newContacts.length === 1 ? 'contact' : 'contacts'} flagged for review.
            </span>
          </p>
        )}

        <div className="mt-4 mb-2 flex items-center justify-between gap-3">
          <span className="text-sm text-muted-foreground" aria-live="polite">
            {rows.length} of {preview.rows.length} rows
          </span>
          <div className="flex items-center gap-2">
            <Switch id={switchId} checked={problemsOnly} onCheckedChange={setProblemsOnly} />
            <Label htmlFor={switchId} className="text-sm">
              Only rows with problems
            </Label>
          </div>
        </div>

        <div className="overflow-hidden rounded-2xl border">
          <div className="hidden grid-cols-[3.5rem_5rem_minmax(0,1fr)_8.5rem_5.5rem_8rem_6rem] gap-3 border-b bg-muted/60 px-4 py-2 text-xs font-semibold text-muted-foreground md:grid">
            <span>Row</span>
            <span>Number</span>
            <span>Short description</span>
            <span>Status</span>
            <span>Priority</span>
            <span>Assigned to</span>
            <span>Due</span>
          </div>
          <ul aria-label="Rows to import" className="divide-y">
            {rows.map((r) => (
              <PreviewRow key={r.rowNumber} row={r} />
            ))}
          </ul>
        </div>
      </div>

      <DialogFooter className="flex-row items-center justify-between gap-2 border-t px-5 py-3 sm:justify-between sm:px-6">
        <Button variant="ghost" onClick={onBack} disabled={saving}>
          <ArrowLeft /> Another file
        </Button>
        <Button onClick={onImport} disabled={saving || ready.length === 0}>
          {saving && <Spinner />}
          Import {ready.length} {ready.length === 1 ? 'issue' : 'issues'} to {projectCode}
        </Button>
      </DialogFooter>
    </>
  )
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: 'orange' | 'red' }) {
  return (
    <div
      className={cn(
        'rounded-2xl border px-3 py-2',
        tone === 'orange' && 'border-div-orange/40 bg-div-orange/10',
        tone === 'red' && 'border-div-red/40 bg-div-red/10',
      )}
    >
      <div
        className={cn('font-display text-xl font-bold tabular-nums', tone === 'orange' && 'text-div-orange', tone === 'red' && 'text-div-red')}
      >
        {value}
      </div>
      <div className="text-xs text-muted-foreground">{label}</div>
    </div>
  )
}

function PreviewRow({ row }: { row: ImportRow }) {
  const error = rowHasErrors(row)
  const warn = rowHasWarnings(row)
  const flagged = (f: TrackerField) => row.problems.some((p) => p.field === f)
  const mark = (f: TrackerField) => flagged(f) && (error ? 'rounded bg-div-red/15 px-1' : 'rounded bg-div-orange/20 px-1')
  const assignee = row.assignee?.match?.name ?? row.people.find((p) => p.role === 'responsible')?.person.raw ?? ''

  return (
    <li
      aria-label={`Row ${row.rowNumber}`}
      data-state={error ? 'error' : warn ? 'warning' : 'ok'}
      className={cn('border-l-4 border-l-transparent px-4 py-3 text-sm', error && 'border-l-div-red bg-div-red/5', warn && 'border-l-div-orange bg-div-orange/5')}
    >
      <div className="grid grid-cols-[auto_1fr] items-baseline gap-x-3 gap-y-1 md:grid-cols-[3.5rem_5rem_minmax(0,1fr)_8.5rem_5.5rem_8rem_6rem] md:items-center">
        <span className="text-xs text-muted-foreground tabular-nums">
          <span className="md:hidden">Row </span>
          {row.rowNumber}
        </span>
        <span className={cn('text-xs font-semibold tabular-nums', mark('taskNum'))}>
          {row.seq !== null ? issueNumber(row.seq) : row.taskNum || 'None'}
        </span>
        <span className={cn('col-span-2 font-medium md:col-span-1', !row.title && 'text-muted-foreground italic', mark('title'))}>
          {row.title || 'No short description'}
        </span>
        <span className="col-span-2 flex flex-wrap items-center gap-1.5 md:contents">
          <span className={cn('md:block', mark('status'))}>
            <StatusBadge status={row.status} />
          </span>
          <span className={cn('md:block', mark('priority'))}>
            <PriorityBadge priority={row.priority} />
          </span>
          <span className={cn('truncate text-muted-foreground md:text-foreground', mark('assignee'))}>
            {assignee && <span className="md:hidden">· </span>}
            {assignee}
          </span>
          <span className={cn('text-muted-foreground tabular-nums md:text-foreground', mark('dueDate'))}>
            {row.dueDate ? (
              <>
                <span className="md:hidden">· Due </span>
                {formatDate(row.dueDate, 'MMM d')}
              </>
            ) : (
              <span className="text-muted-foreground max-md:hidden">None</span>
            )}
          </span>
        </span>
      </div>
      {row.problems.length > 0 && (
        <ul className="mt-2 space-y-1 md:pl-[calc(3.5rem+5rem+1.5rem)]">
          {row.problems.map((p, i) => (
            <li key={i} className={cn('flex items-start gap-1.5 text-xs', p.level === 'error' ? 'text-div-red' : 'text-[#a35a00] dark:text-div-orange')}>
              {p.level === 'error' ? <CircleAlert className="mt-px size-3.5 shrink-0" /> : <AlertTriangle className="mt-px size-3.5 shrink-0" />}
              {p.message}
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}
