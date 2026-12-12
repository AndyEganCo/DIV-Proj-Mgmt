import { useQuery } from '@tanstack/react-query'
import { getProjectBudget } from '@/data/api'

export const useProjectBudget = (projectId: string | undefined) =>
  useQuery({ queryKey: ['budget', projectId], queryFn: () => getProjectBudget(projectId!), enabled: !!projectId })
