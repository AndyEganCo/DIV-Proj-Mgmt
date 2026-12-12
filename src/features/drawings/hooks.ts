import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  addDrawingItem,
  answerDrawingItem,
  applyDrawingDefaults,
  getDrawingSummary,
  getProjectDrawings,
  listDesignDefaults,
  raiseFromPrompt,
  removeDrawingItem,
  setDrawingItemNote,
  setDrawingPhase,
  updateDrawingItem,
  type DrawingLineInput,
  type ProjectDrawings,
} from '@/data/api'
import type { DesignAnswer, DesignListKind, DrawingPhase, Id } from '@/data/types'

export const useProjectDrawings = (projectId: string | undefined) =>
  useQuery({ queryKey: ['drawings', projectId], queryFn: () => getProjectDrawings(projectId!), enabled: !!projectId })

export const useDrawingSummary = (projectId: string | undefined) =>
  useQuery({ queryKey: ['drawingSummary', projectId], queryFn: () => getDrawingSummary(projectId!), enabled: !!projectId })

export const useDesignDefaults = (kind: DesignListKind) => useQuery({ queryKey: ['designDefaults', kind], queryFn: () => listDesignDefaults(kind) })

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : 'That did not save')

/** Answer shows right away so a DE can work down the list fast; a failure rolls it back. */
export function useAnswer(projectId: Id) {
  const qc = useQueryClient()
  const key = ['drawings', projectId]
  return useMutation({
    mutationFn: ({ itemId, answer }: { itemId: Id; answer: DesignAnswer | null }) => answerDrawingItem(itemId, answer),
    onMutate: async ({ itemId, answer }) => {
      await qc.cancelQueries({ queryKey: key })
      const before = qc.getQueryData<ProjectDrawings | null>(key)
      if (before) {
        const patch = <T extends { id: Id }>(rows: T[]) => rows.map((r) => (r.id === itemId ? { ...r, answer } : r))
        qc.setQueryData<ProjectDrawings>(key, { ...before, checks: patch(before.checks), prompts: patch(before.prompts) })
      }
      return { before }
    },
    onError: (e, _v, ctx) => {
      if (ctx?.before) qc.setQueryData(key, ctx.before)
      fail(e)
    },
  })
}

export const useNote = () => useMutation({ mutationFn: ({ itemId, note }: { itemId: Id; note: string }) => setDrawingItemNote(itemId, note), onError: fail })

export const useRaise = () =>
  useMutation({
    mutationFn: ({ itemId, kind }: { itemId: Id; kind: 'issue' | 'rfi' }) => raiseFromPrompt(itemId, kind),
    onSuccess: (issue) => toast.success(`${issue.tags.includes('rfi') ? 'RFI' : 'Issue'} T-${String(issue.seq).padStart(4, '0')} logged`),
    onError: fail,
  })

export const usePhase = (projectId: Id) => useMutation({ mutationFn: (phase: DrawingPhase) => setDrawingPhase(projectId, phase), onError: fail })

export const useApplyDefaults = (projectId: Id) =>
  useMutation({
    mutationFn: () => applyDrawingDefaults(projectId),
    onSuccess: (n) => toast.success(n ? `Added ${n} ${n === 1 ? 'line' : 'lines'} from company defaults` : 'Already up to date'),
    onError: fail,
  })

export const useAddItem = (projectId: Id) => useMutation({ mutationFn: (input: DrawingLineInput) => addDrawingItem(projectId, input), onError: fail })

export const useUpdateItem = () =>
  useMutation({ mutationFn: ({ itemId, input }: { itemId: Id; input: Omit<DrawingLineInput, 'kind'> }) => updateDrawingItem(itemId, input), onError: fail })

export const useRemoveItem = () =>
  useMutation({ mutationFn: (itemId: Id) => removeDrawingItem(itemId), onSuccess: () => toast.success('Removed from this project'), onError: fail })
