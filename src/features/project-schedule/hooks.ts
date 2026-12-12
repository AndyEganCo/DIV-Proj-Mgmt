import { useMutation, useQuery } from '@tanstack/react-query'
import { createScheduleFromTemplate, getProjectSchedule, rebaselineSchedule, updateScheduleTask, type ScheduleTaskPatch } from '@/data/api'

export const useProjectSchedule = (projectId: string | undefined) =>
  useQuery({ queryKey: ['project-schedule', projectId], queryFn: () => getProjectSchedule(projectId!), enabled: !!projectId })

export const useUpdateScheduleTask = () => useMutation({ mutationFn: ({ id, patch }: { id: string; patch: ScheduleTaskPatch }) => updateScheduleTask(id, patch) })

export const useRebaselineSchedule = () => useMutation({ mutationFn: (projectId: string) => rebaselineSchedule(projectId) })

export const useCreateScheduleFromTemplate = () => useMutation({ mutationFn: (projectId: string) => createScheduleFromTemplate(projectId) })
