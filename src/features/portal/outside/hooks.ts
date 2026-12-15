import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  canManagePortal,
  getOutsideProject,
  invitePortalPerson,
  listOutsideMessages,
  listOutsideProjects,
  listPortalAccess,
  removePortalPerson,
  resendPortalInvite,
  sendOutsideMessage,
  type OutsideMessage,
} from '@/data/api'

/**
 * The beta portal reads from the server on every visit (no store sync for people outside
 * Diversified), so these queries refresh themselves: a minute for the conversation.
 */
export const useOutsideProjects = () => useQuery({ queryKey: ['outside', 'projects'], queryFn: listOutsideProjects })
export const useOutsideProject = (id: string) =>
  useQuery({
    queryKey: ['outside', 'project', id],
    queryFn: () => getOutsideProject(id),
    retry: false,
    refetchInterval: 60_000,
  })

/** The conversation on a project, for staff (Client portal tab). */
export const useOutsideMessages = (projectId: string) =>
  useQuery({
    queryKey: ['outside', 'messages', projectId],
    queryFn: () => listOutsideMessages(projectId),
    retry: false,
    refetchInterval: 60_000,
  })

export function useSendOutsideMessage(projectId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: string) => sendOutsideMessage(projectId, body),
    onSuccess: (messages: OutsideMessage[]) => {
      qc.setQueryData(['outside', 'messages', projectId], messages)
      void qc.invalidateQueries({
        queryKey: ['outside', 'project', projectId],
      })
      toast.success('Message sent')
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'The message was not sent'),
  })
}

// ---------------------------------------------------------------- staff side

export const usePortalAccess = (projectId: string) =>
  useQuery({
    queryKey: ['outside', 'access', projectId],
    queryFn: () => listPortalAccess(projectId),
    retry: false,
  })
export const useCanManagePortal = (projectId: string) =>
  useQuery({
    queryKey: ['outside', 'canManage', projectId],
    queryFn: () => canManagePortal(projectId),
    retry: false,
  })

function useAccessAction<A, R>(projectId: string, fn: (a: A) => Promise<R>, success: (r: R) => string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['outside', 'access', projectId] })
      toast.success(success(r))
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Something went wrong'),
  })
}

export const useInvitePortalPerson = (projectId: string) =>
  useAccessAction(projectId, invitePortalPerson, (r) =>
    r.emailed ? 'Access given. The invite email is on its way.' : 'Access given. The invite email did not go out, send it again from the list.',
  )
export const useResendPortalInvite = (projectId: string) =>
  useAccessAction(
    projectId,
    (userId: string) => resendPortalInvite(projectId, userId),
    () => 'Invite sent again',
  )
export const useRemovePortalPerson = (projectId: string) =>
  useAccessAction(
    projectId,
    (userId: string) => removePortalPerson(projectId, userId),
    () => 'Access taken away',
  )
