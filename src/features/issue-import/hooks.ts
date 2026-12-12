import { useMutation, useQuery } from '@tanstack/react-query'
import { importTracker, listImports, previewTrackerImport, undoImport, type ImportPreview } from '@/data/api'
import type { Id } from '@/data/types'

export const useImports = (projectId: Id) => useQuery({ queryKey: ['imports', projectId], queryFn: () => listImports(projectId) })

export const usePreviewImport = (projectId: Id) =>
  useMutation({ mutationFn: ({ name, data }: { name: string; data: ArrayBuffer }) => previewTrackerImport(projectId, name, data) })

export const useImportTracker = () => useMutation({ mutationFn: (preview: ImportPreview) => importTracker(preview) })

export const useUndoImport = () => useMutation({ mutationFn: (batchId: Id) => undoImport(batchId) })
