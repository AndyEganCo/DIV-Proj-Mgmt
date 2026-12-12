import { useMutation, useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  getIssue,
  getIssueHistory,
  listContacts,
  listDrawingRevisionOptions,
  listLocations,
  listLookup,
  listProjectMembers,
  listUsers,
} from '@/data/api'
import type { LookupListName } from '@/data/types'

/** Data hooks for the issue detail screen. Every store write refreshes these automatically. */
export const useIssueDetail = (issueId: string | undefined) =>
  useQuery({ queryKey: ['issue', issueId], queryFn: () => getIssue(issueId!), enabled: !!issueId })

export const useIssueHistory = (issueId: string) => useQuery({ queryKey: ['issue', issueId, 'history'], queryFn: () => getIssueHistory(issueId) })

export const useProjectMembers = (projectId: string) =>
  useQuery({ queryKey: ['projectMembers', projectId], queryFn: () => listProjectMembers(projectId) })

export const useContacts = () => useQuery({ queryKey: ['contacts'], queryFn: listContacts })

export const useLocations = (projectId: string) => useQuery({ queryKey: ['locations', projectId], queryFn: () => listLocations(projectId) })

export const useLookup = (list: LookupListName, projectId: string) =>
  useQuery({ queryKey: ['lookup', list, projectId], queryFn: () => listLookup(list, projectId) })

export const useRevisionOptions = (projectId: string) =>
  useQuery({ queryKey: ['drawingRevisions', projectId], queryFn: () => listDrawingRevisionOptions(projectId) })

/** Wrap an api call as a mutation that shows a toast when it fails. */
export function useAction<A extends unknown[], R>(fn: (...args: A) => Promise<R>, success?: string) {
  return useMutation({
    mutationFn: (args: A) => fn(...args),
    onSuccess: () => {
      if (success) toast.success(success)
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Something went wrong'),
  })
}

export const useUsers = () => useQuery({ queryKey: ['users'], queryFn: listUsers })

export type IssueDetailData = NonNullable<Awaited<ReturnType<typeof getIssue>>>
