import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { UserAvatar } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Textarea } from '@/components/ui/textarea'
import { PHASE_LABEL, planTaskChange, type ProjectScheduleView, type ScheduleTaskPatch, type ScheduleTaskRow } from '@/data/api'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { useUpdateScheduleTask } from './hooks'
import { slipLabel, STATUS_TONE } from './timeline'

/** Task details, with date and progress edits for the PM. Shows what a change pushes before it is saved. */
export function TaskSheet({ view, task, onClose }: { view: ProjectScheduleView; task: ScheduleTaskRow | null; onClose: () => void }) {
  return (
    <Sheet open={!!task} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-md">
        {task && <TaskDetails key={task.id + task.start + task.finish + task.percentComplete} view={view} task={task} onClose={onClose} />}
      </SheetContent>
    </Sheet>
  )
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm font-medium tabular-nums">{children}</dd>
    </div>
  )
}

function TaskDetails({ view, task, onClose }: { view: ProjectScheduleView; task: ScheduleTaskRow; onClose: () => void }) {
  const update = useUpdateScheduleTask()
  const [start, setStart] = useState(task.start)
  const [finish, setFinish] = useState(task.finish)
  const [pct, setPct] = useState(String(task.percentComplete))
  const [note, setNote] = useState(task.note)
  const milestone = task.kind === 'milestone'

  const patch: ScheduleTaskPatch = useMemo(() => {
    const p: ScheduleTaskPatch = {}
    if (start !== task.start) p.start = start
    if (!milestone && finish !== task.finish) p.finish = finish
    if (Number(pct) !== task.percentComplete) p.percentComplete = Number(pct)
    if (note !== task.note) p.note = note
    return p
  }, [start, finish, pct, note, task, milestone])
  const dirty = Object.keys(patch).length > 0

  const preview = useMemo(() => {
    if (!dirty || !start || (!milestone && !finish)) return null
    try {
      return { ok: true as const, ...planTaskChange(view.tasks, task.id, patch, view.today) }
    } catch (e) {
      return { ok: false as const, error: (e as Error).message }
    }
  }, [dirty, view, task, patch, start, finish, milestone])

  const save = (extra: ScheduleTaskPatch = {}) =>
    update.mutate(
      { id: task.id, patch: { ...patch, ...extra } },
      {
        onSuccess: (r) => {
          toast.success(
            r.finishShiftDays > 0
              ? `Saved. Forecast finish moved ${r.finishShiftDays} ${r.finishShiftDays === 1 ? 'day' : 'days'} later.`
              : r.moved
                ? `Saved. ${r.moved} dependent ${r.moved === 1 ? 'task' : 'tasks'} moved.`
                : 'Saved.',
          )
          onClose()
        },
        onError: (e) => toast.error((e as Error).message),
      },
    )

  return (
    <>
      <SheetHeader className="border-b">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>{PHASE_LABEL[task.phase]}</span>
          <span aria-hidden>·</span>
          <span>{milestone ? 'Milestone' : 'Task'}</span>
          {task.critical && <span className="rounded-md bg-div-red/15 px-1.5 py-0.5 font-medium text-div-red">Critical path</span>}
        </div>
        <SheetTitle className="font-display text-lg">{task.name}</SheetTitle>
        <SheetDescription className="flex items-center gap-2">
          <span className={cn('inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium', STATUS_TONE[task.status])}>{task.status}</span>
          {task.owner && (
            <span className="flex items-center gap-1.5 text-xs">
              <UserAvatar user={task.owner} className="size-5 text-[9px]" />
              {task.owner.name}
            </span>
          )}
        </SheetDescription>
      </SheetHeader>

      <div className="space-y-5 p-4">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
          <Fact label="Forecast">{milestone ? formatDate(task.finish) : `${formatDate(task.start, 'MMM d')} to ${formatDate(task.finish)}`}</Fact>
          <Fact label="Baseline">
            {milestone ? formatDate(task.baselineFinish) : `${formatDate(task.baselineStart, 'MMM d')} to ${formatDate(task.baselineFinish)}`}
          </Fact>
          <Fact label="Against baseline">
            <span className={cn(task.slipDays > 0 && 'text-[#a35a00] dark:text-div-orange')}>{slipLabel(task.slipDays)}</span>
          </Fact>
          <Fact label="Float">{task.status === 'Complete' ? 'Done' : `${Math.max(0, task.floatDays)} days`}</Fact>
          {task.actualStart && <Fact label="Actual start">{formatDate(task.actualStart)}</Fact>}
          {task.actualFinish && <Fact label="Actual finish">{formatDate(task.actualFinish)}</Fact>}
        </dl>

        {task.predecessors.length > 0 && (
          <div>
            <div className="text-xs text-muted-foreground">Starts after</div>
            <ul className="mt-1 space-y-0.5 text-sm">
              {task.predecessors.map((p) => (
                <li key={p.id}>{p.name}</li>
              ))}
            </ul>
          </div>
        )}

        {view.canEdit ? (
          <form
            className="space-y-4 border-t pt-4"
            onSubmit={(e) => {
              e.preventDefault()
              if (dirty && preview?.ok) save()
            }}
          >
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="task-start">{milestone ? 'Date' : 'Start'}</Label>
                <Input id="task-start" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
              </div>
              {!milestone && (
                <div className="space-y-1.5">
                  <Label htmlFor="task-finish">Finish</Label>
                  <Input id="task-finish" type="date" value={finish} onChange={(e) => setFinish(e.target.value)} />
                </div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="task-pct">% complete</Label>
                <Input id="task-pct" type="number" min={0} max={100} step={5} value={pct} onChange={(e) => setPct(e.target.value)} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="task-note">Note</Label>
              <Textarea id="task-note" rows={3} value={note} placeholder="Why the dates moved, what it waits on" onChange={(e) => setNote(e.target.value)} />
            </div>
            {preview && (
              <p
                role="status"
                className={cn('rounded-lg border px-3 py-2 text-sm', !preview.ok ? 'border-div-red/40 text-div-red' : preview.finishShiftDays > 0 ? 'border-div-orange/40' : 'text-muted-foreground')}
              >
                {!preview.ok
                  ? preview.error
                  : preview.finishShiftDays > 0
                    ? `Pushes ${preview.moved.length} dependent ${preview.moved.length === 1 ? 'task' : 'tasks'} and moves the project finish ${preview.finishShiftDays} ${preview.finishShiftDays === 1 ? 'day' : 'days'} later. The PM, DE, site lead and leadership are notified.`
                    : preview.moved.length
                      ? `Pushes ${preview.moved.length} dependent ${preview.moved.length === 1 ? 'task' : 'tasks'}. Float absorbs it, the finish holds.`
                      : 'No other task moves.'}
              </p>
            )}
            <SheetFooter className="flex-row justify-end gap-2 p-0">
              {task.status !== 'Complete' && (
                <Button type="button" variant="outline" disabled={update.isPending} onClick={() => save({ percentComplete: 100 })}>
                  Mark complete
                </Button>
              )}
              <Button type="submit" disabled={!dirty || !preview?.ok || update.isPending}>
                Save changes
              </Button>
            </SheetFooter>
          </form>
        ) : (
          <>
            {task.note && <p className="rounded-lg bg-muted px-3 py-2 text-sm">{task.note}</p>}
            <p className="border-t pt-4 text-xs text-muted-foreground">The project PM changes the schedule.</p>
          </>
        )}
      </div>
    </>
  )
}
