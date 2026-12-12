import { useQuery } from '@tanstack/react-query'
import { compareBom, getDocument, listDocuments, listUsers } from '@/data/api'
import type { User } from '@/data/types'

export const useDocuments = (projectId: string | undefined) =>
  useQuery({ queryKey: ['documents', projectId], queryFn: () => listDocuments(projectId!), enabled: !!projectId })

export const useDocument = (id: string | undefined) =>
  useQuery({ queryKey: ['document', id], queryFn: () => getDocument(id!), enabled: !!id })

export const useBomCompare = (fromId: string | undefined, toId: string | undefined) =>
  useQuery({ queryKey: ['bomCompare', fromId, toId], queryFn: () => compareBom(fromId!, toId!), enabled: !!fromId && !!toId })

/** Users by id, for showing who issued or sent a revision. */
export function useUserMap() {
  const { data = [] } = useQuery({ queryKey: ['users'], queryFn: listUsers })
  return new Map<string, User>(data.map((u) => [u.id, u]))
}
