import { useMutation } from '@tanstack/react-query'
import { CircleAlert, FileSpreadsheet } from 'lucide-react'
import { useId, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Spinner } from '@/components/ui/spinner'
import { importSchedule, previewScheduleImport, type ScheduleImportPlan } from '@/data/api'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/**
 * Admins load the FP Engineering Smartsheet export: past, current and future sprints. Every
 * count shows before anything is saved, new names can be left out, and loading the same file
 * again adds only what is new. Nobody gets an email or a notification.
 */
export function ImportScheduleDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [plan, setPlan] = useState<ScheduleImportPlan | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [leaveOut, setLeaveOut] = useState<Set<string>>(new Set())
  const [remove, setRemove] = useState(true)
  const [update, setUpdate] = useState(true)
  const read = useMutation({
    mutationFn: async (file: File) => previewScheduleImport(file.name, await file.arrayBuffer()),
    onSuccess: (p) => {
      setPlan(p)
      setLeaveOut(new Set())
      setRemove(true)
      setUpdate(true)
    },
    onError: (e) => setError(e instanceof Error ? e.message : 'Could not read that file'),
  })
  const close = (next: boolean) => {
    if (!next) {
      setPlan(null)
      setError(null)
    }
    onOpenChange(next)
  }
  const save = useMutation({
    mutationFn: (p: ScheduleImportPlan) => importSchedule(p, [...leaveOut], { remove, update }),
    onSuccess: (r) => {
      const parts = [plural(r.bookings, 'booking'), `${r.timeOff} time off`, plural(r.people, 'new person', 'new people'), plural(r.teams, 'new team')]
      if (r.removed) parts.push(`${r.removed} removed`)
      if (r.updated) parts.push(`${r.updated} updated`)
      const description = [r.alreadyThere ? `${r.alreadyThere} already there were left as they are.` : '', r.failed.length ? `Not added: ${r.failed.map((f) => f.name).join(', ')}.` : '']
        .filter(Boolean)
        .join(' ')
      ;(r.failed.length ? toast.warning : toast.success)(`Imported ${parts.join(', ')}`, { description: description || undefined })
      close(false)
    },
    onError: (e) => toast.error('The schedule was not imported', { description: e instanceof Error ? e.message : undefined }),
  })
  const counts = useMemo(() => {
    if (!plan) return null
    const left = (k: string) => leaveOut.has(k)
    return {
      bookings: plan.bookings.filter((b) => !b.exists && !left(b.personKey)).length,
      timeOff: plan.timeOff.filter((t) => !t.exists && !left(t.personKey)).length,
      already: plan.bookings.filter((b) => b.exists).length + plan.timeOff.filter((t) => t.exists).length,
      newPeople: plan.people.filter((p) => !p.userId && !left(p.key)).length,
      removed: remove ? plan.removed.length : 0,
      updated: update ? plan.updates.length : 0,
    }
  }, [plan, leaveOut, remove, update])
  const nothing = !!counts && !counts.bookings && !counts.timeOff && !counts.newPeople && !counts.removed && !counts.updated
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="flex max-h-[90dvh] flex-col gap-0 p-0 sm:max-w-2xl">
        <DialogHeader className="border-b px-5 py-4 text-left sm:px-6">
          <DialogTitle className="font-display text-lg">{plan ? 'Check the import' : 'Import the schedule'}</DialogTitle>
          <DialogDescription>
            {plan
              ? `${plan.fileName}. Nothing is saved until you import. Nobody gets an email or a notification.`
              : 'Export the FP Engineering sheet from Smartsheet (File, Export, Excel) and upload it here. You will see what it adds before anything is saved.'}
          </DialogDescription>
        </DialogHeader>
        {plan && counts ? (
          <PlanStep
            plan={plan}
            counts={counts}
            leaveOut={leaveOut}
            onToggle={(k) => setLeaveOut((s) => toggle(s, k))}
            remove={remove}
            onRemove={setRemove}
            update={update}
            onUpdate={setUpdate}
          />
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
          {plan ? (
            <>
              <Button variant="outline" onClick={() => setPlan(null)} disabled={save.isPending}>
                Choose another file
              </Button>
              <Button onClick={() => save.mutate(plan)} disabled={save.isPending || nothing}>
                {save.isPending && <Spinner />}
                {nothing ? 'Nothing new to import' : 'Import'}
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

function toggle(s: Set<string>, k: string) {
  const next = new Set(s)
  if (next.has(k)) next.delete(k)
  else next.add(k)
  return next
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
        <span className="font-display text-base font-semibold">{reading ? 'Reading the file' : 'Drop the Smartsheet export here or choose a file'}</span>
        <span className="text-sm text-muted-foreground">Sprints, teams, bookings, PTO and comp time. Loading the same file again adds only what is new.</span>
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="sr-only"
          aria-label="Schedule file"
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

function PlanStep({
  plan,
  counts,
  leaveOut,
  onToggle,
  remove,
  onRemove,
  update,
  onUpdate,
}: {
  plan: ScheduleImportPlan
  counts: { bookings: number; timeOff: number; already: number; newPeople: number }
  leaveOut: Set<string>
  onToggle: (key: string) => void
  remove: boolean
  onRemove: (on: boolean) => void
  update: boolean
  onUpdate: (on: boolean) => void
}) {
  const newPeople = plan.people.filter((p) => !p.userId)
  const matched = plan.people.filter((p) => p.userId)
  const tiles = [
    { label: 'Bookings', value: counts.bookings },
    { label: 'Time off', value: counts.timeOff },
    { label: 'New people', value: counts.newPeople },
    { label: 'New teams', value: plan.newTeams.length },
  ]
  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-5 sm:px-6">
      <p className="text-sm">
        {plan.sprints} sprints{plan.from && plan.to ? `, ${formatDate(plan.from)} to ${formatDate(plan.to)}` : ''}.
        {counts.already ? ` ${counts.already} rows were imported before and stay as they are.` : ''}
      </p>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-lg border p-3">
            <dt className="text-xs text-muted-foreground">{t.label}</dt>
            <dd className="font-display text-2xl font-semibold">{t.value}</dd>
          </div>
        ))}
      </dl>
      {plan.removed.length > 0 && (
        <section className="space-y-2">
          <div className="flex items-start gap-3">
            <Checkbox id="import-remove" checked={remove} onCheckedChange={(v) => onRemove(v === true)} className="mt-0.5" />
            <label htmlFor="import-remove" className="cursor-pointer">
              <span className="block text-sm font-medium">Remove {plural(plan.removed.length, 'row')} no longer in the sheet</span>
              <span className="block text-sm text-muted-foreground">
                An earlier import added these, and this file does not have them anymore: they were moved, renamed, given to someone else or deleted in
                Smartsheet. If one changed, its new version is in this import. Bookings made in the app are never removed.
              </span>
            </label>
          </div>
          <ul aria-label="No longer in the sheet" className="max-h-48 divide-y overflow-y-auto rounded-lg border">
            {plan.removed.map((r) => (
              <li key={r.id} className="px-3 py-2 text-sm">
                <span className="font-medium">{r.title}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {[r.person, r.kind === 'timeOff' ? 'Time off' : '', `${formatDate(r.start)} to ${formatDate(r.end)}`].filter(Boolean).join(', ')}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {plan.updates.length > 0 && (
        <section className="flex items-start gap-3">
          <Checkbox id="import-update" checked={update} onCheckedChange={(v) => onUpdate(v === true)} className="mt-0.5" />
          <label htmlFor="import-update" className="cursor-pointer">
            <span className="block text-sm font-medium">Update status and % complete on {plural(plan.updates.length, 'booking')}</span>
            <span className="block text-sm text-muted-foreground">
              {plan.updates
                .slice(0, 3)
                .map((u) => `${u.person}, ${u.title}: ${u.was.percentComplete === u.percentComplete ? `${u.was.status} to ${u.status}` : `${u.was.percentComplete}% to ${u.percentComplete}%`}`)
                .join('. ')}
              {plan.updates.length > 3 ? `, and ${plan.updates.length - 3} more.` : '.'}
            </span>
          </label>
        </section>
      )}
      {plan.newTeams.length > 0 && (
        <section className="space-y-1">
          <h3 className="text-sm font-medium">New teams</h3>
          <p className="text-sm text-muted-foreground">{plan.newTeams.join(', ')}. Pick each team's lead on the Setup page afterwards.</p>
        </section>
      )}
      {newPeople.length > 0 && (
        <section className="space-y-2">
          <div>
            <h3 className="text-sm font-medium">New people</h3>
            <p className="text-sm text-muted-foreground">
              Added with no email and sign in off, so nothing can reach them. Add their email later on the Setup page. Untick anyone who is not a person
              or should not be on the schedule: their rows are left out.
            </p>
          </div>
          <ul aria-label="New people" className="divide-y rounded-lg border">
            {newPeople.map((p) => {
              const id = `np-${p.key.replace(/\s/g, '-')}`
              return (
                <li key={p.key} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <Checkbox id={id} checked={!leaveOut.has(p.key)} onCheckedChange={() => onToggle(p.key)} />
                  <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
                    <span className="font-medium">{p.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {[p.teamName ?? 'No team', plural(p.rows, 'row')].join(', ')}
                    </span>
                  </label>
                </li>
              )
            })}
          </ul>
        </section>
      )}
      {matched.length > 0 && (
        <section className="space-y-1">
          <h3 className="text-sm font-medium">Already on the schedule</h3>
          <p className="text-sm text-muted-foreground">
            {matched.map((p) => (p.matchedName && p.matchedName !== p.name ? `${p.name} (as ${p.matchedName})` : p.name)).join(', ')}.
            {matched.some((p) => p.setsTeam) ? ' People with no team yet get the team they are on in the latest sprint.' : ''}
          </p>
        </section>
      )}
      {plan.skipped.length > 0 && (
        <details className="rounded-lg border px-3 py-2 text-sm">
          <summary className="cursor-pointer font-medium">{plural(plan.skipped.length, 'row')} left out</summary>
          <ul className="mt-2 space-y-1 text-muted-foreground">
            {plan.skipped.map((s, i) => (
              <li key={i}>
                Row {s.row}, {s.text}: {s.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
