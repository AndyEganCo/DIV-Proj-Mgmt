import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useMemo } from 'react'
import { toast } from 'sonner'
import {
  addTimeOff,
  getMyBookingRights,
  listMyTimeOff,
  removeTimeOff,
  updateTimeOff,
  reorderTeams,
  setTeamMemberOrder,
  type TimeOffInput,
  getMyViewScope,
  copyAssignmentsForward,
  createAssignment,
  duplicateRange,
  insertAssignment,
  placeLike,
  splitAssignment,
  undoBookingChange,
  type BookingChange,
  type InsertPlan,
  getRoleTimeline,
  getTimeOff,
  redoBookingChange,
  restoreTimeOff,
  deleteAssignment,
  getAssignmentActivity,
  getScheduleBoard,
  overbookingMessage,
  resizeRange,
  restoreAssignment,
  shiftRange,
  updateAssignment,
  userName,
  type AssignmentInput,
  type AssignmentPatch,
  type AssignmentResult,
  type ScheduleBoard,
  type ScheduledAssignment,
} from '@/data/api'
import type { Assignment, Id, ISODate, TimeOff } from '@/data/types'
import { formatDate } from '@/lib/dates'
import type { DragMode } from './Timeline'
import { recordUndo, undoStep, type UndoStep } from './undoHistory'

const BOARD_KEY = ['schedule', 'board'] as const

export const useScheduleBoard = () =>
  useQuery({
    queryKey: BOARD_KEY,
    queryFn: () => getScheduleBoard(),
  })

export const useRoleTimeline = () =>
  useQuery({
    queryKey: ['schedule', 'roles'],
    queryFn: () => getRoleTimeline(),
  })

export const useAssignmentActivity = (id: Id | undefined) =>
  useQuery({
    queryKey: ['schedule', 'activity', id],
    queryFn: () => getAssignmentActivity(id!),
    enabled: !!id,
  })

/** What copy keeps of a booking: everything but the person, dates and progress */
export type BookingCopy = Pick<Assignment, 'projectId' | 'workType' | 'title' | 'allocation' | 'onSite' | 'notes' | 'start' | 'end'>

const copyInput = (a: BookingCopy) => ({
  projectId: a.projectId,
  workType: a.workType,
  title: a.title,
  allocation: a.allocation,
  onSite: a.onSite,
  notes: a.notes,
})

const span = (a: Pick<Assignment, 'start' | 'end'>) => `${formatDate(a.start, 'MMM d')} to ${formatDate(a.end, 'MMM d')}`

const errorToast = (e: unknown) => toast.error(e instanceof Error ? e.message : 'Something went wrong')

const firstName = (id: Id) => userName(id).split(' ')[0]

/** The Undo button on an edit's toast. It undoes through the shared history. */
const undoAction = (step: UndoStep) => ({ label: 'Undo', onClick: () => void undoStep(step) })

const FIELD_NAMES: Partial<Record<keyof AssignmentPatch, string>> = {
  userId: 'person',
  projectId: 'project',
  workType: 'work type',
  title: 'title',
  start: 'date',
  end: 'date',
  allocation: 'allocation',
  onSite: 'on site',
  notes: 'notes',
  status: 'status',
  percentComplete: '% complete',
}

/** "% complete change on Rack build", or "changes to Rack build" for several fields */
export function patchLabel(title: string, patch: AssignmentPatch): string {
  const names = [...new Set(Object.keys(patch).map((k) => FIELD_NAMES[k as keyof AssignmentPatch] ?? k))]
  return names.length === 1 ? `${names[0]} change on ${title}` : `changes to ${title}`
}

const pick = (a: Assignment, keys: (keyof AssignmentPatch)[]): AssignmentPatch => Object.fromEntries(keys.map((k) => [k, a[k]]))

/**
 * History step for a booking edit: undo writes back only the fields the edit
 * changed, as they were, and redo writes them as the edit left them. Only those
 * fields, so someone who may change just their own progress can undo it too.
 */
function recordUpdate(label: string, before: Assignment, after: Assignment, patch: AssignmentPatch): UndoStep {
  const keys = Object.keys(patch) as (keyof AssignmentPatch)[]
  return recordUndo(
    label,
    () => updateAssignment(before.id, pick(before, keys)),
    () => updateAssignment(before.id, pick(after, keys)),
  )
}

/** History step for a booking that was made: undo removes it, redo puts the same one back */
const recordCreate = (label: string, made: Assignment) =>
  recordUndo(
    label,
    () => deleteAssignment(made.id),
    () => restoreAssignment(made),
  )

/** Toast a saved booking, as a warning when it over books the person. */
function announce(title: string, r: AssignmentResult, action?: { label: string; onClick: () => void }) {
  const who = userName(r.assignment.userId)
  const warning = overbookingMessage(r.overbooked)
  const opts = { description: warning ? `${who} is now ${warning.charAt(0).toLowerCase()}${warning.slice(1)}` : `${who}, ${span(r.assignment)}`, action }
  if (warning) toast.warning(title, opts)
  else toast.success(title, opts)
}

/**
 * Every edit the team schedule makes, with toasts, undo, and an optimistic
 * update for drags so the bar stays where it was dropped.
 */
export function useBoardEdits() {
  const client = useQueryClient()

  /** Optimistic: the board, its utilization and its conflicts update before the save lands. */
  const placeBar = useCallback(
    (id: Id, patch: Partial<Assignment>) =>
      client.setQueryData<ScheduleBoard>(BOARD_KEY, (b) => b && { ...b, assignments: b.assignments.map((x) => (x.id === id ? { ...x, ...patch } : x)) }),
    [client],
  )

  /** A booking as the board has it, for undo before a sheet save */
  const getBooking = useCallback(
    async (id: Id): Promise<Assignment | undefined> => {
      const fromBoard = client.getQueryData<ScheduleBoard>(BOARD_KEY)?.assignments.find((x) => x.id === id)
      return fromBoard ?? (await getScheduleBoard()).assignments.find((x) => x.id === id)
    },
    [client],
  )

  const { mutate: move, mutateAsync: updateAsync, isPending: updating } = useMutation({
    mutationFn: ({ id, patch }: { id: Id; patch: AssignmentPatch }) => updateAssignment(id, patch),
  })
  const { mutateAsync: createAsync, isPending: creating } = useMutation({ mutationFn: (input: AssignmentInput) => createAssignment(input) })
  const { mutateAsync: removeAsync, isPending: removing } = useMutation({ mutationFn: (id: Id) => deleteAssignment(id) })
  const { mutateAsync: copyAsync, isPending: copying } = useMutation({ mutationFn: (ids: Id[]) => copyAssignmentsForward(ids) })

  /** A dragged bar: new dates, and a new person when it was dropped on someone else's row */
  const drop = useCallback(
    (a: ScheduledAssignment, mode: DragMode, days: number, toUserId?: Id) => {
      const range = mode === 'move' ? shiftRange(a, days) : resizeRange(a, mode, days)
      const reassign = !!toUserId && toUserId !== a.userId
      if (!reassign && range.start === a.start && range.end === a.end) return
      const patch: AssignmentPatch = reassign ? { ...range, userId: toUserId } : range
      placeBar(a.id, patch)
      move(
        { id: a.id, patch },
        {
          onSuccess: (r) => {
            const label = reassign ? `move of ${a.title} to ${firstName(r.assignment.userId)}` : mode === 'move' ? `move of ${a.title}` : `date change on ${a.title}`
            const step = recordUpdate(label, a, r.assignment, patch)
            announce(reassign ? `Booking moved to ${userName(r.assignment.userId)}` : mode === 'move' ? 'Booking moved' : 'Dates changed', r, undoAction(step))
          },
          onError: (e) => {
            placeBar(a.id, a)
            errorToast(e)
          },
        },
      )
    },
    [placeBar, move],
  )

  const save = useCallback(
    async (id: Id, patch: AssignmentPatch) => {
      try {
        const before = await getBooking(id)
        const r = await updateAsync({ id, patch })
        const step = before ? recordUpdate(patchLabel(before.title, patch), before, r.assignment, patch) : undefined
        announce('Booking saved', r, step && undoAction(step))
        return r
      } catch (e) {
        errorToast(e)
        throw e
      }
    },
    [updateAsync, getBooking],
  )

  const book = useCallback(
    async (input: AssignmentInput) => {
      try {
        const r = await createAsync(input)
        const step = recordCreate(`new booking ${r.assignment.title} for ${firstName(r.assignment.userId)}`, r.assignment)
        announce(`${userName(r.assignment.userId)} booked on ${r.assignment.title}`, r, undoAction(step))
        return r
      } catch (e) {
        errorToast(e)
        throw e
      }
    },
    [createAsync],
  )

  const unbook = useCallback(
    async (id: Id) => {
      try {
        const removed = await removeAsync(id)
        const step = recordUndo(
          `delete of ${removed.title}`,
          () => restoreAssignment(removed),
          () => deleteAssignment(removed.id),
        )
        toast('Booking removed', {
          description: `${removed.title} for ${userName(removed.userId)}, ${span(removed)}`,
          action: undoAction(step),
        })
        return removed
      } catch (e) {
        errorToast(e)
        throw e
      }
    },
    [removeAsync],
  )

  /** Inline grid edit: one field at a time, applied at once, quiet unless it over books someone. */
  const patch = useCallback(
    (a: ScheduledAssignment, change: AssignmentPatch) => {
      placeBar(a.id, change)
      move(
        { id: a.id, patch: change },
        {
          onSuccess: (r) => {
            recordUpdate(patchLabel(a.title, change), a, r.assignment, change)
            const warning = overbookingMessage(r.overbooked)
            if (warning) toast.warning('Saved', { description: `${userName(r.assignment.userId)} is now ${warning.charAt(0).toLowerCase()}${warning.slice(1)}` })
          },
          onError: (e) => {
            placeBar(a.id, a)
            errorToast(e)
          },
        },
      )
    },
    [placeBar, move],
  )

  const copyForward = useCallback(
    async (ids: Id[]) => {
      try {
        const made = await copyAsync(ids)
        const rows = made.map((r) => r.assignment)
        const step = recordUndo(
          rows.length === 1 ? `copy of ${rows[0].title} to next sprint` : `copy of ${rows.length} bookings to next sprint`,
          async () => {
            for (const a of rows) await deleteAssignment(a.id)
          },
          async () => {
            for (const a of rows) await restoreAssignment(a)
          },
        )
        const over = made.filter((r) => r.overbooked.length).length
        const desc = `${made.length === 1 ? made[0].assignment.title : `${made.length} bookings`}, starting ${formatDate(made[0].assignment.start, 'MMM d')}`
        if (over) toast.warning(`Copied to next sprint`, { description: `${desc}. ${over} over books someone.`, action: undoAction(step) })
        else toast.success('Copied to next sprint', { description: desc, action: undoAction(step) })
        return made
      } catch (e) {
        errorToast(e)
        throw e
      }
    },
    [copyAsync],
  )

  /** History step for a split or insert */
  const recordChange = useCallback(
    (label: string, change: BookingChange) =>
      recordUndo(
        label,
        () => undoBookingChange(change),
        () => redoBookingChange(change),
      ),
    [],
  )

  /** Cut a booking in two at a day */
  const split = useCallback(
    async (a: ScheduledAssignment, day: ISODate) => {
      try {
        const change = await splitAssignment(a.id, day)
        const [first] = change.updated
        const [second] = change.created
        toast.success('Booking split', {
          description: `${a.title}: ${span(first)} and ${span(second)}`,
          action: undoAction(recordChange(`split of ${a.title}`, change)),
        })
        return change
      } catch (e) {
        errorToast(e)
        throw e
      }
    },
    [recordChange],
  )

  /** Book a task in the middle of someone's work, pushing later work out */
  const insert = useCallback(
    async (input: AssignmentInput, plan: InsertPlan) => {
      try {
        const change = await insertAssignment(input, plan)
        const task = change.created[0]
        const moved = change.before.length
        const warning = overbookingMessage(change.overbooked)
        const description = [`${userName(task.userId)}, ${span(task)}`, moved ? `${moved} ${moved === 1 ? 'booking' : 'bookings'} pushed later` : '', warning ?? '']
          .filter(Boolean)
          .join('. ')
        ;(warning ? toast.warning : toast.success)('Booking inserted', { description, action: undoAction(recordChange(`insert of ${task.title}`, change)) })
        return change
      } catch (e) {
        errorToast(e)
        throw e
      }
    },
    [recordChange],
  )

  /** A copy of a booking on this person, starting on this day, same working length */
  const pasteAt = useCallback(
    async (src: BookingCopy, userId: Id, day: ISODate, title = 'Pasted') => {
      try {
        const r = await createAsync({ ...copyInput(src), userId, ...placeLike(src, day) })
        const step = recordCreate(`${title === 'Pasted' ? 'paste' : 'duplicate'} of ${r.assignment.title}`, r.assignment)
        announce(title, r, undoAction(step))
        return r
      } catch (e) {
        errorToast(e)
        throw e
      }
    },
    [createAsync],
  )

  /** A copy right after the original, same person and length */
  const duplicate = useCallback((a: ScheduledAssignment) => pasteAt(a, a.userId, duplicateRange(a).start, 'Duplicated'), [pasteAt])

  return useMemo(
    () => ({ drop, save, book, unbook, patch, copyForward, split, insert, pasteAt, duplicate, saving: updating || creating, removing, copying }),
    [drop, save, book, unbook, patch, copyForward, split, insert, pasteAt, duplicate, updating, creating, removing, copying],
  )
}

export const useMyViewScope = () => useQuery({ queryKey: ['viewScope', 'me'], queryFn: getMyViewScope })

export const useMyBookingRights = () => useQuery({ queryKey: ['schedule', 'rights'], queryFn: () => getMyBookingRights() })

export const useTimeOffFor = (userId: Id | undefined) =>
  useQuery({ queryKey: ['schedule', 'timeOff', userId], queryFn: () => listMyTimeOff(userId), enabled: !!userId })

const timeOffInput = (t: TimeOff): Omit<TimeOffInput, 'userId'> => ({ type: t.type, label: t.label, start: t.start, end: t.end })
const whose = (t: TimeOff) => (t.userId ? ` for ${firstName(t.userId)}` : '')

/** Add PTO or comp time, with a step in the schedule's undo history */
export async function addTimeOffWithUndo(input: TimeOffInput): Promise<TimeOff> {
  const t = await addTimeOff(input)
  recordUndo(
    `${t.type}${whose(t)}`,
    () => removeTimeOff(t.id),
    () => restoreTimeOff(t),
  )
  return t
}

export async function updateTimeOffWithUndo(id: Id, input: Omit<TimeOffInput, 'userId'>): Promise<TimeOff> {
  const before = await getTimeOff(id)
  const t = await updateTimeOff(id, input)
  if (before)
    recordUndo(
      `time off change${whose(t)}`,
      () => updateTimeOff(id, timeOffInput(before)),
      () => updateTimeOff(id, input),
    )
  return t
}

export async function removeTimeOffWithUndo(id: Id): Promise<TimeOff> {
  const t = await removeTimeOff(id)
  recordUndo(
    `time off removal${whose(t)}`,
    () => restoreTimeOff(t),
    () => removeTimeOff(t.id),
  )
  return t
}

export const useAddTimeOff = () => useMutation({ mutationFn: addTimeOffWithUndo, onError: errorToast })
export const useUpdateTimeOff = () =>
  useMutation({ mutationFn: ({ id, input }: { id: Id; input: Omit<TimeOffInput, 'userId'> }) => updateTimeOffWithUndo(id, input), onError: errorToast })
export const useRemoveTimeOff = () => useMutation({ mutationFn: removeTimeOffWithUndo, onError: errorToast })

/** Admins: the order of teams and of the people on a team, shared by everyone */
export const useReorderTeams = () => useMutation({ mutationFn: (ids: Id[]) => reorderTeams(ids), onError: errorToast })
export const useSetTeamMemberOrder = () =>
  useMutation({ mutationFn: ({ teamId, ids }: { teamId: Id; ids: Id[] }) => setTeamMemberOrder(teamId, ids), onError: errorToast })
