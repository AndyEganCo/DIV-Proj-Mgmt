import { featureOn } from '@/app/features'
import { useParams } from 'react-router'
import { ImportTrackerButton } from '../issue-import/ImportTrackerButton'
import { useProject } from '../projects/hooks'
import { isBeta } from '@/lib/edition'
import { NewIssueButton } from '../issue-form/NewIssueButton'
import { useCanEditProject } from '../issue-form/hooks'
import { ViewOnlyNote } from './ViewOnlyNote'
import { IssueList } from './IssueList'

/** /projects/:projectId/issues: the project's Issues tab. */
export function ProjectIssuesPage() {
  const { projectId } = useParams()
  const { data: project } = useProject(projectId)
  const { data: canEdit = true } = useCanEditProject(projectId)
  const list = (
    <IssueList
      key={projectId}
      scope={{ projectId }}
      actions={
        <>
          {project && canEdit && featureOn('issueImport') && <ImportTrackerButton projectId={project.id} projectCode={project.code} />}
          {isBeta() && <NewIssueButton projectId={projectId} compact />}
        </>
      }
    />
  )
  if (canEdit) return list
  return (
    <div className="grid gap-4">
      <ViewOnlyNote />
      {list}
    </div>
  )
}
