import { useQuery } from '@tanstack/react-query'
import { getProject, listProjects } from '@/data/api'

export const useProjects = (mine = false) => useQuery({ queryKey: ['projects', { mine }], queryFn: () => listProjects({ mine }) })
export const useProject = (id: string | undefined) =>
  useQuery({ queryKey: ['project', id], queryFn: () => getProject(id!), enabled: !!id })
