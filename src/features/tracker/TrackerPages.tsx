import { Navigate, Outlet, useSearchParams } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Skeleton } from '@/components/ui/skeleton'
import { ImportTrackerButton } from '@/features/issue-import/ImportTrackerButton'
import { IssueList } from '@/features/issues/IssueList'
import { useProject } from '@/features/projects/hooks'
import { TRACKER_BASE } from './base'
import { useProjectId } from '@/features/projects/ProjectRefRoute'

/** Excel import shows once the list is narrowed to one project. */
function ImportForFilteredProject() {
  const [params] = useSearchParams()
  const ids = params.getAll('project')
  const { data: project } = useProject(ids.length === 1 ? ids[0] : undefined)
  if (ids.length !== 1 || !project) return null
  return <ImportTrackerButton projectId={project.id} projectCode={project.code} />
}

/** /tracker: every issue on every project the signed in person is on. */
export function TrackerHomePage() {
  return (
    <div>
      <PageHeader
        title="Issues"
        description="Every issue across your projects. Filter by project, then import that project's Excel tracker. Filters stay in the link, so you can share a view."
      />
      <IssueList scope={{}} actions={<ImportForFilteredProject />} />
    </div>
  )
}

/** /tracker/projects/:projectId: loads the project for the issue detail screen under it. */
export function TrackerProjectOutlet() {
  const projectId = useProjectId()
  const { data: project, isLoading } = useProject(projectId)
  if (isLoading) return <Skeleton className="h-48 rounded-xl" />
  if (!project) return <Navigate to={TRACKER_BASE} replace />
  return <Outlet context={{ project }} />
}
