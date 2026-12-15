import { featureOn } from '@/app/features'
import { UserMinus, UserPlus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { projectRefOf } from '@/lib/projectRef'
import { UserAvatar } from '@/components/UserAvatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Skeleton } from '@/components/ui/skeleton'
import { addProjectMember, isAdmin, isDivStaff, PROJECT_ROLES, removeProjectMember, setProjectEor, setProjectMemberRole, suggestProjectRole, type ProjectSummary } from '@/data/api'
import type { Project, ProjectRole } from '@/data/types'
import { useAdminAction, useTeam, useUsers } from '@/features/admin/hooks'

const roleOrder = (r: ProjectRole) => PROJECT_ROLES.findIndex((x) => x.role === r)

/**
 * On the beta, clients and contractors come in only through Invite on the project's Client portal
 * tab (portal_members). A team role of Client gives an outside person nothing, so the team picker
 * offers Diversified people and staff roles only. The demo keeps its old team roles for admins.
 */
const outsideByInvite = () => featureOn('outsidePortal') && !featureOn('portal')
const OUTSIDE_ROLES: ProjectRole[] = ['client', 'contractor']
/** Roles to offer, keeping the one a person already has so the picker still shows it */
const roleChoices = (current?: ProjectRole) =>
  outsideByInvite() || !isAdmin() ? PROJECT_ROLES.filter((r) => !OUTSIDE_ROLES.includes(r.role) || r.role === current) : PROJECT_ROLES

/**
 * Add people, change roles, mark the engineer of record and remove people on one project team.
 * Used on the project page (Manage team) and in Admin > Project teams.
 */
export function TeamEditor({ project }: { project: Pick<ProjectSummary, 'id'> & Pick<Project, 'd365'> }) {
  const { data: team = [], isLoading } = useTeam(project.id)
  const { data: users = [] } = useUsers()
  const [userId, setUserId] = useState('')
  const [role, setRole] = useState<ProjectRole>('de')
  const add = useAdminAction(addProjectMember, () => 'Added to the team')
  const setMemberRole = useAdminAction(setProjectMemberRole, () => 'Role updated')
  const setEor = useAdminAction(setProjectEor, () => 'Engineer of record updated')
  const remove = useAdminAction(removeProjectMember, () => 'Removed from the team')

  const sorted = [...team].sort((a, b) => roleOrder(a.role) - roleOrder(b.role) || a.user.name.localeCompare(b.user.name))
  const staffOnly = outsideByInvite() || !isAdmin()
  const available = users.filter((u) => !u.deactivated && !team.some((m) => m.userId === u.id) && (!staffOnly || isDivStaff(u)))

  return (
    <div className="space-y-4">
      <ul aria-label="Team" className={team.length || isLoading ? 'divide-y rounded-lg border' : 'hidden'}>
        {isLoading && Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="m-3 h-8" />)}
        {sorted.map((m) => (
          <li key={m.userId} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
            <UserAvatar user={m.user} />
            <div className="min-w-40 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 text-sm font-medium">
                {m.user.name}
                {m.eor && <Badge variant="secondary">EOR</Badge>}
              </div>
              {m.user.title && <div className="truncate text-xs text-muted-foreground">{m.user.title}</div>}
            </div>
            <div className="ml-auto flex items-center gap-1">
              {m.role === 'de' && (
                <Button
                  size="sm"
                  variant={m.eor ? 'secondary' : 'ghost'}
                  aria-pressed={!!m.eor}
                  aria-label={m.eor ? `${m.user.name} is the engineer of record` : `Make ${m.user.name} the engineer of record`}
                  title={m.eor ? 'Engineer of record. Press to clear.' : 'Make engineer of record'}
                  disabled={setEor.isPending}
                  onClick={() => setEor.mutate([project.id, m.eor ? null : m.userId])}
                  className="rounded-md px-2 text-xs"
                >
                  EOR
                </Button>
              )}
              <SearchSelect
                size="sm"
                aria-label={`Role for ${m.user.name}`}
                value={m.role}
                onChange={(e) => setMemberRole.mutate([project.id, m.userId, e.target.value as ProjectRole])}
                className="w-32"
              >
                {roleChoices(m.role).map((r) => (
                  <SearchSelectOption key={r.role} value={r.role}>
                    {r.label}
                  </SearchSelectOption>
                ))}
              </SearchSelect>
              <Button size="icon-sm" variant="ghost" aria-label={`Remove ${m.user.name}`} disabled={remove.isPending} onClick={() => remove.mutate([project.id, m.userId])}>
                <UserMinus />
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {!isLoading && team.length === 0 && <p className="text-sm text-muted-foreground">No one is on this team yet.</p>}
      <form
        className="flex flex-col gap-2 rounded-lg bg-muted/50 p-3 sm:flex-row sm:items-end"
        onSubmit={(e) => {
          e.preventDefault()
          if (userId) add.mutate([project.id, userId, role], { onSuccess: () => setUserId('') })
        }}
      >
        <div className="grid min-w-0 flex-1 gap-1.5">
          <Label htmlFor={`add-person-${project.id}`}>Add a person</Label>
          <SearchSelect
            id={`add-person-${project.id}`}
            value={userId}
            onChange={(e) => {
              setUserId(e.target.value)
              const person = users.find((u) => u.id === e.target.value)
              if (person) setRole(suggestProjectRole(person, project))
            }}
            className="w-full"
          >
            <SearchSelectOption value="">Choose someone</SearchSelectOption>
            {available.map((u) => (
              <SearchSelectOption key={u.id} value={u.id}>
                {u.title ? `${u.name}, ${u.title}` : u.name}
              </SearchSelectOption>
            ))}
          </SearchSelect>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`add-role-${project.id}`}>Role</Label>
          <SearchSelect id={`add-role-${project.id}`} value={role} onChange={(e) => setRole(e.target.value as ProjectRole)} className="w-full sm:w-32">
            {roleChoices().map((r) => (
              <SearchSelectOption key={r.role} value={r.role}>
                {r.label}
              </SearchSelectOption>
            ))}
          </SearchSelect>
        </div>
        <Button type="submit" variant="outline" disabled={!userId || add.isPending}>
          <UserPlus /> Add to team
        </Button>
      </form>
      {outsideByInvite() && (
        <p className="text-xs text-muted-foreground">
          Clients and contractors are not added here. Invite them from the project's{' '}
          <Link to={`/projects/${projectRefOf(project.id)}/client`} className="font-medium text-link underline-offset-2 hover:underline">
            Client portal tab
          </Link>
          , so they see only what you share.
        </p>
      )}
    </div>
  )
}
