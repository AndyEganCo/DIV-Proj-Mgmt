import { useMutation, useQuery } from '@tanstack/react-query'
import { createIssueAtPin, getProjectPlans, placeIssuePin, removeIssuePin, type PinnedIssueInput } from '@/data/api'

export const useProjectPlans = (projectId: string) =>
  useQuery({ queryKey: ['project-plans', projectId], queryFn: () => getProjectPlans(projectId), enabled: !!projectId })

export const usePlaceIssuePin = () =>
  useMutation({
    mutationFn: ({ issueId, planId, x, y }: { issueId: string; planId: string; x: number; y: number }) => placeIssuePin(issueId, planId, x, y),
  })

export const useRemoveIssuePin = () => useMutation({ mutationFn: (issueId: string) => removeIssuePin(issueId) })

export const useCreateIssueAtPin = () =>
  useMutation({
    mutationFn: ({ projectId, planId, x, y, input }: { projectId: string; planId: string; x: number; y: number; input: PinnedIssueInput }) =>
      createIssueAtPin(projectId, planId, x, y, input),
  })
