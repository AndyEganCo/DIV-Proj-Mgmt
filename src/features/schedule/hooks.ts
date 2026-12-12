import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useMemo } from 'react'
import { toast } from 'sonner'
import {
  createAssignment,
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
import type { Assignment, Id } from '@/data/types'
import { formatDate } from '@/lib/dates'
import type { DragMode } from './ScheduleGrid'

const BOARD_KEY = ['schedule', 'board'] as const

export const useScheduleBoard = () =>
  useQuery({
    queryKey: BOARD_KEY,
    queryFn: () => getScheduleBoard(),
  })

export const useAssignmentActivity = (id: Id | undefined) =>
  useQuery({
    queryKey: ['schedule', 'activity', id],
    queryFn: () => getAssignmentActivity(id!),
    enabled: !!id,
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
 * Every edit the people board makes, with toasts, undo, and an optimistic
 * update for drags so the bar stays where it was dropped.
 */
export function useBoardEdits() {
  const client = useQueryClient()

  const placeBar = useCallback(
    (id: Id, range: Pick<Assignment, 'start' | 'end'>) =>
      client.setQueryData<ScheduleBoard>(BOARD_KEY, (b) => b && { ...b, assignments: b.assignments.map((x) => (x.id === id ? { ...x, ...range } : x)) }),
    [client],
  )

  const { mutate: move, mutateAsync: updateAsync, isPending: updating } = useMutation({
    mutationFn: ({ id, patch }: { id: Id; patch: AssignmentPatch }) => updateAssignment(id, patch),
  })
  const { mutateAsync: createAsync, isPending: creating } = useMutation({ mutationFn: (input: AssignmentInput) => createAssignment(input) })
  const { mutateAsync: removeAsync, isPending: removing } = useMutation({ mutationFn: (id: Id) => deleteAssignment(id) })

  const undoDates = useCallback(
    (before: Assignment) => {
      placeBar(before.id, before)
      updateAssignment(before.id, { start: before.start, end: before.end })
        .then(() => toast('Change undone', { description: `${before.title} is back to ${span(before)}` }))
        .catch(errorToast)
    },
    [placeBar],
  )

  const drop = useCallback(
    (a: ScheduledAssignment, mode: DragMode, days: number) => {
      const range = mode === 'move' ? shiftRange(a, days) : resizeRange(a, mode, days)
      if (range.start === a.start && range.end === a.end) return
      placeBar(a.id, range)
      move(
        { id: a.id, patch: range },
        {
          onSuccess: (r) => announce(mode === 'move' ? 'Booking moved' : 'Dates changed', r, { label: 'Undo', onClick: () => undoDates(a) }),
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

  return useMemo(
    () => ({ drop, save, book, unbook, saving: updating || creating, removing }),
    [drop, save, book, unbook, updating, creating, removing],
  )
}
