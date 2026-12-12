import { useMutation, useQuery } from '@tanstack/react-query'
import { getMeetingAgenda, getMeetingDigestPreview, getTrackerExport, sendMeetingDigest, updateIssue } from '@/data/api'
import { downloadTracker } from './xlsx'

export const useMeetingAgenda = (projectId: string) =>
  useQuery({ queryKey: ['meeting', projectId], queryFn: () => getMeetingAgenda(projectId), enabled: !!projectId })

export const useMeetingDigest = (projectId: string, enabled: boolean) =>
  useQuery({ queryKey: ['meeting-digest', projectId], queryFn: () => getMeetingDigestPreview(projectId), enabled: !!projectId && enabled })

export const useSendMeetingDigest = (projectId: string) => useMutation({ mutationFn: () => sendMeetingDigest(projectId) })

export const useUpdateNextStep = () =>
  useMutation({ mutationFn: ({ id, nextStep }: { id: string; nextStep: string }) => updateIssue(id, { nextStep }) })

export const useSetOnAgenda = () =>
  useMutation({ mutationFn: ({ id, onAgenda }: { id: string; onAgenda: boolean }) => updateIssue(id, { meetingAgenda: onAgenda }) })

/** Builds the workbook and starts the download. Resolves to the file name. */
export const useExportTracker = (projectId: string) =>
  useMutation({
    mutationFn: async (scope: 'agenda' | 'all') => {
      const data = await getTrackerExport(projectId, scope)
      if (!data) throw new Error('Project not found')
      await downloadTracker(data)
      return data
    },
  })
