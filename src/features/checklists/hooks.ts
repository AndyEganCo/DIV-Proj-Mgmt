import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  addChecklistLine,
  deleteChecklist,
  applyChecklistTemplate,
  listChecklistAssignees,
  markSectionDone,
  moveChecklistLine,
  moveLineIn,
  listProjectChecklistTasks,
  removeChecklistLine,
  getChecklist,
  getProjectChecklistSummary,
  listChecklists,
  listChecklistTemplates,
  listLocations,
  logIssueFromChecklistLine,
  signOffChecklist,
  updateChecklistLine,
  type ChecklistDetail,
  type ChecklistLinePatch,
  type ChecklistLineMove,
} from '@/data/api'
import type { ChecklistSignoffRole, Id } from '@/data/types'

export const useChecklists = (projectId: string | undefined) =>
  useQuery({ queryKey: ['checklists', projectId], queryFn: () => listChecklists(projectId!), enabled: !!projectId })

export const useChecklist = (id: string | undefined) => useQuery({ queryKey: ['checklist', id], queryFn: () => getChecklist(id!), enabled: !!id })

export const useChecklistTemplates = () => useQuery({ queryKey: ['checklistTemplates'], queryFn: listChecklistTemplates })

export const useProjectLocations = (projectId: string) => useQuery({ queryKey: ['locations', projectId], queryFn: () => listLocations(projectId) })

export const useChecklistSummary = (projectId: string | undefined) =>
  useQuery({ queryKey: ['checklistSummary', projectId], queryFn: () => getProjectChecklistSummary(projectId!), enabled: !!projectId })

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : 'That did not save')

export const useApplyTemplate = () => useMutation({ mutationFn: applyChecklistTemplate, onError: fail })

/**
 * Save one line. The result shows on screen right away so a tech can work
 * down the list without waiting on the network; a failure rolls it back.
 */
export function useUpdateLine(checklistId: Id) {
  const qc = useQueryClient()
  const key = ['checklist', checklistId]
  return useMutation({
    mutationFn: ({ itemId, patch }: { itemId: Id; patch: ChecklistLinePatch }) => updateChecklistLine(checklistId, itemId, patch),
    onMutate: async ({ itemId, patch }) => {
      await qc.cancelQueries({ queryKey: key })
      const before = qc.getQueryData<ChecklistDetail | null>(key)
      if (before)
        qc.setQueryData<ChecklistDetail>(key, {
          ...before,
          checklist: { ...before.checklist, items: before.checklist.items.map((i) => (i.id === itemId ? { ...i, ...patch } : i)) },
        })
      return { before }
    },
    onError: (e, _v, ctx) => {
      if (ctx?.before) qc.setQueryData(key, ctx.before)
      fail(e)
    },
  })
}

export const useLogIssue = (checklistId: Id) =>
  useMutation({ mutationFn: (itemId: Id) => logIssueFromChecklistLine(checklistId, itemId), onError: fail })

export const useSignOff = (checklistId: Id) =>
  useMutation({ mutationFn: (role: ChecklistSignoffRole) => signOffChecklist(checklistId, role), onError: fail })

export const useAssignees = (projectId: string) =>
  useQuery({ queryKey: ['checklistAssignees', projectId], queryFn: () => listChecklistAssignees(projectId), enabled: !!projectId })

export const useAddLine = (checklistId: Id) =>
  useMutation({ mutationFn: ({ text, sectionId }: { text: string; sectionId?: Id }) => addChecklistLine(checklistId, text, sectionId), onError: fail })

export const useRemoveLine = (checklistId: Id) => useMutation({ mutationFn: (itemId: Id) => removeChecklistLine(checklistId, itemId), onError: fail })

export const useMarkSectionDone = (checklistId: Id) =>
  useMutation({ mutationFn: (sectionId: Id) => markSectionDone(checklistId, sectionId), onError: fail })

export const useDeleteChecklist = () => useMutation({ mutationFn: deleteChecklist, onError: fail })

/** Move a task. The new order shows at once; a failure puts it back. */
export function useMoveLine(checklistId: Id) {
  const qc = useQueryClient()
  const key = ['checklist', checklistId]
  return useMutation({
    mutationFn: ({ itemId, to }: { itemId: Id; to: ChecklistLineMove }) => moveChecklistLine(checklistId, itemId, to),
    onMutate: async ({ itemId, to }) => {
      await qc.cancelQueries({ queryKey: key })
      const before = qc.getQueryData<ChecklistDetail | null>(key)
      if (before) qc.setQueryData<ChecklistDetail>(key, { ...before, checklist: { ...before.checklist, items: moveLineIn(before.checklist.items, itemId, to) } })
      return { before }
    },
    onError: (e, _v, ctx) => {
      if (ctx?.before) qc.setQueryData(key, ctx.before)
      fail(e)
    },
  })
}

export const useProjectChecklistTasks = (projectId: string | undefined) =>
  useQuery({ queryKey: ['checklistTasks', projectId], queryFn: () => listProjectChecklistTasks(projectId!), enabled: !!projectId })
