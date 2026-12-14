import { Link } from 'react-router'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { AddProjectButton } from '@/features/projects/AddProjectDialog'
import { ImportProjectsButton } from '@/features/projects/ImportProjectsDialog'
import { useAllProjects } from '@/features/admin/hooks'

/** Projects come from D365: import the Projects export, or add one by its Project ID. */
export function ProjectsImportTab() {
  const { data: projects = [] } = useAllProjects()
  const imported = projects.filter((p) => p.d365).length
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Projects from D365</CardTitle>
        <CardDescription>
          In D365 open Projects, All projects, then Export to Excel, and import that file here. Projects match on Project ID, so importing again
          updates them. Contract values are left out.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <ImportProjectsButton variant="outline" />
          <AddProjectButton />
        </div>
        <p className="text-sm text-muted-foreground">
          {projects.length} {projects.length === 1 ? 'project' : 'projects'} in the hub, {imported} with D365 details.{' '}
          <Link to="/projects" className="text-div-blue-deep hover:underline dark:text-div-blue">
            See all projects
          </Link>
        </p>
      </CardContent>
    </Card>
  )
}
