import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { fileInboxEmail, listInboxEmails, listProjectEmails, setProjectEmailStatus, type ProjectEmail } from '@/data/api'

export const useProjectEmails = (projectId: string) =>
  useQuery({ queryKey: ['project-emails', projectId], queryFn: () => listProjectEmails(projectId), enabled: !!projectId })

export const useInboxEmails = () => useQuery({ queryKey: ['project-emails', 'inbox'], queryFn: listInboxEmails })

export function useSetEmailStatus() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: ProjectEmail['status'] }) => setProjectEmailStatus(id, status),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['project-emails'] }),
  })
}

export function useFileInboxEmail() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, projectId }: { id: string; projectId: string }) => fileInboxEmail(id, projectId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['project-emails'] }),
  })
}
