import { useMutation, useQuery } from '@tanstack/react-query'
import { compareBom, getDocument, getDocumentFile, getRevisionDraftContext, getSupersededRevisionHint, issueRevision, listDocuments, listUsers, previewBomRevision } from '@/data/api'
import type { BomLine, User } from '@/data/types'

export const useDocuments = (projectId: string | undefined) =>
  useQuery({ queryKey: ['documents', projectId], queryFn: () => listDocuments(projectId!), enabled: !!projectId })

export const useDocument = (id: string | undefined) =>
  useQuery({ queryKey: ['document', id], queryFn: () => getDocument(id!), enabled: !!id })

export const useBomCompare = (fromId: string | undefined, toId: string | undefined) =>
  useQuery({ queryKey: ['bomCompare', fromId, toId], queryFn: () => compareBom(fromId!, toId!), enabled: !!fromId && !!toId })

/** Users by id, for showing who issued or sent a revision. */
export function useUserMap() {
  const { data = [] } = useQuery({ queryKey: ['users'], queryFn: listUsers })
  return new Map<string, User>(data.map((u) => [u.id, u]))
}

/** Suggested label, recipients and current BOM for the issue revision form. */
export const useRevisionDraftContext = (documentId: string | undefined) =>
  useQuery({ queryKey: ['revisionDraft', documentId], queryFn: () => getRevisionDraftContext(documentId!), enabled: !!documentId })

/** Compare pasted BOM lines with the current revision. */
export const useBomPreview = (documentId: string, lines: BomLine[] | null) =>
  useQuery({ queryKey: ['bomPreview', documentId, lines], queryFn: () => previewBomRevision(documentId, lines!), enabled: !!lines?.length })

export const useIssueRevision = () => useMutation({ mutationFn: issueRevision })

/** What replaced the revision an issue was found on, if anything did. */
export const useSupersededRevisionHint = (revisionId: string | null | undefined) =>
  useQuery({ queryKey: ['supersededHint', revisionId], queryFn: () => getSupersededRevisionHint(revisionId!), enabled: !!revisionId })

/** The SharePoint file behind a revision (current when revisionId is left out), for previews. */
export const useDocumentFile = (documentId: string | undefined, revisionId?: string | null) =>
  useQuery({ queryKey: ['documentFile', documentId, revisionId ?? 'current'], queryFn: () => getDocumentFile(documentId!, revisionId), enabled: !!documentId, staleTime: 60_000 })
