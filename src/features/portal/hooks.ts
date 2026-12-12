import { useMutation, useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { getClientSignOff, getPortalDocumentFile, getPortalItem, getPortalProject, listPortalDocuments, listPortalItems, listPortalProjects } from '@/data/api'

/** Client portal data. Every read goes through the portal api, which checks access. */
export const usePortalProjects = () => useQuery({ queryKey: ['portal', 'projects'], queryFn: listPortalProjects })
export const usePortalProject = (id: string) => useQuery({ queryKey: ['portal', 'project', id], queryFn: () => getPortalProject(id), retry: false })
export const usePortalItems = (projectId: string) => useQuery({ queryKey: ['portal', 'items', projectId], queryFn: () => listPortalItems(projectId), retry: false })
export const usePortalItem = (id: string) => useQuery({ queryKey: ['portal', 'item', id], queryFn: () => getPortalItem(id), retry: false })
export const usePortalDocuments = (projectId: string) =>
  useQuery({ queryKey: ['portal', 'documents', projectId], queryFn: () => listPortalDocuments(projectId), retry: false })
/** The shared PDF behind a portal document, for the preview. */
export const usePortalDocumentFile = (documentId: string) =>
  useQuery({ queryKey: ['portal', 'documentFile', documentId], queryFn: () => getPortalDocumentFile(documentId), retry: false, staleTime: 60_000 })

/** Internal issue page: where client sign off stands. */
export const useClientSignOff = (issueId: string) => useQuery({ queryKey: ['issue', issueId, 'clientSignOff'], queryFn: () => getClientSignOff(issueId) })

/** Wrap a portal write as a mutation with a toast on success or failure. */
export function usePortalAction<A extends unknown[], R>(fn: (...args: A) => Promise<R>, success?: string) {
  return useMutation({
    mutationFn: (args: A) => fn(...args),
    onSuccess: () => {
      if (success) toast.success(success)
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Something went wrong'),
  })
}
