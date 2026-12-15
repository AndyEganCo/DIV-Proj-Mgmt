import { formatDistanceToNow } from 'date-fns'
import { AlertTriangle, ArrowRight, ClipboardPaste, Copy, CopyPlus, MapPin, Scissors, SquarePlus, Trash2 } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { UserAvatar } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Input } from '@/components/ui/input'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import {
  endAfterWorkdays,
  findConflicts,
  insertEffect,
  placeLike,
  previewInsert,
  pushRange,
  splitRanges,
  userName,
  workingDaysIn,
  type AssignmentActivity,
  type AssignmentPatch,
  type InsertPlan,
  type InsertPush,
  type ScheduleBoard,
  type ScheduledAssignment,
} from '@/data/api'
import { WORK_TYPES, type AssignmentStatus, type ProjectRole, type Sprint, type WorkType } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { cn, joinParts } from '@/lib/utils'
import { AssignmentForm, type AssignmentDraft } from './AssignmentForm'
import { AskToMove } from './AskToMove'
import { TaskCard } from './TaskCard'
import { editableLook, InPlaceDates, InPlaceText } from './InPlace'
import { setCopiedBooking, useCopiedBooking } from './BoardMenu'
import { useAssignmentActivity } from './hooks'
import { WORK_TYPE_COLOR } from './layout'
import { canOpenProject } from './parts'
import { projectRefOf } from '@/lib/projectRef'

const STATUS_STYLE: Record<AssignmentStatus, string> = {
  Planned: 'bg-muted text-muted-foreground',
  'In Progress': 'bg-div-blue/15 text-div-blue-deep dark:text-div-blue',
  Complete: 'bg-div-capri/15 text-[#00776f] dark:text-div-capri',
}

const STATUSES: AssignmentStatus[] = ['Planned', 'In Progress', 'Complete']

export function AssignmentStatusBadge({ status }: { status: AssignmentStatus }) {
  return <span className={cn('inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold', STATUS_STYLE[status])}>{status}</span>
}

/** Status follows percent complete, the way the grid and the Smartsheet do it */
function statusFor(pct: number): AssignmentStatus {
  return pct >= 100 ? 'Complete' : pct > 0 ? 'In Progress' : 'Planned'
}

/** A badge or card that opens a picker where it sits, for people who may change it */
function PickHere({
  label,
  value,
  editable,
  onPick,
  options,
  children,
  className,
}: {
  label: string
  value: string
  editable: boolean
  onPick: (v: string) => void
  options: { value: string; label: ReactNode; keywords?: string }[]
  children: ReactNode
  className?: string
}) {
  if (!editable) return <>{children}</>
  return (
    <SearchSelect
      value={value}
      onValueChange={onPick}
      searchPlaceholder={`Find ${label.toLowerCase()}`}
      trigger={
        <button type="button" aria-label={`Change ${label.toLowerCase()}`} title={`Click to change the ${label.toLowerCase()}`} className={cn(editableLook, className)}>
          {children}
        </button>
      }
    >
      {options.map((o) => (
        <SearchSelectOption key={o.value} value={o.value} keywords={o.keywords}>
          {o.label}
        </SearchSelectOption>
      ))}
    </SearchSelect>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <dt className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  )
}

function sprintLabel(a: ScheduledAssignment, sprints: Sprint[]) {
  const hit = sprints.filter((s) => s.start <= a.end && a.start <= s.end).map((s) => s.number)
  if (!hit.length) return 'Between sprints'
  return hit.length === 1 ? `Sprint ${hit[0]}` : `Sprints ${hit[0]} to ${hit.at(-1)}`
}

const ROLE_SHORT: Partial<Record<ProjectRole, string>> = { pm: 'PM', de: 'DE', programmer: 'Programmer', lead: 'Onsite lead', installer: 'Installer' }

const ACTION_LABEL: Record<string, string> = {
  created: 'booked',
  moved: 'moved',
  resized: 'changed dates',
  updated: 'updated',
  deleted: 'removed',
  restored: 'restored',
}

const FIELD_LABEL: Record<string, string> = {
  userId: 'Person',
  projectId: 'Project',
  workType: 'Work type',
  title: 'Title',
  start: 'Start',
  end: 'End',
  allocation: 'Allocation',
  onSite: 'On site',
  status: 'Status',
  percentComplete: 'Percent complete',
  notes: 'Notes',
}

function auditValue(field: string | undefined, v: string | null | undefined, board: ScheduleBoard | undefined) {
  if (v == null || v === '') return 'blank'
  if (field === 'start' || field === 'end') return formatDate(v, 'MMM d')
  if (field === 'userId') return userName(v) || v
  if (field === 'projectId') return board?.projects.find((p) => p.id === v)?.code ?? v
  if (field === 'title') return v
  if (field === 'onSite') return v === 'true' ? 'yes' : 'no'
  if (field === 'allocation' || field === 'percentComplete') return `${v}%`
  return v
}

/** One row per change, with start and end folded together for moves and resizes. */
function groupActivity(entries: AssignmentActivity[]) {
  const out: { key: string; head: AssignmentActivity; changes: AssignmentActivity[] }[] = []
  for (const e of entries) {
    const last = out.at(-1)
    if (last && last.head.at === e.at && last.head.actorId === e.actorId && last.head.action === e.action) last.changes.push(e)
    else out.push({ key: e.id, head: e, changes: [e] })
  }
  return out
}

function History({ id, board }: { id: string; board: ScheduleBoard | undefined }) {
  const { data = [], isLoading } = useAssignmentActivity(id)
  const groups = groupActivity(data)
  return (
    <section className="space-y-2" aria-label="History">
      <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">History</h3>
      {isLoading ? null : groups.length === 0 ? (
        <p className="text-sm text-muted-foreground">Booked before the board went live. Changes from here on show up here.</p>
      ) : (
        <ol className="space-y-2.5 border-l-2 border-div-blue/25 pl-3">
          {groups.map((g) => (
            <li key={g.key} className="text-sm">
              <div>
                <span className="font-semibold">{g.head.actorName}</span> {ACTION_LABEL[g.head.action] ?? g.head.action}
                <span className="text-xs text-muted-foreground"> · {formatDistanceToNow(new Date(g.head.at), { addSuffix: true })}</span>
              </div>
              {g.changes.some((c) => c.field) && (
                <ul className="mt-0.5 space-y-0.5 text-xs text-muted-foreground">
                  {g.changes
                    .filter((c) => c.field)
                    .map((c) => (
                      <li key={c.id}>
                        {FIELD_LABEL[c.field!] ?? c.field}: {auditValue(c.field, c.oldValue, board)} to{' '}
                        <span className="font-medium text-foreground">{auditValue(c.field, c.newValue, board)}</span>
                      </li>
                    ))}
                </ul>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

export const draftFrom = (a: ScheduledAssignment): AssignmentDraft => ({
  userId: a.userId,
  projectId: a.projectId,
  workType: a.workType,
  title: a.title,
  start: a.start,
  end: a.end,
  allocation: a.allocation,
  onSite: a.onSite,
  notes: a.notes,
})

/** A new task that goes in the middle of someone's work: split this booking at its start and push work out */
export interface InsertState {
  splitId: string | null
}

export type SheetState =
  | { kind: 'view'; id: string }
  | { kind: 'edit'; id: string }
  | { kind: 'create'; draft: AssignmentDraft; insert?: InsertState }
  | null

const PUSH_LABEL: Record<InsertPush, string> = { rest: 'Push the rest', later: 'Push all later work', none: 'Move nothing' }

/** Insert mode: how the new task makes room, with what that moves */
function MakeRoom({
  board,
  draft,
  insert,
  push,
  onPush,
}: {
  board: ScheduleBoard
  draft: AssignmentDraft
  insert: InsertState
  push: InsertPush
  onPush: (p: InsertPush) => void
}) {
  const split = insert.splitId ? board.assignments.find((a) => a.id === insert.splitId) : undefined
  const options: InsertPush[] = split ? ['rest', 'later', 'none'] : ['later', 'none']
  const effect = insertEffect(board.assignments, draft.userId, draft.start, { splitId: insert.splitId, push })
  const moves = effect.pushed.length + (effect.split ? 1 : 0)
  return (
    <section aria-label="Make room" className="space-y-2 rounded-lg border p-3">
      <div className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Make room</div>
      <div role="radiogroup" aria-label="Make room" className="flex flex-wrap rounded-lg border p-0.5">
        {options.map((o) => (
          <button
            key={o}
            type="button"
            role="radio"
            aria-checked={push === o}
            onClick={() => onPush(o)}
            className={cn('flex-1 rounded-md px-2 py-1 text-xs font-semibold whitespace-nowrap', push === o ? 'bg-div-navy text-white dark:bg-white dark:text-div-navy' : 'text-muted-foreground hover:bg-accent')}
          >
            {PUSH_LABEL[o]}
          </button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        {push === 'none'
          ? 'The new booking goes on top. Nothing else moves.'
          : `${effect.split ? `${effect.split === split ? split.title : 'The booking'} splits at the new start. ` : ''}${
              moves ? `${moves} ${moves === 1 ? 'booking moves' : 'bookings move'} later by the new booking's working days.` : 'Nothing later to move.'
            }`}
      </p>
    </section>
  )
}

/** Phones have no right click: split or insert at a picked day from the task sheet */
function SplitOrInsert({ a, onSplit, onInsert }: { a: ScheduledAssignment; onSplit: (day: string) => void; onInsert: (day: string) => void }) {
  // Default to the middle of the task, in working days
  const [day, setDay] = useState(() => pushRange({ start: a.start, end: a.start }, Math.floor(workingDaysIn(a) / 2)).start)
  const ok = !!splitRanges(a, day)
  return (
    <section aria-label="Split or insert" className="space-y-2">
      <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Split or insert</h3>
      <div className="flex flex-wrap items-center gap-2">
        <Input type="date" aria-label="Day" value={day} min={a.start} max={a.end} onChange={(e) => setDay(e.target.value)} className="h-8 w-40" />
        <Button size="sm" variant="outline" disabled={!ok} onClick={() => onSplit(day)}>
          <Scissors /> Split here
        </Button>
        <Button size="sm" variant="outline" disabled={!ok} onClick={() => onInsert(day)}>
          <SquarePlus /> Insert booking here
        </Button>
      </div>
      {!ok && <p className="text-xs text-muted-foreground">Pick a day after the first day of the booking.</p>}
    </section>
  )
}

export function AssignmentSheet({
  state,
  board,
  saving,
  onStateChange,
  onCreate,
  onDelete,
  onCopyForward,
  onSplit,
  onInsertAt,
  onDuplicate,
  canEdit = () => true,
  canAskMove = () => false,
  onPatch,
  canEditProgress,
}: {
  state: SheetState
  board: ScheduleBoard | undefined
  saving?: boolean
  onStateChange: (s: SheetState) => void
  /** plan is set when the task goes in the middle of someone's work */
  onCreate: (draft: AssignmentDraft, plan?: InsertPlan) => void
  onDelete: (id: string) => void
  onCopyForward?: (id: string) => void
  /** Split, insert and duplicate from the sheet: the way in on phones, which have no right click */
  onSplit?: (a: ScheduledAssignment, day: string) => void
  onInsertAt?: (a: ScheduledAssignment, day: string) => void
  onDuplicate?: (a: ScheduledAssignment) => void
  /** Managers change bookings for these people. Everyone else sees the booking read only. */
  canEdit?: (userId: string) => boolean
  /** The person on the booking or its PM can ask a manager to move it */
  canAskMove?: (a: ScheduledAssignment) => boolean
  /** Save one field from the detail view, in place. Without it the detail view is read only. */
  onPatch?: (a: ScheduledAssignment, patch: AssignmentPatch) => void
  /** The person on a booking may update its progress and status. Defaults to canEdit. */
  canEditProgress?: (a: ScheduledAssignment) => boolean
}) {
  const a = state && state.kind !== 'create' ? board?.assignments.find((x) => x.id === state.id) : undefined
  const person = a ? board?.people.find((p) => p.id === a.userId) : undefined
  const projectId = a?.projectId
  const projectTeam = useMemo(() => {
    if (!projectId || !board) return []
    return (board.projectTeams[projectId] ?? []).flatMap((m) => {
      const user = board.people.find((u) => u.id === m.userId) ?? board.everyone.find((u) => u.id === m.userId)
      return user ? [{ user, role: m.role }] : []
    })
  }, [projectId, board])
  const conflicts = useMemo(() => {
    if (!a || !board || !person) return []
    return findConflicts([person], a, board.assignments, board.timeOff).filter((c) => c.assignmentIds.includes(a.id))
  }, [a, board, person])
  const sprints = board?.sprints ?? []
  const open = !!state && (state.kind === 'create' || !!a)
  // Click any field to change it, for people allowed to. The server checks the same rights.
  const can = !!a && !!onPatch && canEdit(a.userId)
  const canProgress = !!a && !!onPatch && (canEdit(a.userId) || !!canEditProgress?.(a))
  const patch = (p: AssignmentPatch) => a && onPatch?.(a, p)
  const close = () => onStateChange(null)
  const clip = useCopiedBooking()
  const createDraft = state?.kind === 'create' ? state.draft : null
  const insert = state?.kind === 'create' ? state.insert : undefined
  // A paste into the form replaces its starting values; the key resets the form
  const [filled, setFilled] = useState<{ from: AssignmentDraft; draft: AssignmentDraft; n: number } | null>(null)
  const initialDraft = createDraft && filled?.from === createDraft ? filled.draft : createDraft
  const [pushChoice, setPush] = useState<{ for: InsertState; push: InsertPush } | null>(null)
  const push: InsertPush = insert && pushChoice?.for === insert ? pushChoice.push : insert?.splitId ? 'rest' : 'later'
  const useCopied = () => {
    if (!clip || !createDraft || !initialDraft) return
    const { id: _id, userId: _user, start: _s, end: _e, ...fields } = clip
    setFilled({ from: createDraft, draft: { ...initialDraft, ...fields, ...placeLike(clip, initialDraft.start) }, n: (filled?.n ?? 0) + 1 })
  }

  return (
    <>
      {/* New task and Insert task: a centered modal on desktop, full screen on phones */}
      <Dialog open={open && state?.kind === 'create'} onOpenChange={(o) => !o && close()}>
        <DialogContent
          className={cn(
            'flex max-h-[90dvh] flex-col gap-0 overflow-y-auto rounded-xl p-0 sm:max-w-xl',
            'max-sm:inset-0 max-sm:max-h-none max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:border-0',
          )}
        >
          {state?.kind === 'create' && board && initialDraft && (
            <>
              <SheetHeader className="pt-5">
                <SheetTitle className="font-display text-xl">{insert ? 'Insert booking' : 'New booking'}</SheetTitle>
                <SheetDescription>
                  {insert
                    ? `Goes in on ${formatDate(initialDraft.start, 'EEE MMM d')} for ${userName(initialDraft.userId)}.`
                    : "Put work on someone's schedule. They get a notice in the app, by email and in Teams."}
                </SheetDescription>
              </SheetHeader>
              <div className="space-y-4 px-4 pb-6">
                {clip && (
                  <Button type="button" variant="outline" size="sm" onClick={useCopied}>
                    <ClipboardPaste /> Use copied booking <span className="max-w-40 truncate font-normal text-muted-foreground">{clip.title}</span>
                  </Button>
                )}
                {insert && <MakeRoom board={board} draft={initialDraft} insert={insert} push={push} onPush={(p) => setPush({ for: insert, push: p })} />}
                <AssignmentForm
                  key={filled?.from === createDraft ? filled.n : 0}
                  board={insert ? { ...board, assignments: previewInsert(board.assignments, initialDraft, { splitId: insert.splitId, push }) } : board}
                  initial={initialDraft}
                  submitLabel={insert ? 'Insert' : 'Book'}
                  saving={saving}
                  onSubmit={(d) => onCreate(d, insert ? { splitId: insert.splitId, push } : undefined)}
                  onCancel={close}
                />
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* The open task floats beside its bar. One task page for everyone: people with rights change any field where it sits, others read it */}
      <TaskCard open={open && state?.kind !== 'create'} anchorId={a?.id} onClose={close}>
        {(state?.kind === 'view' || state?.kind === 'edit') && a && (
          <>
            <div className="h-1.5 w-full shrink-0" style={{ backgroundColor: a.project?.color ?? WORK_TYPE_COLOR[a.workType] }} />
            <SheetHeader className="pt-2">
              <div className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">{a.project ? a.project.number : 'Internal work'}</div>
              <SheetTitle className="font-display text-xl">
                <InPlaceText
                  label="Booking name"
                  nameFromValue
                  value={a.title}
                  editable={can}
                  onCommit={(v) => patch({ title: v })}
                  className="block w-full"
                  inputClassName="py-0.5"
                />
              </SheetTitle>
              <SheetDescription asChild={can && !!board}>
                {can && board ? (
                  <div>
                    <PickHere
                      label="Project"
                      value={a.projectId ?? ''}
                      editable
                      onPick={(v) => patch({ projectId: v || null })}
                      options={[
                        { value: '', label: 'Internal work, no project' },
                        ...board.projects.map((p) => ({
                          value: p.id,
                          label: `${p.code} ${p.name}`,
                        })),
                      ]}
                    >
                      {a.project?.name ?? 'Not tied to a project'}
                    </PickHere>
                  </div>
                ) : (
                  (a.project?.name ?? 'Not tied to a project')
                )}
              </SheetDescription>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <PickHere
                  label="Status"
                  value={a.status}
                  editable={canProgress}
                  onPick={(v) => {
                    const status = v as AssignmentStatus
                    patch(status === 'Complete' ? { status, percentComplete: 100 } : { status })
                  }}
                  options={STATUSES.map((x) => ({ value: x, label: x }))}
                  className="mx-0 rounded-full px-0"
                >
                  <AssignmentStatusBadge status={a.status} />
                </PickHere>
                <PickHere
                  label="Work type"
                  value={a.workType}
                  editable={can}
                  onPick={(v) => patch({ workType: v as WorkType })}
                  options={WORK_TYPES.map((w) => ({ value: w, label: w }))}
                  className="mx-0 rounded-full px-0"
                >
                  <span className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold text-white" style={{ backgroundColor: WORK_TYPE_COLOR[a.workType] }}>
                    {a.workType}
                  </span>
                </PickHere>
                {a.onSite && !can && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold">
                    <MapPin className="size-3" /> On site
                  </span>
                )}
                {can && (
                  <button
                    type="button"
                    aria-pressed={a.onSite}
                    aria-label="On site"
                    title={a.onSite ? 'Click if this work is not on site' : 'Click if this work is on site'}
                    onClick={() => patch({ onSite: !a.onSite })}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none',
                      a.onSite ? 'bg-muted hover:bg-muted/70' : 'border border-dashed text-muted-foreground hover:bg-muted',
                    )}
                  >
                    <MapPin className="size-3" /> {a.onSite ? 'On site' : 'Not on site'}
                  </button>
                )}
              </div>
            </SheetHeader>

            <div className="space-y-6 px-4 pb-6">
              {person && (
                <PickHere
                  label="Person"
                  value={a.userId}
                  editable={can && !!board}
                  onPick={(v) => patch({ userId: v })}
                  options={(board?.bookable ?? [])
                    .filter((p) => p.id === a.userId || canEdit(p.id))
                    .map((p) => ({
                      value: p.id,
                      label: `${p.name}, ${p.title}`,
                    }))}
                  className="mx-0 block w-full rounded-2xl px-0 hover:bg-transparent [&>div]:hover:bg-muted"
                >
                  <div className="flex items-center gap-3 rounded-2xl bg-muted/60 p-3 transition-colors">
                    <UserAvatar user={person} className="size-10" />
                    <div className="min-w-0">
                      <div className="font-semibold">{person.name}</div>
                      <div className="truncate text-xs text-muted-foreground">
                        {joinParts([person.title, board?.teams.find((t) => t.id === person.teamId)?.name ?? person.region], ' · ')}
                      </div>
                    </div>
                  </div>
                </PickHere>
              )}

              {conflicts.length > 0 && (
                <div role="alert" className="space-y-1 rounded-2xl border border-div-red/40 bg-div-red/10 px-3 py-2.5 text-sm">
                  {conflicts.map((c) => (
                    <div key={c.kind + c.start} className="flex items-center gap-2 font-semibold text-div-red">
                      <AlertTriangle className="size-4 shrink-0" /> {c.message}
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-2">
                <div className="flex items-baseline justify-between text-sm">
                  <span className="font-semibold">Percent complete</span>
                  <InPlaceText
                    label="Percent complete"
                    type="number"
                    min={0}
                    max={100}
                    suffix="%"
                    value={String(a.percentComplete)}
                    editable={canProgress}
                    validate={(v) => v !== '' && Number(v) >= 0 && Number(v) <= 100}
                    onCommit={(v) => {
                      const pct = Math.round(Number(v))
                      patch({ percentComplete: pct, status: statusFor(pct) })
                    }}
                    className="font-display text-lg font-bold"
                    inputClassName="w-20 text-right"
                  >
                    {a.percentComplete}%
                  </InPlaceText>
                </div>
                <Progress value={a.percentComplete} aria-label="Percent complete" />
              </div>

              <dl className="grid grid-cols-2 gap-x-4 gap-y-4">
                <Field label="Dates">
                  <InPlaceDates start={a.start} end={a.end} editable={can} onCommit={(r) => patch(r)}>
                    {formatDate(a.start, 'MMM d')} to {formatDate(a.end)}
                  </InPlaceDates>
                </Field>
                <Field label="Sprint">{sprintLabel(a, sprints)}</Field>
                <Field label="Working days">
                  <InPlaceText
                    label="Working days"
                    type="number"
                    min={1}
                    max={260}
                    value={String(workingDaysIn(a))}
                    editable={can}
                    validate={(v) => Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 260}
                    // Same start, new end: counts weekdays only, like the Duration column in the grid
                    onCommit={(v) => patch({ end: endAfterWorkdays(a.start, Number(v)) })}
                    inputClassName="w-20"
                  />
                </Field>
                <Field label="Allocation">
                  <InPlaceText
                    label="Allocation"
                    type="number"
                    min={5}
                    max={100}
                    suffix="%"
                    value={String(a.allocation)}
                    editable={can}
                    validate={(v) => Number(v) >= 5 && Number(v) <= 100}
                    onCommit={(v) => patch({ allocation: Math.round(Number(v)) })}
                    inputClassName="w-20"
                  >
                    {a.allocation}%
                  </InPlaceText>
                </Field>
                <Field label="Requested by">{userName(a.requestedById) || 'Not recorded'}</Field>
                <Field label="Approved by">{userName(a.approvedById) || 'Pending'}</Field>
                {(a.notes || can) && (
                  <div className="col-span-2">
                    <Field label="Notes">
                      <InPlaceText
                        label="Notes"
                        multiline
                        value={a.notes ?? ''}
                        editable={can}
                        placeholder="Add notes"
                        onCommit={(v) => patch({ notes: v })}
                        className="block w-full whitespace-pre-wrap"
                      />
                    </Field>
                  </div>
                )}
              </dl>

              {projectTeam.length > 0 && (
                <section aria-label="Project team" className="space-y-2">
                  <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Project team</h3>
                  <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {projectTeam.map(({ user, role }) => (
                      <li key={user.id + role} className="flex min-w-0 items-center gap-2 text-sm">
                        <UserAvatar user={user} className="size-6" />
                        <span className="truncate">{user.name}</span>
                        <span className="shrink-0 text-xs text-muted-foreground">{ROLE_SHORT[role] ?? role}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <div className="flex flex-wrap gap-2">
                {a.projectId && canOpenProject(a.project) && (
                  <Button asChild variant="outline">
                    <Link to={`/projects/${projectRefOf(a.projectId)}`}>
                      Open project <ArrowRight />
                    </Link>
                  </Button>
                )}
                {onCopyForward && canEdit(a.userId) && (
                  <Button variant="outline" onClick={() => onCopyForward(a.id)}>
                    <CopyPlus /> Copy to next sprint
                  </Button>
                )}
                {onDuplicate && canEdit(a.userId) && (
                  <Button variant="outline" onClick={() => onDuplicate(a)}>
                    <CopyPlus /> Duplicate after
                  </Button>
                )}
                {onDuplicate && (
                  <Button variant="outline" onClick={() => setCopiedBooking(a)}>
                    <Copy /> {clip?.id === a.id ? 'Copied' : 'Copy'}
                  </Button>
                )}
                {canEdit(a.userId) && (
                  <Button variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => onDelete(a.id)}>
                    <Trash2 /> Remove
                  </Button>
                )}
              </div>
              {onSplit && onInsertAt && canEdit(a.userId) && workingDaysIn(a) > 1 && (
                <SplitOrInsert key={a.id} a={a} onSplit={(day) => onSplit(a, day)} onInsert={(day) => onInsertAt(a, day)} />
              )}
              {!canEdit(a.userId) && canAskMove(a) && <AskToMove key={a.id} a={a} />}

              <History id={a.id} board={board} />
            </div>
          </>
        )}
      </TaskCard>
    </>
  )
}
