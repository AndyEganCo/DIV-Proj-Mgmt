import { featureOn } from '@/app/features'
import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Skeleton } from '@/components/ui/skeleton'
import { syncTeamFromD365, type ProjectSummary } from '@/data/api'
import { TeamEditor } from '@/features/projects/TeamEditor'
import { useAllProjects, useTeam } from './hooks'
import { SyncNote } from './SyncNote'

export function ProjectsTab() {
  const { data: projects = [], isLoading } = useAllProjects()
  // ?project=<id> opens that project's team, for the Manage team link on the project page
  const [params] = useSearchParams()
  const [picked, setPicked] = useState<string | undefined>(params.get('project') ?? undefined)
  const project = projects.find((p) => p.id === picked) ?? projects[0]

  return (
    <div className="space-y-4">
      <div className="grid gap-1.5">
        <Label htmlFor="team-project">Project</Label>
        <SearchSelect id="team-project" value={project?.id ?? ''} onChange={(e) => setPicked(e.target.value)} placeholder="Pick a project" searchPlaceholder="Search by D365 ID, name, client or PM" className="w-full sm:w-[32rem]">
          {projects.map((p) => (
            <SearchSelectOption key={p.id} value={p.id} keywords={[p.number, p.client.name, p.d365?.projectManager, p.d365?.programManager].filter(Boolean).join(' ')} hint={p.client.name}>
              {p.code} {p.name}
            </SearchSelectOption>
          ))}
        </SearchSelect>
      </div>
      {isLoading && <Skeleton className="h-96 rounded-3xl" />}
      {project && <TeamCard key={project.id} project={project} />}
    </div>
  )
}

function TeamCard({ project }: { project: ProjectSummary }) {
  const { data: team = [] } = useTeam(project.id)
  return (
    <Card className="gap-4 overflow-hidden rounded-3xl pt-0">
      <div className="h-1.5" style={{ backgroundColor: project.color }} />
      <CardHeader>
        <div className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">{project.number}</div>
        <CardTitle className="font-display text-lg">{project.name}</CardTitle>
        <CardDescription>
          {project.client.name.replace(/\.$/, '')}. {team.length} {team.length === 1 ? 'person' : 'people'} on the team.
          {project.d365?.projectManager && <> D365 project manager: {project.d365.projectManager}.</>}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {featureOn('d365Sync') && (
          <SyncNote source="D365" detail={`Project ${project.number} and its PM come from D365. Team roles are set here.`} onSync={() => syncTeamFromD365(project.id)} />
        )}
        <TeamEditor project={project} />
      </CardContent>
    </Card>
  )
}
