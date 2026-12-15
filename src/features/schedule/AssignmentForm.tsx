import { AlertTriangle, CheckCircle2 } from 'lucide-react'
import { useId, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { overbookedWeeks, overbookingMessage, projectOptionLabel, saysNoTravel, taskTitle, workingDaysIn, type AssignmentInput, type ScheduleBoard } from '@/data/api'
import { WORK_TYPES, type Id, type WorkType } from '@/data/types'
import { cn, joinParts } from '@/lib/utils'

export type AssignmentDraft = Omit<AssignmentInput, 'title' | 'notes'> & { title: string; notes: string }

const QUICK_ALLOCATIONS = [25, 50, 75, 100]

function FormRow({ label, htmlFor, children, className }: { label: string; htmlFor?: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn('space-y-1.5 [&>[data-slot=search-select]]:w-full', className)}>
      <Label htmlFor={htmlFor} className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        {label}
      </Label>
      {children}
    </div>
  )
}

/**
 * Book or edit an assignment. Checks the person's load as you type and warns
 * inline when the booking would take them past 100 percent.
 */
export function AssignmentForm({
  board,
  initial,
  editingId,
  submitLabel,
  saving,
  onSubmit,
  onCancel,
}: {
  board: ScheduleBoard
  initial: AssignmentDraft
  /** The booking being edited, so it is not counted twice in the load check */
  editingId?: Id
  submitLabel: string
  saving?: boolean
  onSubmit: (draft: AssignmentDraft) => void
  onCancel: () => void
}) {
  const [d, setD] = useState<AssignmentDraft>(initial)
  const set = <K extends keyof AssignmentDraft>(key: K, value: AssignmentDraft[K]) => setD((x) => ({ ...x, [key]: value }))
  const uid = useId()
  const f = (name: string) => `${uid}-${name}`

  const person = board.bookable.find((p) => p.id === d.userId)
  const project = board.projects.find((p) => p.id === d.projectId)
  const datesValid = !!d.start && !!d.end && d.end >= d.start
  const allocationValid = d.allocation >= 5 && d.allocation <= 100
  const error = !datesValid ? (d.start && d.end ? 'End date is before the start date' : 'Pick a start and end date') : !allocationValid ? 'Allocation must be between 5 and 100 percent' : null

  const warning = useMemo(() => {
    if (!person || !datesValid || !allocationValid) return null
    const timeOff = board.timeOff.filter((t) => t.userId === person.id)
    return overbookingMessage(overbookedWeeks(person, { id: editingId, start: d.start, end: d.end, allocation: d.allocation }, board.assignments, timeOff))
  }, [board, person, editingId, d.start, d.end, d.allocation, datesValid, allocationValid])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!error) onSubmit(d)
  }

  return (
    <form onSubmit={submit} className="space-y-4" aria-label="Assignment">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FormRow label="Person" htmlFor={f('person')} className="sm:col-span-2">
          <SearchSelect id={f('person')} value={d.userId} onChange={(e) => set('userId', e.target.value)} className="w-full">
            {board.bookable.map((p) => (
              <SearchSelectOption key={p.id} value={p.id}>
                {joinParts([p.name, p.title])}
              </SearchSelectOption>
            ))}
          </SearchSelect>
        </FormRow>
        <FormRow label="Project" htmlFor={f('project')} className="sm:col-span-2">
          <SearchSelect id={f('project')} value={d.projectId ?? ''} onChange={(e) => set('projectId', e.target.value || null)} className="w-full">
            <SearchSelectOption value="">Internal work, no project</SearchSelectOption>
            {board.projects.map((p) => (
              <SearchSelectOption key={p.id} value={p.id}>
                {projectOptionLabel(p)}
              </SearchSelectOption>
            ))}
          </SearchSelect>
        </FormRow>
        <FormRow label="Work type" htmlFor={f('type')}>
          <SearchSelect id={f('type')} value={d.workType} onChange={(e) => set('workType', e.target.value as WorkType)} className="w-full">
            {WORK_TYPES.map((w) => (
              <SearchSelectOption key={w} value={w}>
                {w}
              </SearchSelectOption>
            ))}
          </SearchSelect>
        </FormRow>
        <FormRow label="Booking name" htmlFor={f('title')}>
          <Input id={f('title')} value={d.title} onChange={(e) => {
              const title = e.target.value
              // Typing "No Travel" makes it a No travel entry
              setD((x) => (saysNoTravel(title) ? { ...x, title, workType: 'No Travel', onSite: false } : { ...x, title }))
            }} placeholder={taskTitle(project, d.workType)} />
        </FormRow>
        <FormRow label="Start" htmlFor={f('start')}>
          <Input id={f('start')} type="date" value={d.start} onChange={(e) => set('start', e.target.value)} />
        </FormRow>
        <FormRow label="End" htmlFor={f('end')}>
          <Input id={f('end')} type="date" value={d.end} min={d.start} onChange={(e) => set('end', e.target.value)} />
        </FormRow>
      </div>

      <FormRow label="Allocation" htmlFor={f('allocation')}>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-full bg-muted p-0.5" role="group" aria-label="Quick allocation">
            {QUICK_ALLOCATIONS.map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={d.allocation === n}
                onClick={() => set('allocation', n)}
                className={cn(
                  'rounded-full px-3 py-1 text-xs font-semibold text-muted-foreground tabular-nums transition',
                  d.allocation === n && 'bg-background text-foreground shadow-sm',
                )}
              >
                {n}%
              </button>
            ))}
          </div>
          <div className="relative w-24">
            <Input
              id={f('allocation')}
              type="number"
              inputMode="numeric"
              min={5}
              max={100}
              step={5}
              value={Number.isNaN(d.allocation) ? '' : d.allocation}
              onChange={(e) => set('allocation', e.target.valueAsNumber)}
              className="pr-7 tabular-nums"
            />
            <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-muted-foreground">%</span>
          </div>
        </div>
      </FormRow>

      <div className="flex items-center justify-between gap-3 rounded-2xl bg-muted/60 px-4 py-3">
        <Label htmlFor={f('onsite')} className="flex-col items-start gap-0.5">
          <span className="text-sm font-semibold">On site</span>
          <span className="text-xs font-normal text-muted-foreground">Travel to the venue for this work</span>
        </Label>
        <Switch id={f('onsite')} checked={d.onSite} onCheckedChange={(v) => set('onSite', v)} />
      </div>

      <FormRow label="Notes" htmlFor={f('notes')}>
        <Textarea id={f('notes')} value={d.notes} onChange={(e) => set('notes', e.target.value)} rows={3} placeholder="Scope, site contact, anything the engineer should know" />
      </FormRow>

      {error ? (
        <p className="text-sm text-div-red" role="alert">
          {error}
        </p>
      ) : warning ? (
        <div role="alert" className="flex items-start gap-2 rounded-2xl border border-div-red/40 bg-div-red/10 px-3 py-2.5 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-div-red" />
          <div>
            <div className="font-semibold text-div-red">{warning}</div>
            <div className="text-xs text-muted-foreground">{person?.name} has other work booked. You can still save, or lower the allocation.</div>
          </div>
        </div>
      ) : (
        person && (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <CheckCircle2 className="size-4 text-div-capri" />
            Fits {person.name.split(' ')[0]}'s schedule. {workingDaysIn(d)} working days.
          </p>
        )
      )}

      <div className="flex flex-wrap gap-2 pt-1">
        <Button type="submit" disabled={!!error || saving}>
          {warning ? `${submitLabel} anyway` : submitLabel}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
