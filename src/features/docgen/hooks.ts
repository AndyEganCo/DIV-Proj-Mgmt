import { useMutation, useQuery } from '@tanstack/react-query'
import {
  createGeneratedDocument,
  deleteGeneratedDocument,
  fileGeneratedDocument,
  getGeneratedDocument,
  listDocgenSources,
  listGeneratedDocuments,
  updateGeneratedDocument,
} from '@/data/api'
import type { GeneratedDocKind, GeneratedForm, GeneratedSource } from '@/data/types'

export const useGeneratedDocuments = (projectId: string | undefined) =>
  useQuery({ queryKey: ['generated-docs', projectId], queryFn: () => listGeneratedDocuments(projectId!), enabled: !!projectId })

export const useGeneratedDocument = (id: string | undefined) =>
  useQuery({ queryKey: ['generated-doc', id], queryFn: () => getGeneratedDocument(id!), enabled: !!id })

export const useDocgenSources = (projectId: string | undefined) =>
  useQuery({ queryKey: ['docgen-sources', projectId], queryFn: () => listDocgenSources(projectId!), enabled: !!projectId })

export const useCreateGeneratedDocument = () =>
  useMutation({
    mutationFn: ({ projectId, kind, source }: { projectId: string; kind: GeneratedDocKind; source: GeneratedSource | null }) =>
      createGeneratedDocument(projectId, kind, source),
  })

export const useUpdateGeneratedDocument = () => useMutation({ mutationFn: ({ id, form }: { id: string; form: GeneratedForm }) => updateGeneratedDocument(id, form) })

export const useFileGeneratedDocument = () => useMutation({ mutationFn: (id: string) => fileGeneratedDocument(id) })

export const useDeleteGeneratedDocument = () => useMutation({ mutationFn: (id: string) => deleteGeneratedDocument(id) })
