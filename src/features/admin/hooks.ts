import { useMutation, useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { listContacts, listDepartments, listDivisions, listLookupValues, listProjectMembers, listProjects, listUsers } from '@/data/api'
import type { Id, LookupListName } from '@/data/types'

export const useLookupValues = (list: LookupListName, projectId: Id | null) =>
  useQuery({ queryKey: ['admin', 'lookups', list, projectId], queryFn: () => listLookupValues(list, projectId) })
export const useDivisions = () => useQuery({ queryKey: ['admin', 'divisions'], queryFn: listDivisions })
export const useDepartments = () => useQuery({ queryKey: ['admin', 'departments'], queryFn: listDepartments })
export const useUsers = () => useQuery({ queryKey: ['users'], queryFn: listUsers })
export const useContacts = () => useQuery({ queryKey: ['contacts'], queryFn: listContacts })
export const useAllProjects = () => useQuery({ queryKey: ['projects', { mine: false }], queryFn: () => listProjects() })
export const useTeam = (projectId: Id | undefined) =>
  useQuery({ queryKey: ['projectMembers', projectId], queryFn: () => listProjectMembers(projectId!), enabled: !!projectId })

/** Mutation that shows the api error as a toast. Store writes refresh queries on their own. */
export function useAdminAction<A extends unknown[], R>(fn: (...args: A) => Promise<R>, success?: (r: R) => string | undefined) {
  return useMutation({
    mutationFn: (args: A) => fn(...args),
    onSuccess: (r) => {
      const msg = success?.(r)
      if (msg) toast.success(msg)
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Something went wrong'),
  })
}
