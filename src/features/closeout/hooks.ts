import { useMutation, useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  addTrainingSession,
  closeOutProject,
  fileCloseoutItem,
  getCloseout,
  handOffToService,
  recordCloseoutSignature,
  requestCloseoutSignoff,
  sendCloseoutItem,
  setCloseoutTask,
  setPackageOwner,
  type CloseoutSignTarget,
  type TrainingInput,
} from '@/data/api'
import type { CloseoutPackageKey } from '@/data/types'

export const useCloseout = (projectId: string) =>
  useQuery({ queryKey: ['closeout', projectId], queryFn: () => getCloseout(projectId), enabled: !!projectId })

const onError = (e: Error) => toast.error(e.message)

export const useFileItem = () =>
  useMutation({ mutationFn: ({ projectId, key }: { projectId: string; key: CloseoutPackageKey }) => fileCloseoutItem(projectId, key), onError })
export const useSendItem = () =>
  useMutation({
    mutationFn: ({ projectId, key, toIds }: { projectId: string; key: CloseoutPackageKey; toIds: string[] }) => sendCloseoutItem(projectId, key, toIds),
    onError,
  })
export const useSetPackageOwner = () =>
  useMutation({
    mutationFn: ({ projectId, key, userId }: { projectId: string; key: CloseoutPackageKey; userId: string | null }) => setPackageOwner(projectId, key, userId),
    onError,
  })
export const useSetTask = () =>
  useMutation({ mutationFn: ({ projectId, key, done }: { projectId: string; key: string; done: boolean }) => setCloseoutTask(projectId, key, done), onError })
export const useAddTraining = () =>
  useMutation({ mutationFn: ({ projectId, input }: { projectId: string; input: TrainingInput }) => addTrainingSession(projectId, input), onError })
export const useRequestSignoff = () =>
  useMutation({
    mutationFn: ({ projectId, target, fromId }: { projectId: string; target: CloseoutSignTarget; fromId: string }) => requestCloseoutSignoff(projectId, target, fromId),
    onError,
  })
export const useRecordSignature = () =>
  useMutation({
    mutationFn: ({ projectId, target, name, note }: { projectId: string; target: CloseoutSignTarget; name: string; note: string }) =>
      recordCloseoutSignature(projectId, target, name, note),
    onError,
  })
export const useHandOff = () => useMutation({ mutationFn: (projectId: string) => handOffToService(projectId), onError })
export const useCloseOut = () => useMutation({ mutationFn: (projectId: string) => closeOutProject(projectId), onError })
