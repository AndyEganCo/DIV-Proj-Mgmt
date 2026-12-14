import { useSearchParams } from 'react-router'
import { featureOn } from '@/app/features'
import { PageHeader } from '@/components/PageHeader'
import { Card } from '@/components/ui/card'
import { isAdmin } from '@/data/api'
import { ImportTrackerButton } from '@/features/issue-import/ImportTrackerButton'
import { AddProjectButton } from '@/features/projects/AddProjectDialog'
import { useProject, useProjects } from '@/features/projects/hooks'
import { isBeta } from '@/lib/edition'
import { NewIssueButton } from '@/features/issue-form/NewIssueButton'
import { IssueList } from './IssueList'

/** Excel import shows once the list is narrowed to one project. */
function ImportForFilteredProject() {
  const [params] = useSearchParams()
  const ids = params.getAll('project')
  const { data: project } = useProject(ids.length === 1 ? ids[0] : undefined)
  if (ids.length !== 1 || !project) return null
  return <ImportTrackerButton projectId={project.id} projectCode={project.code} />
}

/** The beta starts empty: the first step is adding a project. */
function NoProjectsYet() {
  return (
    <Card className="items-start gap-3 p-5">
      <div>
        <h2 className="font-display text-base font-semibold">No projects yet</h2>
        <p className="text-sm text-muted-foreground">
          {isAdmin() ? 'Add a project by its D365 Project ID, then log issues or import its Excel tracker.' : 'An admin adds projects. Once you are on one, its issues show here.'}
        </p>
      </div>
      <AddProjectButton variant="default" />
    </Card>
  )
}

/** /issues: every issue on every project the signed in person is on. */
export function AllIssuesPage() {
  const { data: projects } = useProjects()
  const empty = projects !== undefined && projects.length === 0
  return (
    <div>
      <PageHeader
        title="All issues"
        description={
          featureOn('issueImport')
            ? 'Every issue across your projects. Filter by project, then import that project\'s Excel tracker. Filters stay in the link, so you can share a view.'
            : 'Every issue across your projects. Filters stay in the link, so you can share a view.'
        }
        actions={isBeta() && !empty ? <AddProjectButton /> : undefined}
      />
      {empty ? <NoProjectsYet /> : <IssueList
          scope={{}}
          actions={
            <>
              {featureOn('issueImport') && <ImportForFilteredProject />}
              {isBeta() && <NewIssueButton compact />}
            </>
          }
        />}
    </div>
  )
}
