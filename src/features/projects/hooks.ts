import { useQuery } from '@tanstack/react-query'
import { getMyProjectFocus, getMyViewScope, getProject, getProjectOverview, listProjectRefs, listProjects } from '@/data/api'

export const useProjects = (mine = false) => useQuery({ queryKey: ['projects', { mine }], queryFn: () => listProjects({ mine }) })
export const useProject = (id: string | undefined) =>
  useQuery({ queryKey: ['project', id], queryFn: () => getProject(id!), enabled: !!id })
export const useProjectOverview = (id: string | undefined) =>
  useQuery({ queryKey: ['project-overview', id], queryFn: () => getProjectOverview(id!), enabled: !!id })
export const useMyViewScope = () => useQuery({ queryKey: ['viewScope', 'me'], queryFn: getMyViewScope })
export const useMyProjectFocus = (id: string | undefined) =>
  useQuery({ queryKey: ['project-focus', id], queryFn: () => getMyProjectFocus(id!), enabled: !!id })

/** Every project's id and address segment, for ProjectRefRoute. Refreshes with any change. */
export const useProjectRefs = () => useQuery({ queryKey: ['project-refs'], queryFn: listProjectRefs })
