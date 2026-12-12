import { useMutation, useQuery } from '@tanstack/react-query'
import {
  convertActionToIssue,
  deleteMinutesDraft,
  getMinutes,
  listMinutes,
  publishMinutes,
  saveMinutes,
  startMinutes,
  type MinutesPatch,
} from '@/data/api'

export const useMinutesList = (projectId: string) =>
  useQuery({ queryKey: ['minutes', projectId], queryFn: () => listMinutes(projectId), enabled: !!projectId })

export const useMinutes = (id: string) => useQuery({ queryKey: ['minutes-one', id], queryFn: () => getMinutes(id), enabled: !!id })

export const useStartMinutes = () => useMutation({ mutationFn: (projectId: string) => startMinutes(projectId) })
export const useSaveMinutes = () => useMutation({ mutationFn: ({ id, patch }: { id: string; patch: MinutesPatch }) => saveMinutes(id, patch) })
export const usePublishMinutes = () => useMutation({ mutationFn: (id: string) => publishMinutes(id) })
export const useDeleteMinutes = () => useMutation({ mutationFn: (id: string) => deleteMinutesDraft(id) })
export const useConvertAction = () =>
  useMutation({ mutationFn: ({ minutesId, actionId }: { minutesId: string; actionId: string }) => convertActionToIssue(minutesId, actionId) })
