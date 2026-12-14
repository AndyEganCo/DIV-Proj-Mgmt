import { useMutation } from '@tanstack/react-query'
import { CircleAlert, Download, FileSpreadsheet } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Spinner } from '@/components/ui/spinner'
import { getPeopleTemplate, importPeople, previewPeopleImport, type PeopleImportLine, type PeopleImportPreview } from '@/data/api'
import { cn } from '@/lib/utils'
import { downloadPeopleTemplate } from './peopleTemplate'

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** Admins add many people to the schedule from the Excel template. Every row shows before anything is saved. */
export function ImportPeopleDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [preview, setPreview] = useState<PeopleImportPreview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const read = useMutation({
    mutationFn: async (file: File) => previewPeopleImport(file.name, await file.arrayBuffer()),
    onSuccess: (p) => setPreview(p),
    onError: (e) => setError(e instanceof Error ? e.message : 'Could not read that file'),
  })
  const template = useMutation({
    mutationFn: async () => downloadPeopleTemplate(await getPeopleTemplate()),
    onError: () => toast.error('Could not make the template'),
  })
  const close = (next: boolean) => {
    if (!next) {
      setPreview(null)
      setError(null)
    }
    onOpenChange(next)
  }
  const save = useMutation({
    mutationFn: (p: PeopleImportPreview) => importPeople(p),
    onSuccess: ({ added, failed }) => {
      if (failed.length)
        toast.warning(`${plural(added, 'person', 'people')} added, ${failed.length} not added`, {
          description: failed
            .slice(0, 3)
            .map((f) => `Row ${f.row}: ${f.reason}`)
            .join('. '),
        })
      else toast.success(`${plural(added, 'person', 'people')} added. Sign in stays off until you turn it on.`)
      close(false)
    },
    onError: (e) => toast.error('Nobody was added', { description: e instanceof Error ? e.message : undefined }),
  })
  const adding = preview?.lines.filter((l) => l.action === 'add').length ?? 0
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="flex max-h-[90dvh] flex-col gap-0 p-0 sm:max-w-2xl">
        <DialogHeader className="border-b px-5 py-4 text-left sm:px-6">
          <DialogTitle className="font-display text-lg">{preview ? 'Check the people' : 'Add people from Excel'}</DialogTitle>
          <DialogDescription>
            {preview
              ? `${preview.fileName}. Nothing is saved until you add them. Sign in stays off and nobody gets an email.`
              : 'Download the template, add one row per person, then upload it here. You will see every row before anything is saved.'}
          </DialogDescription>
        </DialogHeader>
        {preview ? (
          <PreviewStep preview={preview} />
        ) : (
          <PickStep
            reading={read.isPending}
            error={error}
            onTemplate={() => template.mutate()}
            onFile={(f) => {
              setError(null)
              read.mutate(f)
            }}
          />
        )}
        <DialogFooter className="border-t px-5 py-3 sm:px-6">
          {preview ? (
            <>
              <Button variant="outline" onClick={() => setPreview(null)} disabled={save.isPending}>
                Choose another file
              </Button>
              <Button onClick={() => save.mutate(preview)} disabled={save.isPending || !adding}>
                {save.isPending && <Spinner />}
                {adding ? `Add ${plural(adding, 'person', 'people')}` : 'Nobody to add'}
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

function PickStep({ reading, error, onTemplate, onFile }: { reading: boolean; error: string | null; onTemplate: () => void; onFile: (file: File) => void }) {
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
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
        <div className="text-sm">
          <div className="font-medium">Template</div>
          <div className="text-muted-foreground">Name, email, title, team, holidays, region and phone. The Notes sheet lists the allowed values.</div>
        </div>
        <Button variant="outline" size="sm" onClick={onTemplate}>
          <Download /> Download template
        </Button>
      </div>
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
        <span className="font-display text-base font-semibold">{reading ? 'Reading the file' : 'Drop the filled template here or choose a file'}</span>
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="sr-only"
          aria-label="People file"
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

const ACTION_LABEL: Record<PeopleImportLine['action'], string> = { add: 'New', skip: 'Skip', error: 'Fix' }
const ACTION_CLASS: Record<PeopleImportLine['action'], string> = {
  add: 'bg-div-blue/10 text-div-blue-deep dark:text-div-blue',
  skip: 'bg-muted text-muted-foreground',
  error: 'bg-div-red/10 text-div-red',
}

function PreviewStep({ preview }: { preview: PeopleImportPreview }) {
  const count = (a: PeopleImportLine['action']) => preview.lines.filter((l) => l.action === a).length
  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-5 sm:px-6">
      <dl className="grid grid-cols-3 gap-2">
        {(['add', 'skip', 'error'] as const).map((a) => (
          <div key={a} className="rounded-lg border p-3">
            <dt className="text-xs text-muted-foreground">{ACTION_LABEL[a]}</dt>
            <dd className={cn('font-display text-2xl font-semibold', a === 'error' && count(a) > 0 && 'text-div-red')}>{count(a)}</dd>
          </div>
        ))}
      </dl>
      {count('error') > 0 && (
        <p className="text-sm text-muted-foreground">Rows marked Fix are left out. Correct them in the file and upload it again to add them.</p>
      )}
      <ul aria-label="People in the file" className="divide-y rounded-lg border">
        {preview.lines.map((l) => (
          <li key={l.row} className="flex items-start gap-3 px-3 py-2.5 text-sm">
            <span className={cn('mt-0.5 shrink-0 rounded-md px-1.5 py-0.5 text-xs font-medium', ACTION_CLASS[l.action])}>{ACTION_LABEL[l.action]}</span>
            <div className="min-w-0 flex-1">
              <div className="truncate font-medium">{l.person.name || 'No name'}</div>
              <div className="truncate text-xs text-muted-foreground">
                {[l.person.email, l.person.title, l.teamName || 'No team', l.person.holidaySet === 'IN' ? 'India holidays' : 'US holidays'].filter(Boolean).join(', ')}
              </div>
              {l.reason && (
                <div className={cn('text-xs', l.action === 'error' ? 'text-div-red' : 'text-muted-foreground')}>
                  Row {l.row}: {l.reason}
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
