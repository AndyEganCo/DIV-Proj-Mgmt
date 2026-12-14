import { formatDistanceToNow } from 'date-fns'
import { AlertTriangle, ArrowRight, CopyPlus, MapPin, Pencil, Trash2 } from 'lucide-react'
import { useMemo, type ReactNode } from 'react'
import { Link } from 'react-router'
import { UserAvatar } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { findConflicts, userName, workingDaysIn, type AssignmentActivity, type ScheduleBoard, type ScheduledAssignment } from '@/data/api'
import type { AssignmentStatus, ProjectRole, Sprint } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { AssignmentForm, type AssignmentDraft } from './AssignmentForm'
import { AskToMove } from './AskToMove'
import { useAssignmentActivity } from './hooks'
import { WORK_TYPE_COLOR } from './layout'
import { canOpenProject } from './parts'

const STATUS_STYLE: Record<AssignmentStatus, string> = {
  Planned: 'bg-muted text-muted-foreground',
  'In Progress': 'bg-div-blue/15 text-div-blue-deep dark:text-div-blue',
  Complete: 'bg-div-capri/15 text-[#00776f] dark:text-div-capri',
}

export function AssignmentStatusBadge({ status }: { status: AssignmentStatus }) {
  return <span className={cn('inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold', STATUS_STYLE[status])}>{status}</span>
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

export type SheetState = { kind: 'view'; id: string } | { kind: 'edit'; id: string } | { kind: 'create'; draft: AssignmentDraft } | null

export function AssignmentSheet({
  state,
  board,
  saving,
  onStateChange,
  onSave,
  onCreate,
  onDelete,
  onCopyForward,
  canEdit = () => true,
  canAskMove = () => false,
}: {
  state: SheetState
  board: ScheduleBoard | undefined
  saving?: boolean
  onStateChange: (s: SheetState) => void
  onSave: (id: string, draft: AssignmentDraft) => void
  onCreate: (draft: AssignmentDraft) => void
  onDelete: (id: string) => void
  onCopyForward?: (id: string) => void
  /** Managers change bookings for these people. Everyone else sees the booking read only. */
  canEdit?: (userId: string) => boolean
  /** The person on the booking or its PM can ask a manager to move it */
  canAskMove?: (a: ScheduledAssignment) => boolean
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
  const close = () => onStateChange(null)

  return (
    <Sheet open={open} onOpenChange={(o) => !o && close()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        {state?.kind === 'create' && board && (
          <>
            <SheetHeader className="pt-2">
              <SheetTitle className="font-display text-xl">New task</SheetTitle>
              <SheetDescription>Put work on someone's schedule. They get a notice in the app, by email and in Teams.</SheetDescription>
            </SheetHeader>
            <div className="px-4 pb-6">
              <AssignmentForm board={board} initial={state.draft} submitLabel="Book" saving={saving} onSubmit={onCreate} onCancel={close} />
            </div>
          </>
        )}

        {state?.kind === 'edit' && a && board && canEdit(a.userId) && (
          <>
            <div className="h-1.5 w-full shrink-0" style={{ backgroundColor: a.project?.color ?? WORK_TYPE_COLOR[a.workType] }} />
            <SheetHeader className="pt-2">
              <div className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                {a.project ? a.project.number : 'Internal work'}
              </div>
              <SheetTitle className="font-display text-xl">Edit task</SheetTitle>
              <SheetDescription>{a.title}</SheetDescription>
            </SheetHeader>
            <div className="px-4 pb-6">
              <AssignmentForm
                key={a.id}
                board={board}
                initial={draftFrom(a)}
                editingId={a.id}
                submitLabel="Save changes"
                saving={saving}
                onSubmit={(d) => onSave(a.id, d)}
                onCancel={() => onStateChange({ kind: 'view', id: a.id })}
              />
            </div>
          </>
        )}

        {(state?.kind === 'view' || (state?.kind === 'edit' && !canEdit(a?.userId ?? ''))) && a && (
          <>
            <div className="h-1.5 w-full shrink-0" style={{ backgroundColor: a.project?.color ?? WORK_TYPE_COLOR[a.workType] }} />
            <SheetHeader className="pt-2">
              <div className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                {a.project ? a.project.number : 'Internal work'}
              </div>
              <SheetTitle className="font-display text-xl">{a.title}</SheetTitle>
              <SheetDescription>{a.project?.name ?? 'Not tied to a project'}</SheetDescription>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <AssignmentStatusBadge status={a.status} />
                <span
                  className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold text-white"
                  style={{ backgroundColor: WORK_TYPE_COLOR[a.workType] }}
                >
                  {a.workType}
                </span>
                {a.onSite && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold">
                    <MapPin className="size-3" /> On site
                  </span>
                )}
              </div>
            </SheetHeader>

            <div className="space-y-6 px-4 pb-6">
              {person && (
                <div className="flex items-center gap-3 rounded-2xl bg-muted/60 p-3">
                  <UserAvatar user={person} className="size-10" />
                  <div className="min-w-0">
                    <div className="font-semibold">{person.name}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      {person.title} · {board?.teams.find((t) => t.id === person.teamId)?.name ?? person.region}
                    </div>
                  </div>
                </div>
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
                  <span className="font-display text-lg font-bold">{a.percentComplete}%</span>
                </div>
                <Progress value={a.percentComplete} aria-label="Percent complete" />
              </div>

              <dl className="grid grid-cols-2 gap-x-4 gap-y-4">
                <Field label="Dates">
                  {formatDate(a.start, 'MMM d')} to {formatDate(a.end)}
                </Field>
                <Field label="Sprint">{sprintLabel(a, sprints)}</Field>
                <Field label="Working days">{workingDaysIn(a)}</Field>
                <Field label="Allocation">{a.allocation}%</Field>
                <Field label="Requested by">{userName(a.requestedById) || 'Not recorded'}</Field>
                <Field label="Approved by">{userName(a.approvedById) || 'Pending'}</Field>
                {a.notes && (
                  <div className="col-span-2">
                    <Field label="Notes">{a.notes}</Field>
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
                {canEdit(a.userId) && (
                  <Button onClick={() => onStateChange({ kind: 'edit', id: a.id })}>
                    <Pencil /> Edit task
                  </Button>
                )}
                {a.projectId && canOpenProject(a.project) && (
                  <Button asChild variant="outline">
                    <Link to={`/projects/${a.projectId}`}>
                      Open project <ArrowRight />
                    </Link>
                  </Button>
                )}
                {onCopyForward && canEdit(a.userId) && (
                  <Button variant="outline" onClick={() => onCopyForward(a.id)}>
                    <CopyPlus /> Copy to next sprint
                  </Button>
                )}
                {canEdit(a.userId) && (
                  <Button variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => onDelete(a.id)}>
                    <Trash2 /> Remove
                  </Button>
                )}
              </div>
              {!canEdit(a.userId) && canAskMove(a) && <AskToMove key={a.id} a={a} />}

              <History id={a.id} board={board} />
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}
