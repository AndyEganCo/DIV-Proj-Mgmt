import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { UserAvatar } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import {
  describeRequestChanges,
  MAX_DAYS_NEEDED,
  projectOptionLabel,
  requestAskText,
  suggestRequestDates,
  validateRequest,
  workingDaysIn,
  type RequestChanges,
  type RequestView,
} from '@/data/api'
import { WORK_TYPES, type ISODate, type WorkType } from '@/data/types'
import { formatDate, todayISO } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { BookingSuggestion } from '@/features/assistant/BookingSuggestion'
import { ALLOCATIONS, LoadBar, loadSummary } from '../capacity/FindFree'
import { useApproveRequest, useCandidates, useCreateRequest, useDeclineRequest, useRequestProjects } from '../capacity/hooks'

const label = 'grid gap-1 text-xs font-semibold text-muted-foreground [&>div]:w-full'

export function NewRequestDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-xl sm:max-w-lg">
        {open && <NewRequestForm onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function NewRequestForm({ onDone }: { onDone: () => void }) {
  const { data: projects = [] } = useRequestProjects()
  const create = useCreateRequest()
  const [projectId, setProjectId] = useState('')
  const [workType, setWorkType] = useState<WorkType>('CD DI')
  const [dueBy, setDueBy] = useState<ISODate>('')
  const [days, setDays] = useState('5')
  const [allocation, setAllocation] = useState(100)
  const [notes, setNotes] = useState('')
  const input = { projectId, workType, dueBy: dueBy || null, daysNeeded: Number(days), allocation, notes }
  const error = validateRequest(input)

  return (
    <>
      <DialogHeader>
        <DialogTitle className="font-display">Request engineering time</DialogTitle>
        <DialogDescription>The director of engineering picks who to book and you hear back here and by email.</DialogDescription>
      </DialogHeader>
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (error) return
          create.mutate(input, {
            onSuccess: (r) => {
              toast.success(`Request sent for ${r.project.code} ${r.workType}`)
              onDone()
            },
          })
        }}
      >
        <label className={label}>
          Project
          <SearchSelect value={projectId} onChange={(e) => setProjectId(e.target.value)} required>
            <SearchSelectOption value="">Pick a project</SearchSelectOption>
            {projects.map((p) => (
              <SearchSelectOption key={p.id} value={p.id} keywords={p.client?.name}>
                {projectOptionLabel(p)}
              </SearchSelectOption>
            ))}
          </SearchSelect>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className={label}>
            Work type
            <SearchSelect value={workType} onChange={(e) => setWorkType(e.target.value as WorkType)}>
              {WORK_TYPES.filter((w) => w !== 'No Travel').map((w) => (
                <SearchSelectOption key={w} value={w}>
                  {w}
                </SearchSelectOption>
              ))}
            </SearchSelect>
          </label>
          <label className={label}>
            Allocation
            <SearchSelect value={allocation} onChange={(e) => setAllocation(Number(e.target.value))}>
              {ALLOCATIONS.map((a) => (
                <SearchSelectOption key={a} value={a}>
                  {a}%
                </SearchSelectOption>
              ))}
            </SearchSelect>
          </label>
          <label className={label}>
            Due by
            <Input type="date" value={dueBy} min={todayISO()} onChange={(e) => setDueBy(e.target.value)} />
          </label>
          <label className={label}>
            Expected days needed
            <Input type="number" inputMode="numeric" min={1} max={MAX_DAYS_NEEDED} step={1} value={days} onChange={(e) => setDays(e.target.value)} />
          </label>
        </div>
        <label className={label}>
          Note for the director
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="DI package for the main room after the handoff meeting" rows={3} />
        </label>
        <p className="text-xs text-muted-foreground" aria-live="polite">
          {projectId && error
            ? error
            : !error
              ? `${input.daysNeeded} working ${input.daysNeeded === 1 ? 'day' : 'days'} at ${allocation}%, ${dueBy ? `done by ${formatDate(dueBy, 'EEE, MMM d')}` : 'no due date'}. The director picks the dates.`
              : ''}
        </p>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
          <Button type="submit" disabled={!!error || create.isPending}>
            Send request
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}

export function ApproveDialog({ request, onOpenChange }: { request: RequestView | null; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={!!request} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto rounded-xl sm:max-w-lg">
        {request && <ApproveForm key={request.id} request={request} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function ApproveForm({ request: r, onDone }: { request: RequestView; onDone: () => void }) {
  const { data: projects = [] } = useRequestProjects()
  // Every detail of the request can change before booking
  const [projectId, setProjectId] = useState(r.projectId)
  const [workType, setWorkType] = useState<WorkType>(r.workType)
  // Start from dates that finish by the due date, using the days needed
  const suggested = useMemo(() => suggestRequestDates(r), [r])
  const [start, setStart] = useState<ISODate>(suggested.start)
  const [end, setEnd] = useState<ISODate>(suggested.end)
  const [allocation, setAllocation] = useState(r.allocation)
  const [notes, setNotes] = useState(r.notes)
  const edits = useMemo<RequestChanges>(() => {
    const e: RequestChanges = {}
    if (projectId !== r.projectId) e.projectId = projectId
    if (workType !== r.workType) e.workType = workType
    if ((start || null) !== r.start) e.start = start || null
    if ((end || null) !== r.end) e.end = end || null
    if (allocation !== r.allocation) e.allocation = allocation
    if (notes.trim() !== r.notes.trim()) e.notes = notes
    return e
  }, [projectId, workType, start, end, allocation, notes, r])
  const rankEdits = useMemo<RequestChanges>(
    () => (start && end && end >= start ? { start, end, workType, allocation } : { workType, allocation }),
    [start, end, workType, allocation],
  )
  const { data = [], isLoading } = useCandidates(r.id, rankEdits)
  const approve = useApproveRequest()
  const [showAll, setShowAll] = useState(false)
  const [userId, setUserId] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const list = useMemo(() => (showAll ? data : data.filter((p) => p.skillMatch)), [data, showAll])
  const picked = data.find((p) => p.user.id === userId)
  const next = { ...r, ...edits, start: start || null, end: end || null, notes }
  const changes = describeRequestChanges({ projects }, r, next)
  const late = !!r.dueBy && !!end && end > r.dueBy
  const dateError = !start || !end ? 'Put dates on it to book' : end < start ? 'End date is before the start date' : null
  const code = projects.find((p) => p.id === projectId)?.code ?? r.project.code

  return (
    <>
      <DialogHeader>
        <DialogTitle className="font-display">
          Book {workType} for {code}
        </DialogTitle>
        <DialogDescription>
          {r.requestedBy.name} asked for {requestAskText(r).toLowerCase()}, at {r.allocation}%. Change anything below, then pick who to book.
        </DialogDescription>
      </DialogHeader>
      <fieldset className="grid gap-3 rounded-lg border p-3" aria-label="Request details">
        <legend className="px-1 text-xs font-semibold text-muted-foreground">Request details</legend>
        <label className={label}>
          Project
          <SearchSelect value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            {!projects.some((p) => p.id === r.projectId) && <SearchSelectOption value={r.projectId}>{projectOptionLabel(r.project)}</SearchSelectOption>}
            {projects.map((p) => (
              <SearchSelectOption key={p.id} value={p.id} keywords={p.client?.name}>
                {projectOptionLabel(p)}
              </SearchSelectOption>
            ))}
          </SearchSelect>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className={label}>
            Work type
            <SearchSelect value={workType} onChange={(e) => setWorkType(e.target.value as WorkType)}>
              {WORK_TYPES.filter((w) => w !== 'No Travel').map((w) => (
                <SearchSelectOption key={w} value={w}>
                  {w}
                </SearchSelectOption>
              ))}
            </SearchSelect>
          </label>
          <label className={label}>
            Allocation
            <SearchSelect value={allocation} onChange={(e) => setAllocation(Number(e.target.value))}>
              {[...new Set([...ALLOCATIONS, r.allocation])]
                .sort((a, b) => a - b)
                .map((a) => (
                  <SearchSelectOption key={a} value={a}>
                    {a}%
                  </SearchSelectOption>
                ))}
            </SearchSelect>
          </label>
          <label className={label}>
            Start
            <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
          </label>
          <label className={label}>
            End
            <Input type="date" value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} />
          </label>
        </div>
        {start && end && end >= start && (
          <p className={cn('text-xs', late ? 'text-div-red' : 'text-muted-foreground')} aria-live="polite">
            {workingDaysIn({ start, end })} working days
            {r.daysNeeded ? ` of ${r.daysNeeded} asked` : ''}
            {r.dueBy ? (late ? `, ends after the ${formatDate(r.dueBy, 'MMM d')} due date` : `, done by the ${formatDate(r.dueBy, 'MMM d')} due date`) : ''}
          </p>
        )}
        <label className={label}>
          Notes
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
        </label>
        {changes.length > 0 && (
          <div className="text-xs" aria-live="polite">
            <span className="font-semibold">{r.requestedBy.name} will see: </span>
            <span className="text-muted-foreground">{changes.join('. ')}</span>
          </div>
        )}
      </fieldset>
      <BookingSuggestion
        requestId={r.id}
        selectedId={userId}
        onUse={(id) => {
          setUserId(id)
          setShowAll(true)
        }}
      />
      {isLoading ? (
        <Skeleton className="h-48 rounded-lg" />
      ) : (
        <div role="radiogroup" aria-label="Who to book" className="max-h-[22rem] divide-y overflow-y-auto rounded-lg border">
          {list.map((p) => {
            const selected = p.user.id === userId
            return (
              <button
                key={p.user.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setUserId(p.user.id)}
                className={cn(
                  'grid w-full grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-1.5 px-3 py-2.5 text-left transition hover:bg-muted/60',
                  selected && 'bg-div-blue/10 ring-2 ring-div-blue ring-inset hover:bg-div-blue/10',
                )}
              >
                <UserAvatar user={p.user} className="size-8" />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">{p.user.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {p.user.title}
                    {!p.skillMatch && `, no ${workType} on file`}
                  </span>
                </span>
                <span className="text-right">
                  <span
                    className={cn(
                      'block font-display text-sm font-bold tabular-nums',
                      p.fits ? 'text-div-blue-deep dark:text-div-blue' : 'text-div-red',
                    )}
                  >
                    {p.load.availableDays ? `${p.projectedPct}% after` : 'Out'}
                  </span>
                  <span className="block text-[11px] text-muted-foreground">{loadSummary(p)}</span>
                </span>
                <span className="col-span-3">
                  <LoadBar person={p} />
                </span>
              </button>
            )
          })}
          {list.length === 0 && <div className="px-4 py-6 text-center text-sm text-muted-foreground">No one has {workType} on file.</div>}
        </div>
      )}
      <button type="button" className="justify-self-start text-xs font-semibold text-div-blue-deep hover:underline dark:text-div-blue" onClick={() => setShowAll((v) => !v)}>
        {showAll ? `Only people with ${workType}` : 'Show everyone on the schedule'}
      </button>
      {picked && !picked.fits && !dateError && (
        <p className="rounded-lg bg-div-red/10 px-3 py-2 text-xs text-div-red">
          {picked.load.availableDays ? `${picked.user.name} would be at ${picked.projectedPct}% for these dates.` : `${picked.user.name} is out for these dates.`} You can
          still book them.
        </p>
      )}
      <label className={label}>
        Note to {picked ? picked.user.name.split(' ')[0] : 'the engineer'} (optional)
        <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ping Marcus for the room list" />
      </label>
      <DialogFooter className="items-center">
        {dateError && (
          <span className="mr-auto text-xs text-muted-foreground" aria-live="polite">
            {dateError}
          </span>
        )}
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button
          disabled={!userId || !!dateError || approve.isPending}
          onClick={() =>
            approve.mutate(
              { id: r.id, userId: userId!, note, edits },
              {
                onSuccess: () => {
                  toast.success(`${picked?.user.name} booked on ${code} ${workType}${changes.length ? ', with your changes' : ''}`)
                  onDone()
                },
              },
            )
          }
        >
          {picked ? `Book ${picked.user.name.split(' ')[0]}` : 'Book'}
        </Button>
      </DialogFooter>
    </>
  )
}

export function DeclineDialog({ request, onOpenChange }: { request: RequestView | null; onOpenChange: (open: boolean) => void }) {
  const decline = useDeclineRequest()
  const [reason, setReason] = useState('')
  return (
    <Dialog
      open={!!request}
      onOpenChange={(o) => {
        if (!o) setReason('')
        onOpenChange(o)
      }}
    >
      <DialogContent className="rounded-xl">
        {request && (
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              decline.mutate(
                { id: request.id, reason },
                {
                  onSuccess: () => {
                    toast.success(`Declined. ${request.requestedBy.name} has been told.`)
                    setReason('')
                    onOpenChange(false)
                  },
                },
              )
            }}
          >
            <DialogHeader>
              <DialogTitle className="font-display">
                Decline {request.workType} for {request.project.code}
              </DialogTitle>
              <DialogDescription>Tell {request.requestedBy.name} why and what would work instead.</DialogDescription>
            </DialogHeader>
            <label className={label}>
              Reason
              <Textarea autoFocus required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="No DE has room that sprint. Can it move a week?" />
            </label>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                Back
              </Button>
              <Button type="submit" disabled={!reason.trim() || decline.isPending}>
                Decline request
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
