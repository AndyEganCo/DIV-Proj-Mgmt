import { useMutation, useQuery } from '@tanstack/react-query'
import {
  createStatusReportDraft,
  deleteStatusReportDraft,
  getProjectStatus,
  getStatusReport,
  getStatusSuggestions,
  listStatusReports,
  publishStatusReport,
  updateMilestone,
  updateStatusReportDraft,
  type StatusReportPatch,
} from '@/data/api'
import type { Milestone } from '@/data/types'

export const useProjectStatus = (projectId: string | undefined) =>
  useQuery({ queryKey: ['project-status', projectId], queryFn: () => getProjectStatus(projectId!), enabled: !!projectId })

export const useStatusReports = (projectId: string | undefined) =>
  useQuery({ queryKey: ['status-reports', projectId], queryFn: () => listStatusReports(projectId!), enabled: !!projectId })

export const useStatusReport = (reportId: string | undefined) =>
  useQuery({ queryKey: ['status-report', reportId], queryFn: () => getStatusReport(reportId!), enabled: !!reportId })

export const useCreateStatusDraft = () => useMutation({ mutationFn: (projectId: string) => createStatusReportDraft(projectId) })

export const useUpdateStatusDraft = () =>
  useMutation({ mutationFn: ({ id, patch }: { id: string; patch: StatusReportPatch }) => updateStatusReportDraft(id, patch) })

export const usePublishStatusReport = () => useMutation({ mutationFn: (id: string) => publishStatusReport(id) })

export const useDeleteStatusDraft = () => useMutation({ mutationFn: (id: string) => deleteStatusReportDraft(id) })

export const useStatusSuggestions = () => useMutation({ mutationFn: (projectId: string) => getStatusSuggestions(projectId) })

export const useUpdateMilestone = () =>
  useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<Pick<Milestone, 'start' | 'target' | 'percentComplete'>> }) => updateMilestone(id, patch),
  })
