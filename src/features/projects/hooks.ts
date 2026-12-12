import { useQuery } from '@tanstack/react-query'
import { getMyViewScope, getProject, getProjectOverview, listProjects } from '@/data/api'

export const useProjects = (mine = false) => useQuery({ queryKey: ['projects', { mine }], queryFn: () => listProjects({ mine }) })
export const useProject = (id: string | undefined) =>
  useQuery({ queryKey: ['project', id], queryFn: () => getProject(id!), enabled: !!id })
export const useProjectOverview = (id: string | undefined) =>
  useQuery({ queryKey: ['project-overview', id], queryFn: () => getProjectOverview(id!), enabled: !!id })
export const useMyViewScope = () => useQuery({ queryKey: ['viewScope', 'me'], queryFn: getMyViewScope })
