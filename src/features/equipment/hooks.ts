import { useMutation, useQuery } from '@tanstack/react-query'
import { getD365Header, getItemsRequired, getToldVsSold, syncProjectFromD365 } from '@/data/api'

export const useItemsRequired = (projectId: string | undefined) =>
  useQuery({ queryKey: ['itemsRequired', projectId], queryFn: () => getItemsRequired(projectId!), enabled: !!projectId })

export const useToldVsSold = (projectId: string | undefined) =>
  useQuery({ queryKey: ['toldVsSold', projectId], queryFn: () => getToldVsSold(projectId!), enabled: !!projectId })

export const useD365Header = (projectId: string | undefined) =>
  useQuery({ queryKey: ['d365Header', projectId], queryFn: () => getD365Header(projectId!), enabled: !!projectId })

export const useSyncFromD365 = () => useMutation({ mutationFn: (projectId: string) => syncProjectFromD365(projectId) })
