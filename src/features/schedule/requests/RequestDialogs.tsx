import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { UserAvatar } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { validateRequest, workingDaysIn, type RequestView } from '@/data/api'
import { WORK_TYPES, type ISODate, type WorkType } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { BookingSuggestion } from '@/features/assistant/BookingSuggestion'
import { ALLOCATIONS, LoadBar, loadSummary } from '../capacity/FindFree'
import { useApproveRequest, useCandidates, useCreateRequest, useDeclineRequest, useRequestProjects } from '../capacity/hooks'

const label = 'grid gap-1 text-xs font-semibold text-muted-foreground [&>div]:w-full'

export function NewRequestDialog({
  open,
  onOpenChange,
  defaultRange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  defaultRange: { start: ISODate; end: ISODate }
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-3xl sm:max-w-lg">
        {open && <NewRequestForm defaultRange={defaultRange} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function NewRequestForm({ defaultRange, onDone }: { defaultRange: { start: ISODate; end: ISODate }; onDone: () => void }) {
  const { data: projects = [] } = useRequestProjects()
  const create = useCreateRequest()
  const [projectId, setProjectId] = useState('')
  const [workType, setWorkType] = useState<WorkType>('CD DI')
  const [start, setStart] = useState(defaultRange.start)
  const [end, setEnd] = useState(defaultRange.end)
  const [allocation, setAllocation] = useState(100)
  const [notes, setNotes] = useState('')
  const input = { projectId, workType, start, end, allocation, notes }
  const error = validateRequest(input)
  const days = start && end && end >= start ? workingDaysIn({ start, end }) : 0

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
          <NativeSelect value={projectId} onChange={(e) => setProjectId(e.target.value)} className="rounded-full" required>
            <NativeSelectOption value="">Pick a project</NativeSelectOption>
            {projects.map((p) => (
              <NativeSelectOption key={p.id} value={p.id}>
                {p.code} {p.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className={label}>
            Work type
            <NativeSelect value={workType} onChange={(e) => setWorkType(e.target.value as WorkType)} className="rounded-full">
              {WORK_TYPES.map((w) => (
                <NativeSelectOption key={w} value={w}>
                  {w}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label className={label}>
            Allocation
            <NativeSelect value={allocation} onChange={(e) => setAllocation(Number(e.target.value))} className="rounded-full">
              {ALLOCATIONS.map((a) => (
                <NativeSelectOption key={a} value={a}>
                  {a}%
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label className={label}>
            Start
            <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} className="rounded-full" />
          </label>
          <label className={label}>
            End
            <Input type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} className="rounded-full" />
          </label>
        </div>
        <label className={label}>
          Note for the director
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="DI package for the main room after the handoff meeting" rows={3} />
        </label>
        <p className="text-xs text-muted-foreground" aria-live="polite">
          {projectId && error ? error : days ? `${days} working days at ${allocation}%` : ''}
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
      <DialogContent className="max-h-[90dvh] overflow-y-auto rounded-3xl sm:max-w-lg">
        {request && <ApproveForm key={request.id} request={request} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function ApproveForm({ request: r, onDone }: { request: RequestView; onDone: () => void }) {
  const { data = [], isLoading } = useCandidates(r.id)
  const approve = useApproveRequest()
  const [showAll, setShowAll] = useState(false)
  const [userId, setUserId] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const list = useMemo(() => (showAll ? data : data.filter((p) => p.skillMatch)), [data, showAll])
  const picked = data.find((p) => p.user.id === userId)

  return (
    <>
      <DialogHeader>
        <DialogTitle className="font-display">
          Book {r.workType} for {r.project.code}
        </DialogTitle>
        <DialogDescription>
          {r.allocation}% from {formatDate(r.start, 'MMM d')} to {formatDate(r.end, 'MMM d')}. Pick who to book. Load shows what they carry now and what
          this adds.
        </DialogDescription>
      </DialogHeader>
      <BookingSuggestion
        requestId={r.id}
        selectedId={userId}
        onUse={(id) => {
          setUserId(id)
          setShowAll(true)
        }}
      />
      {isLoading ? (
        <Skeleton className="h-48 rounded-2xl" />
      ) : (
        <div role="radiogroup" aria-label="Who to book" className="max-h-[22rem] divide-y overflow-y-auto rounded-2xl border">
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
                    {!p.skillMatch && ` · no ${r.workType} on file`}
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
          {list.length === 0 && <div className="px-4 py-6 text-center text-sm text-muted-foreground">No one has {r.workType} on file.</div>}
        </div>
      )}
      <button type="button" className="justify-self-start text-xs font-semibold text-div-blue-deep hover:underline dark:text-div-blue" onClick={() => setShowAll((v) => !v)}>
        {showAll ? `Only people with ${r.workType}` : 'Show everyone on the schedule'}
      </button>
      {picked && !picked.fits && (
        <p className="rounded-2xl bg-div-red/10 px-3 py-2 text-xs text-div-red">
          {picked.load.availableDays ? `${picked.user.name} would be at ${picked.projectedPct}% for these dates.` : `${picked.user.name} is out for these dates.`} You can
          still book them.
        </p>
      )}
      <label className={label}>
        Note to {picked ? picked.user.name.split(' ')[0] : 'the engineer'} (optional)
        <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ping Marcus for the room list" className="rounded-full" />
      </label>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button
          disabled={!userId || approve.isPending}
          onClick={() =>
            approve.mutate(
              { id: r.id, userId: userId!, note },
              {
                onSuccess: () => {
                  toast.success(`${picked?.user.name} booked on ${r.project.code} ${r.workType}`)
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
      <DialogContent className="rounded-3xl">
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
