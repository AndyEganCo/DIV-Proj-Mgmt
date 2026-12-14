import { featureOn } from '@/app/features'
import { UserMinus, UserPlus } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { UserAvatar } from '@/components/UserAvatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Skeleton } from '@/components/ui/skeleton'
import { addProjectMember, PROJECT_ROLES, removeProjectMember, setProjectMemberRole, suggestProjectRole, syncTeamFromD365, type ProjectSummary } from '@/data/api'
import type { ProjectRole } from '@/data/types'
import { useAdminAction, useAllProjects, useTeam, useUsers } from './hooks'
import { SyncNote } from './SyncNote'

const roleOrder = (r: ProjectRole) => PROJECT_ROLES.findIndex((x) => x.role === r)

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
        <NativeSelect id="team-project" value={project?.id ?? ''} onChange={(e) => setPicked(e.target.value)} className="w-full sm:min-w-80">
          {projects.map((p) => (
            <NativeSelectOption key={p.id} value={p.id}>
              {p.code} {p.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>
      {isLoading && <Skeleton className="h-96 rounded-3xl" />}
      {project && <TeamCard key={project.id} project={project} />}
    </div>
  )
}

function TeamCard({ project }: { project: ProjectSummary }) {
  const { data: team = [], isLoading } = useTeam(project.id)
  const { data: users = [] } = useUsers()
  const [userId, setUserId] = useState('')
  const [role, setRole] = useState<ProjectRole>('de')
  const add = useAdminAction(addProjectMember, () => 'Added to the team')
  const setMemberRole = useAdminAction(setProjectMemberRole, () => 'Role updated')
  const remove = useAdminAction(removeProjectMember, () => 'Removed from the team')

  const sorted = [...team].sort((a, b) => roleOrder(a.role) - roleOrder(b.role) || a.user.name.localeCompare(b.user.name))
  const available = users.filter((u) => !team.some((m) => m.userId === u.id))

  return (
    <Card className="gap-4 overflow-hidden rounded-3xl pt-0">
      <div className="h-1.5" style={{ backgroundColor: project.color }} />
      <CardHeader>
        <div className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
          {project.number}
        </div>
        <CardTitle className="font-display text-lg">{project.name}</CardTitle>
        <CardDescription>
          {project.client.name.replace(/\.$/, '')}. {team.length} {team.length === 1 ? 'person' : 'people'} on the team.
          {project.d365?.programManager && <> D365 program manager: {project.d365.programManager}.</>}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {featureOn('d365Sync') && (
          <SyncNote
            source="D365"
            detail={`Project ${project.number} and its PM come from D365. Team roles are set here.`}
            onSync={() => syncTeamFromD365(project.id)}
          />
        )}
        <ul className={team.length || isLoading ? 'divide-y rounded-2xl border' : 'hidden'}>
          {isLoading && Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="m-3 h-8" />)}
          {sorted.map((m) => {
            return (
              <li key={m.userId} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                <UserAvatar user={m.user} />
                <div className="min-w-40 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 text-sm font-medium">
                    {m.user.name}
                    {m.role === 'pm' && <Badge variant="secondary">Project PM</Badge>}
                  </div>
                  {m.user.title && <div className="truncate text-xs text-muted-foreground">{m.user.title}</div>}
                </div>
                <div className="ml-auto flex items-center gap-1">
                  <NativeSelect
                    size="sm"
                    aria-label={`Role for ${m.user.name}`}
                    value={m.role}
                    onChange={(e) => setMemberRole.mutate([project.id, m.userId, e.target.value as ProjectRole])}
                    className="w-36"
                  >
                    {PROJECT_ROLES.map((r) => (
                      <NativeSelectOption key={r.role} value={r.role}>
                        {r.label}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={`Remove ${m.user.name}`}
                    disabled={remove.isPending}
                    onClick={() => remove.mutate([project.id, m.userId])}
                  >
                    <UserMinus />
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
        <form
          className="flex flex-col gap-2 rounded-2xl bg-muted/50 p-3 sm:flex-row sm:items-end"
          onSubmit={(e) => {
            e.preventDefault()
            if (userId) add.mutate([project.id, userId, role], { onSuccess: () => setUserId('') })
          }}
        >
          <div className="grid flex-1 gap-1.5">
            <Label htmlFor="add-person">Add a person</Label>
            <NativeSelect
              id="add-person"
              value={userId}
              onChange={(e) => {
                setUserId(e.target.value)
                const person = users.find((u) => u.id === e.target.value)
                if (person) setRole(suggestProjectRole(person, project))
              }}
              className="w-full"
            >
              <NativeSelectOption value="">Choose someone</NativeSelectOption>
              {available.map((u) => (
                <NativeSelectOption key={u.id} value={u.id}>
                  {u.title ? `${u.name}, ${u.title}` : u.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="add-role">Role</Label>
            <NativeSelect id="add-role" value={role} onChange={(e) => setRole(e.target.value as ProjectRole)} className="w-full sm:w-36">
              {PROJECT_ROLES.map((r) => (
                <NativeSelectOption key={r.role} value={r.role}>
                  {r.label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          <Button type="submit" variant="outline" disabled={!userId || add.isPending}>
            <UserPlus /> Add to team
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}
