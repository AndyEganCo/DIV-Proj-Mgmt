import { useMutation } from '@tanstack/react-query'
import { CircleAlert, FileSpreadsheet, Upload } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Spinner } from '@/components/ui/spinner'
import { importProjects, isAdmin, previewProjectImport, TEAM_SLOT_LABEL, type ProjectImportLine, type ProjectImportPreview } from '@/data/api'
import { cn } from '@/lib/utils'

/** Admins add or update projects from a D365 Projects export. */
export function ImportProjectsButton({ variant = 'default' }: { variant?: 'default' | 'outline' }) {
  const [open, setOpen] = useState(false)
  if (!isAdmin()) return null
  return (
    <>
      <Button variant={variant} onClick={() => setOpen(true)}>
        <Upload />
        <span className="max-sm:sr-only">Import from D365</span>
      </Button>
      <ImportProjectsDialog open={open} onOpenChange={setOpen} />
    </>
  )
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function ImportProjectsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [preview, setPreview] = useState<ProjectImportPreview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const read = useMutation({
    mutationFn: async (file: File) => previewProjectImport(file.name, await file.arrayBuffer()),
    onSuccess: (p) => setPreview(p),
    onError: (e) => setError(e instanceof Error ? e.message : 'Could not read that file'),
  })
  const save = useMutation({
    mutationFn: (p: ProjectImportPreview) => importProjects(p),
    onSuccess: ({ added, updated, teamChanges }) => {
      const parts = [added && `${plural(added, 'project')} added`, updated && `${plural(updated, 'project')} updated`, teamChanges && `${plural(teamChanges, 'person', 'people')} put on teams`].filter(Boolean)
      toast.success(parts.length ? parts.join(', ') : 'Nothing to change')
      close(false)
    },
    onError: (e) => toast.error('Nothing was imported', { description: e instanceof Error ? e.message : undefined }),
  })
  const close = (next: boolean) => {
    if (!next) {
      setPreview(null)
      setError(null)
    }
    onOpenChange(next)
  }
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="flex max-h-[90dvh] flex-col gap-0 p-0 sm:max-w-2xl">
        <DialogHeader className="border-b px-5 py-4 text-left sm:px-6">
          <DialogTitle className="font-display text-lg">{preview ? 'Check the import' : 'Import projects from D365'}</DialogTitle>
          <DialogDescription>
            {preview
              ? `${preview.fileName}. Projects are matched on the D365 Project ID. The PM, PC and design engineer (EOR) named in D365 join each team. Nobody is removed and issues are never changed.`
              : 'In D365 open Projects > All projects, filter to the jobs you want and choose Export to Excel. Upload that file here. You will see every row before anything is saved.'}
          </DialogDescription>
        </DialogHeader>
        {preview ? (
          <PreviewStep preview={preview} />
        ) : (
          <PickStep
            reading={read.isPending}
            error={error}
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
              <Button onClick={() => save.mutate(preview)} disabled={save.isPending || !preview.lines.some((l) => l.action === 'add' || l.action === 'update' || l.team?.length)}>
                {save.isPending && <Spinner />}
                {importLabel(preview.lines)}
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

function importLabel(lines: ProjectImportLine[]) {
  const add = lines.filter((l) => l.action === 'add').length
  const update = lines.filter((l) => l.action === 'update').length
  const people = lines.reduce((n, l) => n + (l.team?.length ?? 0), 0)
  if (!add && !update) return people ? `Add ${plural(people, 'person', 'people')} to teams` : 'Nothing to import'
  if (add && update) return `Add ${add}, update ${update}`
  return add ? `Add ${plural(add, 'project')}` : `Update ${plural(update, 'project')}`
}

function PickStep({ reading, error, onFile }: { reading: boolean; error: string | null; onFile: (file: File) => void }) {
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
          We use Project ID, Project name, Customer name, status, stage, coordinator, program manager, design engineer and dates. Contract values stay in D365. To bring in the EOR, add the Design engineer column to the All projects grid before you export.
        </span>
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="sr-only"
          aria-label="D365 Projects export"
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

const ACTION_LABEL: Record<ProjectImportLine['action'], string> = { add: 'New', update: 'Update', same: 'No change', skip: 'Skip' }
const ACTION_CLASS: Record<ProjectImportLine['action'], string> = {
  add: 'bg-div-blue/10 text-div-blue-deep dark:text-div-blue',
  update: 'bg-div-blue/10 text-div-blue-deep dark:text-div-blue',
  same: 'bg-muted text-muted-foreground',
  skip: 'bg-div-red/10 text-div-red',
}

function PreviewStep({ preview }: { preview: ProjectImportPreview }) {
  const count = (a: ProjectImportLine['action']) => preview.lines.filter((l) => l.action === a).length
  const joins = preview.lines.flatMap((l) => l.team ?? [])
  const missing = new Map<string, { name: string; slot: string; reason: string; projects: number }>()
  for (const u of preview.lines.flatMap((l) => l.unmatched ?? [])) {
    const key = `${u.slot}|${u.name}`
    const seen = missing.get(key)
    if (seen) seen.projects++
    else missing.set(key, { name: u.name, slot: TEAM_SLOT_LABEL[u.slot], reason: u.reason, projects: 1 })
  }
  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-5 sm:px-6">
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {(['add', 'update', 'same', 'skip'] as const).map((a) => (
          <div key={a} className="rounded-lg border p-3">
            <dt className="text-xs text-muted-foreground">{ACTION_LABEL[a]}</dt>
            <dd className={cn('font-display text-2xl font-semibold', a === 'skip' && count(a) > 0 && 'text-div-red')}>{count(a)}</dd>
          </div>
        ))}
      </dl>
      <div className="rounded-lg border p-3 text-sm">
        <div className="font-medium">Project teams</div>
        <p className="text-muted-foreground">
          {joins.length
            ? `${plural(joins.filter((j) => j.kind === 'add').length, 'person', 'people')} join a team${joins.some((j) => j.kind === 'role') ? `, ${plural(joins.filter((j) => j.kind === 'role').length, 'role')} set on people already there` : ''}: ${(['pm', 'pc', 'eor'] as const)
                .map((slot) => [slot, joins.filter((j) => j.slot === slot).length] as const)
                .filter(([, n]) => n)
                .map(([slot, n]) => `${n} ${TEAM_SLOT_LABEL[slot]}`)
                .join(', ')}.`
            : 'Everyone D365 names is already on their team.'}
        </p>
        {missing.size > 0 && (
          <div className="mt-2">
            <div className="text-xs font-medium text-div-orange">Not matched to anyone, so not added. Check their name in Admin, then import again.</div>
            <ul aria-label="Names not matched" className="mt-1 space-y-0.5 text-xs text-muted-foreground">
              {[...missing.values()].map((m) => (
                <li key={`${m.slot}-${m.name}`}>
                  {m.slot} {m.name}: {m.reason} ({plural(m.projects, 'project')})
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <ul aria-label="Rows in the export" className="divide-y rounded-lg border">
        {preview.lines.map((l) => (
          <li key={`${l.row}-${l.number}`} className="flex items-start gap-3 px-3 py-2.5 text-sm">
            <span className={cn('mt-0.5 shrink-0 rounded-md px-1.5 py-0.5 text-xs font-medium', ACTION_CLASS[l.action])}>{ACTION_LABEL[l.action]}</span>
            <div className="min-w-0 flex-1">
              <div className="font-mono text-xs text-muted-foreground">{l.number || `Row ${l.row}`}</div>
              <div className="truncate font-medium">{l.name || 'No name'}</div>
              <div className="truncate text-xs text-muted-foreground">{l.customerName}</div>
              {l.reason && <div className="text-xs text-div-red">Row {l.row}: {l.reason}</div>}
              {l.changes && <div className="text-xs text-muted-foreground">Changes: {l.changes.join(', ')}</div>}
              {l.team?.length ? (
                <div className="text-xs text-muted-foreground">Team: {l.team.map((t) => `${t.name} (${TEAM_SLOT_LABEL[t.slot]}${t.kind === 'role' ? ', already on team' : ''})`).join(', ')}</div>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
