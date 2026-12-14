import { featureOn } from '@/app/features'
import { useParams } from 'react-router'
import { ImportTrackerButton } from '../issue-import/ImportTrackerButton'
import { useProject } from '../projects/hooks'
import { IssueList } from './IssueList'

/** /projects/:projectId/issues: the project's Issues tab. */
export function ProjectIssuesPage() {
  const { projectId } = useParams()
  const { data: project } = useProject(projectId)
  return (
    <IssueList
      key={projectId}
      scope={{ projectId }}
      actions={project && featureOn('issueImport') ? <ImportTrackerButton projectId={project.id} projectCode={project.code} /> : null}
    />
  )
}
