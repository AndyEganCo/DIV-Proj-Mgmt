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
import type { Assignment, Id, ISODate } from '@/data/types'
import { formatDate } from '@/lib/dates'
import type { DragMode } from './Timeline'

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

  const { mutate: move, mutateAsync: updateAsync, isPending: updating } = useMutation({
    mutationFn: ({ id, patch }: { id: Id; patch: AssignmentPatch }) => updateAssignment(id, patch),
  })
  const { mutateAsync: createAsync, isPending: creating } = useMutation({ mutationFn: (input: AssignmentInput) => createAssignment(input) })
  const { mutateAsync: removeAsync, isPending: removing } = useMutation({ mutationFn: (id: Id) => deleteAssignment(id) })
  const { mutateAsync: copyAsync, isPending: copying } = useMutation({ mutationFn: (ids: Id[]) => copyAssignmentsForward(ids) })

  const undoDates = useCallback(
    (before: Assignment) => {
      placeBar(before.id, before)
      updateAssignment(before.id, { start: before.start, end: before.end, userId: before.userId })
        .then(() => toast('Change undone', { description: `${before.title} is back with ${userName(before.userId)}, ${span(before)}` }))
        .catch(errorToast)
    },
    [placeBar],
  )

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
          onSuccess: (r) =>
            announce(reassign ? `Booking moved to ${userName(r.assignment.userId)}` : mode === 'move' ? 'Booking moved' : 'Dates changed', r, {
              label: 'Undo',
              onClick: () => undoDates(a),
            }),
          onError: (e) => {
            placeBar(a.id, a)
            errorToast(e)
          },
        },
      )
    },
    [placeBar, move, undoDates],
  )

  const save = useCallback(
    async (id: Id, patch: AssignmentPatch) => {
      try {
        const r = await updateAsync({ id, patch })
        announce('Booking saved', r)
        return r
      } catch (e) {
        errorToast(e)
        throw e
      }
    },
    [updateAsync],
  )

  const book = useCallback(
    async (input: AssignmentInput) => {
      try {
        const r = await createAsync(input)
        announce(`${userName(r.assignment.userId)} booked on ${r.assignment.title}`, r)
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
        toast('Booking removed', {
          description: `${removed.title} for ${userName(removed.userId)}, ${span(removed)}`,
          action: {
            label: 'Undo',
            onClick: () =>
              restoreAssignment(removed)
                .then(() => toast.success('Booking restored'))
                .catch(errorToast),
          },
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
        const over = made.filter((r) => r.overbooked.length).length
        const desc = `${made.length === 1 ? made[0].assignment.title : `${made.length} tasks`}, starting ${formatDate(made[0].assignment.start, 'MMM d')}`
        if (over) toast.warning(`Copied to next sprint`, { description: `${desc}. ${over} over books someone.` })
        else toast.success('Copied to next sprint', { description: desc })
        return made
      } catch (e) {
        errorToast(e)
        throw e
      }
    },
    [copyAsync],
  )

  const undoChange = useCallback(
    (change: BookingChange, what: string) =>
      undoBookingChange(change)
        .then(() => toast(`${what} undone`))
        .catch(errorToast),
    [],
  )

  /** Cut a booking in two at a day */
  const split = useCallback(
    async (a: ScheduledAssignment, day: ISODate) => {
      try {
        const change = await splitAssignment(a.id, day)
        const [first] = change.updated
        const [second] = change.created
        toast.success('Task split', {
          description: `${a.title}: ${span(first)} and ${span(second)}`,
          action: { label: 'Undo', onClick: () => undoChange(change, 'Split') },
        })
        return change
      } catch (e) {
        errorToast(e)
        throw e
      }
    },
    [undoChange],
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
        ;(warning ? toast.warning : toast.success)('Task inserted', { description, action: { label: 'Undo', onClick: () => undoChange(change, 'Insert') } })
        return change
      } catch (e) {
        errorToast(e)
        throw e
      }
    },
    [undoChange],
  )

  /** A copy of a booking on this person, starting on this day, same working length */
  const pasteAt = useCallback(
    async (src: BookingCopy, userId: Id, day: ISODate, title = 'Pasted') => {
      try {
        const r = await createAsync({ ...copyInput(src), userId, ...placeLike(src, day) })
        announce(title, r, {
          label: 'Undo',
          onClick: () =>
            deleteAssignment(r.assignment.id)
              .then(() => toast(`${title === 'Pasted' ? 'Paste' : title} undone`))
              .catch(errorToast),
        })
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

export const useAddTimeOff = () => useMutation({ mutationFn: (input: TimeOffInput) => addTimeOff(input), onError: errorToast })
export const useUpdateTimeOff = () =>
  useMutation({ mutationFn: ({ id, input }: { id: Id; input: Omit<TimeOffInput, 'userId'> }) => updateTimeOff(id, input), onError: errorToast })
export const useRemoveTimeOff = () => useMutation({ mutationFn: (id: Id) => removeTimeOff(id), onError: errorToast })

/** Admins: the order of teams and of the people on a team, shared by everyone */
export const useReorderTeams = () => useMutation({ mutationFn: (ids: Id[]) => reorderTeams(ids), onError: errorToast })
export const useSetTeamMemberOrder = () =>
  useMutation({ mutationFn: ({ teamId, ids }: { teamId: Id; ids: Id[] }) => setTeamMemberOrder(teamId, ids), onError: errorToast })
