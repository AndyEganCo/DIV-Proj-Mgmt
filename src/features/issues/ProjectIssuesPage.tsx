import { useParams } from 'react-router'
import { IssueList } from './IssueList'

/** /projects/:projectId/issues: the project's Issues tab. */
export function ProjectIssuesPage() {
  const { projectId } = useParams()
  return <IssueList key={projectId} scope={{ projectId }} />
}
