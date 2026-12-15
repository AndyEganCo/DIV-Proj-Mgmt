import { createContext, useContext, type ReactNode } from 'react'
import { Navigate, Outlet, useLocation, useMatch, useParams } from 'react-router'
import { Skeleton } from '@/components/ui/skeleton'
import { findProjectRef, swapProjectSegment } from '@/lib/projectRef'
import { useProjectRefs } from './hooks'

const ProjectIdContext = createContext<string | null>(null)

/**
 * The internal id of the project in the address. Project addresses carry the D365 number
 * (/projects/HOWATLAN-0017325), so pages read the id from here, never from useParams.
 * Outside a ProjectRefRoute it falls back to the raw address segment.
 */
export function useProjectId(): string | undefined {
  const fromRoute = useContext(ProjectIdContext)
  const { projectId } = useParams()
  return fromRoute ?? projectId
}

/**
 * Wraps every /projects/:projectId route. Finds the project the segment names (a D365 number or
 * an old id) and gives its id to the pages below. An id or a lower case number in the address is
 * replaced by the number, keeping the tab, query and hash, so old links from emails, the bell
 * and digests keep working. A segment that names no project passes through as is, and the page
 * shows its usual "not found".
 */
export function ProjectRefRoute({ children }: { children?: ReactNode }) {
  const { projectId: segment = '' } = useParams()
  const { pathname, search, hash } = useLocation()
  const { data: refs, isLoading } = useProjectRefs()
  if (isLoading && !refs) return <Skeleton className="h-24 rounded-xl" />
  const match = refs ? findProjectRef(refs, segment) : null
  if (match && match.ref !== segment) {
    return <Navigate to={`${swapProjectSegment(pathname, segment, match.ref)}${search}${hash}`} replace />
  }
  return <ProjectIdContext.Provider value={match?.id ?? segment}>{children ?? <Outlet />}</ProjectIdContext.Provider>
}

/**
 * The id of the project whose pages are open, for chrome that sits above the project routes
 * (top bar, search, New issue). Undefined off project pages.
 */
export function useProjectIdInPath(): string | undefined {
  const match = useMatch('/projects/:projectId/*')
  const { data: refs } = useProjectRefs()
  const segment = match?.params.projectId
  if (!segment) return undefined
  return (refs && findProjectRef(refs, segment)?.id) || segment
}
