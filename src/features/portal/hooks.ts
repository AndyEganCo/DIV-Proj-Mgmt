import { useMutation, useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  getClientSignOff,
  getPortalDecisions,
  getPortalDocumentFile,
  getPortalItem,
  getPortalOverview,
  getPortalPeople,
  getPortalProject,
  getPortalSchedule,
  getPortalService,
  getPortalSiteUpdates,
  listPortalDocuments,
  listPortalItems,
  listPortalMessages,
  listPortalProjects,
  listPortalResources,
} from '@/data/api'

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

// ---------- Project hub sections ----------
export const usePortalOverview = (projectId: string) =>
  useQuery({ queryKey: ['portal', 'overview', projectId], queryFn: () => getPortalOverview(projectId), retry: false })
export const usePortalSchedule = (projectId: string) =>
  useQuery({ queryKey: ['portal', 'schedule', projectId], queryFn: () => getPortalSchedule(projectId), retry: false })
export const usePortalSiteUpdates = (projectId: string) =>
  useQuery({ queryKey: ['portal', 'site', projectId], queryFn: () => getPortalSiteUpdates(projectId), retry: false })
export const usePortalDecisions = (projectId: string) =>
  useQuery({ queryKey: ['portal', 'decisions', projectId], queryFn: () => getPortalDecisions(projectId), retry: false })
export const usePortalMessages = (projectId: string) =>
  useQuery({ queryKey: ['portal', 'messages', projectId], queryFn: () => listPortalMessages(projectId), retry: false })
export const usePortalResources = (projectId: string) =>
  useQuery({ queryKey: ['portal', 'resources', projectId], queryFn: () => listPortalResources(projectId), retry: false })
export const usePortalService = (projectId: string) =>
  useQuery({ queryKey: ['portal', 'service', projectId], queryFn: () => getPortalService(projectId), retry: false })
export const usePortalPeople = (projectId: string) =>
  useQuery({ queryKey: ['portal', 'people', projectId], queryFn: () => getPortalPeople(projectId), retry: false })
