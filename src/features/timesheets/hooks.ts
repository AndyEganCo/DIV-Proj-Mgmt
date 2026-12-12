import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  approveTimesheet,
  approveTimesheets,
  countPendingTimesheets,
  getApprovalQueue,
  getTimesheet,
  getUtilization,
  listMyTimesheetWeeks,
  recallTimesheet,
  remindMissingTimesheets,
  returnTimesheet,
  saveTimesheet,
  submitTimesheet,
  type TimesheetRowInput,
} from '@/data/api'
import type { Id, ISODate } from '@/data/types'

const onError = (e: Error) => toast.error(e.message)

export const useTimesheet = (weekStart: ISODate) =>
  useQuery({ queryKey: ['timesheets', 'week', weekStart], queryFn: () => getTimesheet(weekStart), placeholderData: keepPreviousData })

export const useMyWeeks = () => useQuery({ queryKey: ['timesheets', 'mine'], queryFn: () => listMyTimesheetWeeks() })

export const useApprovalQueue = () => useQuery({ queryKey: ['timesheets', 'queue'], queryFn: getApprovalQueue })

export const usePendingTimesheets = () => useQuery({ queryKey: ['timesheets', 'pending'], queryFn: countPendingTimesheets })

export const useUtilization = (weeksBack = 6) => useQuery({ queryKey: ['timesheets', 'utilization', weeksBack], queryFn: () => getUtilization(weeksBack) })

type WeekRows = { weekStart: ISODate; rows: TimesheetRowInput[] }

export const useSaveTimesheet = () => useMutation({ mutationFn: ({ weekStart, rows }: WeekRows) => saveTimesheet(weekStart, rows), onError })
export const useSubmitTimesheet = () => useMutation({ mutationFn: ({ weekStart, rows }: WeekRows) => submitTimesheet(weekStart, rows), onError })
export const useRecallTimesheet = () => useMutation({ mutationFn: (weekStart: ISODate) => recallTimesheet(weekStart), onError })
export const useApproveTimesheet = () => useMutation({ mutationFn: (id: Id) => approveTimesheet(id), onError })
export const useApproveTimesheets = () => useMutation({ mutationFn: (ids: Id[]) => approveTimesheets(ids), onError })
export const useReturnTimesheet = () => useMutation({ mutationFn: ({ id, note }: { id: Id; note: string }) => returnTimesheet(id, note), onError })
export const useRemindTimesheets = () => useMutation({ mutationFn: (ids: Id[]) => remindMissingTimesheets(ids), onError })
