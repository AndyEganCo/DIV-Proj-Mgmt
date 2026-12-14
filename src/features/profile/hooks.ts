import { useMutation, useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { getProfile, removeProfilePhoto, setProfilePhoto, updateProfile, type ProfilePatch } from '@/data/api'
import type { Id } from '@/data/types'

export const useProfile = (id: Id | null) =>
  useQuery({ queryKey: ['profile', id], queryFn: () => getProfile(id!), enabled: !!id })

const onError = (e: unknown) => toast.error(e instanceof Error ? e.message : 'Something went wrong')

export function useProfileActions(id: Id) {
  const save = useMutation({
    mutationFn: (patch: ProfilePatch) => updateProfile(id, patch),
    onSuccess: () => toast.success('Profile saved'),
    onError,
  })
  const setPhoto = useMutation({
    mutationFn: (file: File) => setProfilePhoto(id, file),
    onSuccess: () => toast.success('Photo updated'),
    onError,
  })
  const removePhoto = useMutation({
    mutationFn: () => removeProfilePhoto(id),
    onSuccess: () => toast.success('Photo removed'),
    onError,
  })
  return { save, setPhoto, removePhoto }
}
