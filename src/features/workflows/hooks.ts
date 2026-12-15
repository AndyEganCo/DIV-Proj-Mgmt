import { useMutation, useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  addOutsideContact,
  addSubmittalNote,
  closeRfi,
  createRfi,
  createSubmittal,
  exportRfiLog,
  exportSubmittalLog,
  followUpRfi,
  getRfi,
  getRfiForm,
  getSubmittal,
  getWorkflowFormOptions,
  listRfis,
  listSubmittals,
  respondToRfi,
  returnSubmittal,
  sendRfi,
  submitSubmittal,
  updateRfi,
  updateSubmittal,
  voidRfi,
} from '@/data/api'
import type { Id } from '@/data/types'

export const useRfis = (projectId: Id) => useQuery({ queryKey: ['rfis', projectId], queryFn: () => listRfis(projectId), enabled: !!projectId })
export const useRfi = (id: Id | undefined) => useQuery({ queryKey: ['rfi', id], queryFn: () => getRfi(id!), enabled: !!id })
export const useSubmittals = (projectId: Id) => useQuery({ queryKey: ['submittals', projectId], queryFn: () => listSubmittals(projectId), enabled: !!projectId })
export const useSubmittal = (id: Id | undefined) => useQuery({ queryKey: ['submittal', id], queryFn: () => getSubmittal(id!), enabled: !!id })
export const useWorkflowFormOptions = (projectId: Id, enabled = true) =>
  useQuery({ queryKey: ['workflow-form-options', projectId], queryFn: () => getWorkflowFormOptions(projectId), enabled: !!projectId && enabled })

/** A mutation that shows the api's error message as a toast. */
function useAction<A extends unknown[], R>(fn: (...args: A) => Promise<R>) {
  return useMutation({ mutationFn: (args: A) => fn(...args), onError: (e) => toast.error(e instanceof Error ? e.message : 'Something went wrong') })
}

export const useCreateRfi = () => useAction(createRfi)
export const useSendRfi = () => useAction(sendRfi)
export const useRespondToRfi = () => useAction(respondToRfi)
export const useFollowUpRfi = () => useAction(followUpRfi)
export const useCloseRfi = () => useAction(closeRfi)
export const useVoidRfi = () => useAction(voidRfi)
export const useUpdateRfi = () => useAction(updateRfi)
export const useCreateSubmittal = () => useAction(createSubmittal)
export const useSubmitSubmittal = () => useAction(submitSubmittal)
export const useReturnSubmittal = () => useAction(returnSubmittal)
export const useAddSubmittalNote = () => useAction(addSubmittalNote)
export const useUpdateSubmittal = () => useAction(updateSubmittal)
export const useExportRfiLog = () => useAction(exportRfiLog)
export const useExportSubmittalLog = () => useAction(exportSubmittalLog)
export const useAddOutsideContact = () => useAction(addOutsideContact)
export const useRfiForm = () => useAction(getRfiForm)
