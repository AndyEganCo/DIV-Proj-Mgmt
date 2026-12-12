import { useMutation, useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  getChangeOrder,
  getPortalChangeOrder,
  listChangeOrders,
  listChangeOrdersForIssue,
  listChangeOrdersForRfi,
  listIssues,
  listPortalChangeOrders,
  listRfis,
} from '@/data/api'
import type { Id } from '@/data/types'

export const useChangeOrderLog = (projectId: Id | undefined) =>
  useQuery({ queryKey: ['changeOrders', projectId], queryFn: () => listChangeOrders(projectId!), enabled: !!projectId })

export const useChangeOrder = (id: Id | undefined) => useQuery({ queryKey: ['changeOrder', id], queryFn: () => getChangeOrder(id!), enabled: !!id })

export const useProjectIssues = (projectId: Id | undefined) =>
  useQuery({ queryKey: ['issues', 'byProject', projectId], queryFn: () => listIssues({ projectId: projectId! }), enabled: !!projectId })

export const usePortalChangeOrders = (projectId: Id) =>
  useQuery({ queryKey: ['portal', 'changeOrders', projectId], queryFn: () => listPortalChangeOrders(projectId), retry: false })

export const usePortalChangeOrder = (id: Id) => useQuery({ queryKey: ['portal', 'changeOrder', id], queryFn: () => getPortalChangeOrder(id), retry: false })

/** Wrap a change order write as a mutation with a toast on success or failure. */
export function useCoAction<A extends unknown[], R>(fn: (...args: A) => Promise<R>, success?: string | ((r: R) => string)) {
  return useMutation({
    mutationFn: (args: A) => fn(...args),
    onSuccess: (r) => {
      if (success) toast.success(typeof success === 'function' ? success(r) : success)
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Something went wrong'),
  })
}

export const useIssueChangeOrders = (issueId: Id) =>
  useQuery({ queryKey: ['changeOrders', 'issue', issueId], queryFn: () => listChangeOrdersForIssue(issueId) })

export const useProjectRfis = (projectId: Id | undefined) =>
  useQuery({ queryKey: ['rfis', projectId], queryFn: () => listRfis(projectId!), enabled: !!projectId })

export const useRfiChangeOrders = (rfiId: Id) =>
  useQuery({ queryKey: ['changeOrders', 'rfi', rfiId], queryFn: () => listChangeOrdersForRfi(rfiId) })
