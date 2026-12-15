import { ArrowDown, ArrowUp, Pencil, Search, Trash2 } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { featureOn } from '@/app/features'
import { UserAvatar } from '@/components/UserAvatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  addDepartment,
  addSchedulePerson,
  createTeam,
  deleteTeam,
  getCurrentUserId,
  isAdmin,
  listEmailAllowed,
  moveDepartment,
  moveTeam,
  REGIONS,
  removeDepartment,
  renameDepartment,
  SCHEDULE_MODE_LABEL,
  setDepartmentProjectTeams,
  setDepartmentSchedule,
  setEmailAllowed,
  setPersonEmail,
  setScheduleSignIn,
  setUserAdmin,
  setUserDeactivated,
  STAFF_DOMAIN,
  updateSchedulePerson,
  updateTeam,
  type Department,
  type ScheduleMode,
  type NewPersonInput,
  type TeamInput,
} from '@/data/api'
import type { Region, Team, User } from '@/data/types'
import { useAdminAction, useDivisions } from '@/features/admin/hooks'
import { PasswordDialog } from '@/features/auth/PasswordDialog'
import { cn } from '@/lib/utils'

/**
 * People and teams, managed by admins: the Users and Teams tabs of the admin area, also used
 * by the demo's schedule setup page. Every change is checked again by the server.
 */

const NO_TEAM = ''

export function TeamsCard({ teams, people, onEdit }: { teams: (Team & { members: number })[]; people: User[]; onEdit: (t: Team | 'new') => void }) {
  const move = useAdminAction(moveTeam)
  const remove = useAdminAction(deleteTeam, () => 'Team removed')
  const name = (id: string | null) => people.find((p) => p.id === id)?.name
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Schedule teams</CardTitle>
        <CardDescription>Engineering teams on the schedule, in this order. A team lead books and moves work for their team.</CardDescription>
        <CardAction>
          <Button variant="outline" size="sm" onClick={() => onEdit('new')}>
            Add team
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="px-0 sm:px-6">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4 sm:pl-2">Team</TableHead>
              <TableHead className="hidden sm:table-cell">Lead</TableHead>
              <TableHead className="text-right">People</TableHead>
              <TableHead className="w-32">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {teams.map((t, i) => (
              <TableRow key={t.id}>
                <TableCell className="pl-4 sm:pl-2">
                  <div className="font-medium">{t.name}</div>
                  <div className="text-xs text-muted-foreground sm:hidden">{name(t.leadId) ?? 'No lead'}</div>
                  {t.focus && <div className="hidden text-xs text-muted-foreground sm:block">{t.focus}</div>}
                </TableCell>
                <TableCell className="hidden sm:table-cell">{name(t.leadId) ?? <span className="text-muted-foreground">No lead</span>}</TableCell>
                <TableCell className="text-right tabular-nums">{t.members}</TableCell>
                <TableCell className="pr-4 sm:pr-2">
                  <div className="flex justify-end gap-0.5">
                    <Button size="icon-sm" variant="ghost" aria-label={`Move ${t.name} up`} disabled={i === 0} onClick={() => move.mutate([t.id, -1])}>
                      <ArrowUp />
                    </Button>
                    <Button size="icon-sm" variant="ghost" aria-label={`Move ${t.name} down`} disabled={i === teams.length - 1} onClick={() => move.mutate([t.id, 1])}>
                      <ArrowDown />
                    </Button>
                    <Button size="icon-sm" variant="ghost" aria-label={`Edit ${t.name}`} onClick={() => onEdit(t)}>
                      <Pencil />
                    </Button>
                    <Button size="icon-sm" variant="ghost" aria-label={`Remove ${t.name}`} disabled={t.members > 0} onClick={() => remove.mutate([t.id])}>
                      <Trash2 />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
            {teams.length === 0 && (
              <TableRow>
                <TableCell colSpan={4} className="py-6 text-center text-muted-foreground">
                  No teams yet. Add one for each engineering team, then put people on them.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}

export type PeopleFilter = 'all' | 'admins' | 'signInOff' | 'noTeam' | 'deactivated'
const FILTERS: { key: PeopleFilter; label: string }[] = [
  { key: 'all', label: 'Active' },
  { key: 'admins', label: 'Admins' },
  { key: 'signInOff', label: 'Sign in off' },
  { key: 'noTeam', label: 'No schedule team' },
  { key: 'deactivated', label: 'Deactivated' },
]

/** departmentId: '' for everyone, NO_DEPARTMENT for people with none */
export const ALL_DEPARTMENTS = ''
export const NO_DEPARTMENT = 'none'

/** divisionId: '' for everyone, NO_DIVISION for people with none */
export const ALL_DIVISIONS = ''
export const NO_DIVISION = 'none'

export function filterPeople(people: User[], q: string, filter: PeopleFilter, departmentId: string = ALL_DEPARTMENTS, divisionId: string = ALL_DIVISIONS): User[] {
  const s = q.trim().toLowerCase()
  return people.filter((u) => {
    if (departmentId === NO_DEPARTMENT ? !!u.departmentId : departmentId && u.departmentId !== departmentId) return false
    if (divisionId === NO_DIVISION ? !!u.divisionId : divisionId && u.divisionId !== divisionId) return false
    // People who left show only under Deactivated
    if ((filter === 'deactivated') !== !!u.deactivated) return false
    if (filter === 'admins' && !isAdmin(u)) return false
    if (filter === 'signInOff' && !u.signInOff) return false
    if (filter === 'noTeam' && u.teamId) return false
    return !s || [u.name, u.title, u.email].some((f) => f.toLowerCase().includes(s))
  })
}

export function PeopleCard({
  teams,
  departments,
  people,
  onEdit,
}: {
  teams: Team[]
  departments: Department[]
  people: User[]
  onEdit: (u: User) => void
}) {
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<PeopleFilter>('all')
  const [dept, setDept] = useState<string>(ALL_DEPARTMENTS)
  const [division, setDivision] = useState<string>(ALL_DIVISIONS)
  const { data: divisions = [] } = useDivisions()
  const deptName = (id: string | null | undefined) => departments.find((d) => d.id === id)?.name
  const divisionNameOf = (id: string | null | undefined) => divisions.find((d) => d.id === id)?.name
  const me = getCurrentUserId()
  const setTeam = useAdminAction(updateSchedulePerson, (u) => `${u.name} is on ${teams.find((t) => t.id === u.teamId)?.name ?? 'no schedule team'}`)
  const signIn = useAdminAction(setScheduleSignIn, (u) =>
    u.signInOff ? `${u.name} can no longer sign in` : `${u.name} can sign in now. They enter their email on the sign in page to get a link.`,
  )
  // Not memoized: the store updates people in place, so the array can keep its identity
  const shown = filterPeople(people, q, filter, dept, division)
  const active = people.filter((u) => !u.deactivated)
  const admins = active.filter((u) => isAdmin(u)).length
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">People</CardTitle>
        <CardDescription>
          {active.length} {active.length === 1 ? 'person' : 'people'}, {admins} {admins === 1 ? 'admin' : 'admins'}. Engineers show on the team schedule, other departments on project teams. Titles
          with director or VP can book anyone.
        </CardDescription>
        <CardAction className="col-span-2 col-start-1 row-start-3 w-full sm:col-span-1 sm:col-start-2 sm:row-span-2 sm:row-start-1 sm:w-56">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people" aria-label="Search people" className="pl-9" />
          </div>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-3 px-0 sm:px-6">
        <div className="mx-4 flex flex-wrap items-center gap-2 sm:mx-0">
        <div role="group" aria-label="Show" className="flex w-fit max-w-full overflow-x-auto rounded-lg border p-0.5">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={filter === f.key}
              onClick={() => setFilter(f.key)}
              className={cn(
                'rounded-md px-3 py-1 text-sm font-medium whitespace-nowrap text-muted-foreground hover:text-foreground',
                filter === f.key && 'bg-div-navy text-white hover:text-white dark:bg-accent',
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
          <SearchSelect aria-label="Department" size="sm" value={dept} onChange={(e) => setDept(e.target.value)} className="w-48">
            <SearchSelectOption value={ALL_DEPARTMENTS}>All departments</SearchSelectOption>
            {departments.map((d) => (
              <SearchSelectOption key={d.id} value={d.id}>
                {d.name}
              </SearchSelectOption>
            ))}
            <SearchSelectOption value={NO_DEPARTMENT}>No department</SearchSelectOption>
          </SearchSelect>
          {divisions.length > 0 && (
            <SearchSelect aria-label="Division" size="sm" value={division} onChange={(e) => setDivision(e.target.value)} className="w-48">
              <SearchSelectOption value={ALL_DIVISIONS}>All divisions</SearchSelectOption>
              {divisions.map((d) => (
                <SearchSelectOption key={d.id} value={d.id}>
                  {d.name}
                </SearchSelectOption>
              ))}
              <SearchSelectOption value={NO_DIVISION}>No division</SearchSelectOption>
            </SearchSelect>
          )}
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4 sm:pl-2">Person</TableHead>
              <TableHead className="hidden md:table-cell">Department</TableHead>
              <TableHead>Schedule team</TableHead>
              <TableHead className="hidden xl:table-cell">Holidays</TableHead>
              <TableHead className="hidden lg:table-cell">Role</TableHead>
              <TableHead className="hidden sm:table-cell">Sign in</TableHead>
              <TableHead className="w-10">
                <span className="sr-only">Edit</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((u) => (
              <TableRow key={u.id}>
                <TableCell className="pl-4 sm:pl-2">
                  <div className="flex items-center gap-3">
                    <UserAvatar user={u} className="hidden sm:inline-flex" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 truncate font-medium">
                        {featureOn('profile') ? (
                          <Link to={`/profile/${u.id}`} className="hover:underline">
                            {u.name}
                          </Link>
                        ) : (
                          u.name
                        )}
                        {isAdmin(u) && (
                          <Badge variant="secondary" className="lg:hidden">
                            Admin
                          </Badge>
                        )}
                      </div>
                      <div className="truncate text-xs text-muted-foreground">
                        {[u.title || u.email || 'No email yet', u.location].filter(Boolean).join(' · ')}
                      </div>
                    </div>
                  </div>
                </TableCell>
                <TableCell className="hidden md:table-cell">
                  {deptName(u.departmentId) ?? <span className="text-muted-foreground">None</span>}
                  {divisionNameOf(u.divisionId) && <div className="text-xs text-muted-foreground">{divisionNameOf(u.divisionId)}</div>}
                </TableCell>
                <TableCell>
                  <SearchSelect
                    aria-label={`Schedule team for ${u.name}`}
                    size="sm"
                    value={u.teamId ?? NO_TEAM}
                    disabled={!!u.deactivated}
                    onChange={(e) => setTeam.mutate([u.id, { teamId: e.target.value || null }])}
                    className="w-32 sm:w-40"
                  >
                    <SearchSelectOption value={NO_TEAM}>None</SearchSelectOption>
                    {teams.map((t) => (
                      <SearchSelectOption key={t.id} value={t.id}>
                        {t.name}
                      </SearchSelectOption>
                    ))}
                  </SearchSelect>
                </TableCell>
                <TableCell className="hidden xl:table-cell">{u.holidaySet === 'IN' ? 'India' : 'US'}</TableCell>
                <TableCell className="hidden lg:table-cell">{isAdmin(u) ? <Badge variant="secondary">Admin</Badge> : <span className="text-muted-foreground">Member</span>}</TableCell>
                <TableCell className="hidden sm:table-cell">
                  {u.id === me ? (
                    <span className="text-sm text-muted-foreground">You</span>
                  ) : u.deactivated ? (
                    <span className="text-sm text-muted-foreground">Deactivated</span>
                  ) : !u.email ? (
                    <span className="text-sm text-muted-foreground">Needs email</span>
                  ) : u.signInOff ? (
                    <Button variant="outline" size="sm" disabled={signIn.isPending} onClick={() => signIn.mutate([u.id, true])}>
                      Turn on
                    </Button>
                  ) : (
                    <button
                      type="button"
                      className="text-sm text-div-blue-deep hover:underline disabled:opacity-50 dark:text-div-blue"
                      disabled={signIn.isPending}
                      onClick={() => signIn.mutate([u.id, false])}
                    >
                      On, turn off
                    </button>
                  )}
                </TableCell>
                <TableCell className="pr-4 sm:pr-2">
                  <Button size="icon-sm" variant="ghost" aria-label={`Edit ${u.name}`} onClick={() => onEdit(u)}>
                    <Pencil />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
            {shown.length === 0 && (
              <TableRow>
                <TableCell colSpan={7} className="py-6 text-center text-muted-foreground">
                  {q ? `No one matches ${q}.` : filter === 'all' ? 'No one yet. Add the people you schedule.' : 'No one here.'}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}

export function TeamDialog({ team, people, onClose }: { team: Team | null; people: User[]; onClose: () => void }) {
  const [form, setForm] = useState<TeamInput>({ name: team?.name ?? '', focus: team?.focus ?? '', leadId: team?.leadId ?? null })
  const save = useAdminAction((input: TeamInput) => (team ? updateTeam(team.id, input) : createTeam(input)), (t) => `Saved ${t.name}`)
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{team ? `Edit ${team.name}` : 'Add a team'}</DialogTitle>
          <DialogDescription>The lead books and moves work for the people on this team.</DialogDescription>
        </DialogHeader>
        <form
          id="team-form"
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate([form], { onSuccess: onClose })
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="team-name">Name</Label>
            <Input id="team-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Team 1" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="team-focus">Focus</Label>
            <Input id="team-focus" value={form.focus} onChange={(e) => setForm({ ...form, focus: e.target.value })} placeholder="Worship DI and BOMs" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="team-lead">Lead</Label>
            <SearchSelect id="team-lead" value={form.leadId ?? ''} onChange={(e) => setForm({ ...form, leadId: e.target.value || null })} className="w-full">
              <SearchSelectOption value="">No lead</SearchSelectOption>
              {people.map((p) => (
                <SearchSelectOption key={p.id} value={p.id}>
                  {p.name}
                </SearchSelectOption>
              ))}
            </SearchSelect>
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="team-form" disabled={save.isPending}>
            Save team
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function PersonDialog({
  person,
  teams,
  departments,
  onClose,
}: {
  person: User | null
  teams: Team[]
  departments: Department[]
  onClose: () => void
}) {
  const { data: divisions = [] } = useDivisions()
  const [form, setForm] = useState<NewPersonInput>({
    departmentId: person?.departmentId ?? null,
    divisionId: person?.divisionId ?? null,
    name: person?.name ?? '',
    email: person?.email ?? '',
    title: person?.title ?? '',
    teamId: person?.teamId ?? null,
    holidaySet: person?.holidaySet ?? 'US',
    region: person?.region ?? 'Faith & Performance',
  })
  const [location, setLocation] = useState(person?.location ?? '')
  const add = useAdminAction(addSchedulePerson, (u) => `Added ${u.name}. Sign in stays off until you turn it on.`)
  const save = useAdminAction(updateSchedulePerson, (u) => `Saved ${u.name}`)
  const saveEmail = useAdminAction(setPersonEmail, (u) => `Saved ${u.name}'s email. Sign in stays off until you turn it on.`)
  const needsEmail = !!person && !person.email
  const pending = add.isPending || save.isPending || saveEmail.isPending
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{person ? person.name : 'Add a person'}</DialogTitle>
          <DialogDescription>
            {person ? person.email || 'No email yet. Add it below when you have it. Sign in stays off and nothing is sent.' : 'They show on the schedule right away. They cannot sign in until you turn sign in on, and nobody gets an email.'}
          </DialogDescription>
        </DialogHeader>
        <form
          id="person-form"
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (person) {
              const details = {
                name: form.name,
                title: form.title,
                teamId: form.teamId,
                departmentId: form.departmentId ?? null,
                divisionId: form.divisionId ?? null,
                holidaySet: form.holidaySet,
                region: form.region,
                location,
              }
              const email = form.email.trim()
              save.mutate([person.id, details], { onSuccess: () => (needsEmail && email ? saveEmail.mutate([person.id, email], { onSuccess: onClose }) : onClose()) })
            }
            else add.mutate([form], { onSuccess: onClose })
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="person-name">Name</Label>
              <Input id="person-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="person-title">Title</Label>
              <Input id="person-title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Design Engineer" />
            </div>
          </div>
          {person && (
            <div className="grid gap-1.5">
              <Label htmlFor="person-location">Location</Label>
              <Input id="person-location" value={location} maxLength={80} onChange={(e) => setLocation(e.target.value)} placeholder="US-TN-virtual" />
            </div>
          )}
          {(!person || needsEmail) && (
            <div className="grid gap-1.5">
              <Label htmlFor="person-email">Email</Label>
              <Input
                id="person-email"
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder={`name${STAFF_DOMAIN}`}
              />
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="person-division">Division</Label>
              <SearchSelect
                id="person-division"
                value={form.divisionId ?? ''}
                onChange={(e) => setForm({ ...form, divisionId: e.target.value || null })}
                className="w-full"
              >
                <SearchSelectOption value="">No division</SearchSelectOption>
                {divisions.map((d) => (
                  <SearchSelectOption key={d.id} value={d.id}>
                    {d.name}
                  </SearchSelectOption>
                ))}
              </SearchSelect>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="person-department">Department</Label>
              <SearchSelect
                id="person-department"
                value={form.departmentId ?? ''}
                onChange={(e) => setForm({ ...form, departmentId: e.target.value || null })}
                className="w-full"
              >
                <SearchSelectOption value="">No department</SearchSelectOption>
                {departments.map((d) => (
                  <SearchSelectOption key={d.id} value={d.id}>
                    {d.name}
                  </SearchSelectOption>
                ))}
              </SearchSelect>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="person-team">Schedule team</Label>
              <SearchSelect id="person-team" value={form.teamId ?? ''} onChange={(e) => setForm({ ...form, teamId: e.target.value || null })} className="w-full">
                <SearchSelectOption value="">No schedule team</SearchSelectOption>
                {teams.map((t) => (
                  <SearchSelectOption key={t.id} value={t.id}>
                    {t.name}
                  </SearchSelectOption>
                ))}
              </SearchSelect>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="person-holidays">Holidays</Label>
              <SearchSelect
                id="person-holidays"
                value={form.holidaySet}
                onChange={(e) => setForm({ ...form, holidaySet: e.target.value as User['holidaySet'] })}
                className="w-full"
              >
                <SearchSelectOption value="US">US</SearchSelectOption>
                <SearchSelectOption value="IN">India</SearchSelectOption>
              </SearchSelect>
            </div>
            {/* Divisions replace the demo's fixed regions once an admin adds one */}
            {divisions.length === 0 && (
            <div className="grid gap-1.5">
              <Label htmlFor="person-region">Region</Label>
              <SearchSelect id="person-region" value={form.region} onChange={(e) => setForm({ ...form, region: e.target.value as Region })} className="w-full">
                {REGIONS.map((r) => (
                  <SearchSelectOption key={r} value={r}>
                    {r}
                  </SearchSelectOption>
                ))}
              </SearchSelect>
            </div>
            )}
          </div>
        </form>
        {person && !person.deactivated && person.id !== getCurrentUserId() && person.email && <AccessSection person={person} />}
        {person && !person.deactivated && <EmailSwitch person={person} />}
        {person && person.id !== getCurrentUserId() && <LeaveSection person={person} onDone={onClose} />}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="person-form" disabled={pending}>
            {person ? 'Save' : 'Add person'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Sign in and admin, for someone other than yourself. Each switch saves on its own. */
function AccessSection({ person }: { person: User }) {
  const [signInOn, setSignInOn] = useState(!person.signInOff)
  const [admin, setAdmin] = useState(isAdmin(person))
  const [confirming, setConfirming] = useState(false)
  const [password, setPassword] = useState(false)
  const signIn = useAdminAction(setScheduleSignIn, (u) => (u.signInOff ? `${u.name} can no longer sign in` : `${u.name} can sign in now`))
  const role = useAdminAction(setUserAdmin, (u) => (isAdmin(u) ? `${u.name} is an admin` : `${u.name} is no longer an admin`))
  const first = person.name.split(' ')[0]
  return (
    <section aria-label="Access" className="space-y-3 rounded-lg border p-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <Label htmlFor="person-sign-in">Sign in</Label>
          <p className="text-xs text-muted-foreground">{signInOn ? `${first} can get a sign in link.` : `${first} cannot sign in. Nobody is emailed.`}</p>
        </div>
        <Switch
          id="person-sign-in"
          checked={signInOn}
          disabled={signIn.isPending}
          onCheckedChange={(on) => signIn.mutate([person.id, on], { onSuccess: (u) => setSignInOn(!u.signInOff) })}
        />
      </div>
      <div className="flex items-center justify-between gap-3">
        <div>
          <Label htmlFor="person-admin">Admin</Label>
          <p className="text-xs text-muted-foreground">Admins see every project and manage people, teams and access.</p>
        </div>
        <Switch
          id="person-admin"
          checked={admin}
          disabled={role.isPending || confirming}
          onCheckedChange={(on) => (on ? setConfirming(true) : role.mutate([person.id, false], { onSuccess: () => setAdmin(false) }))}
        />
      </div>
      {person.email.endsWith(STAFF_DOMAIN) && (
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-sm font-medium">Password</div>
            <p className="text-xs text-muted-foreground">For when sign in links get stuck in email filters. Setting one does not turn sign in on.</p>
          </div>
          <Button size="sm" variant="outline" onClick={() => setPassword(true)}>
            Set password
          </Button>
        </div>
      )}
      <PasswordDialog target={{ mode: 'admin', userId: person.id, name: person.name, email: person.email }} open={password} onOpenChange={setPassword} />
      {confirming && (
        <div role="alert" className="space-y-2 rounded-lg bg-muted p-3 text-sm">
          <p>
            Make {person.name} an admin? They will see every project and can change anyone&apos;s access, including yours.
          </p>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={role.isPending}
              onClick={() =>
                role.mutate([person.id, true], {
                  onSuccess: () => {
                    setAdmin(true)
                    setConfirming(false)
                  },
                })
              }
            >
              Make admin
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}

const EMAIL_KEY = ['admin', 'emailAllowed']

/** Whether issue emails may go to this person at all. Off until an admin turns it on. */
function EmailSwitch({ person }: { person: User }) {
  const client = useQueryClient()
  const { data } = useQuery({ queryKey: EMAIL_KEY, queryFn: listEmailAllowed })
  const on = !!data?.includes(person.id)
  const change = useMutation({
    mutationFn: (next: boolean) => setEmailAllowed(person.id, next),
    onSuccess: (_r, next) => {
      void client.invalidateQueries({ queryKey: EMAIL_KEY })
      toast.success(next ? `${person.name} gets task emails` : `${person.name} gets no task emails`)
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Something went wrong'),
  })
  return (
    <section aria-label="Emails" className="flex items-center justify-between gap-3 rounded-lg border p-3">
      <div>
        <Label htmlFor="person-emails">Gets task emails</Label>
        <p className="text-xs text-muted-foreground">Off means no task emails at all, whatever their own settings say.</p>
      </div>
      <Switch id="person-emails" checked={on} disabled={!data || change.isPending} onCheckedChange={(next) => change.mutate(next)} />
    </section>
  )
}

/** For people who quit or were let go. Their history stays; they lose all access at once. */
function LeaveSection({ person, onDone }: { person: User; onDone: () => void }) {
  const [confirming, setConfirming] = useState(false)
  const change = useAdminAction(setUserDeactivated, (u) =>
    u.deactivated ? `${u.name} is deactivated` : `${u.name} is active again. Sign in and emails stay off until you turn them on.`,
  )
  if (person.deactivated)
    return (
      <section aria-label="Deactivated" className="flex items-center justify-between gap-3 rounded-lg border p-3">
        <p className="text-sm text-muted-foreground">
          {person.name} is deactivated. Their history stays. Reactivating does not turn sign in or emails back on.
        </p>
        <Button size="sm" variant="outline" disabled={change.isPending} onClick={() => change.mutate([person.id, false], { onSuccess: onDone })}>
          Reactivate
        </Button>
      </section>
    )
  return (
    <section aria-label="Leaving" className="space-y-2 rounded-lg border p-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="text-sm font-medium">Left the company</div>
          <p className="text-xs text-muted-foreground">Ends sign in, emails and admin at once. Keeps their tasks, bookings and history.</p>
        </div>
        <Button size="sm" variant="outline" disabled={confirming} onClick={() => setConfirming(true)}>
          Deactivate
        </Button>
      </div>
      {confirming && (
        <div role="alert" className="space-y-2 rounded-lg bg-muted p-3 text-sm">
          <p>
            Deactivate {person.name}? They lose access right away, get no more emails and drop off the schedule, project teams and pickers.
          </p>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button size="sm" variant="outline" disabled={change.isPending} onClick={() => change.mutate([person.id, true], { onSuccess: onDone })}>
              Deactivate {person.name.split(' ')[0]}
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}

/** The company's departments. People get one in their profile; it grants no access. */
export function DepartmentsCard({ departments }: { departments: Department[] }) {
  const [editing, setEditing] = useState<Department | 'new' | null>(null)
  const move = useAdminAction(moveDepartment)
  const remove = useAdminAction(removeDepartment, () => 'Department removed')
  const schedule = useAdminAction(setDepartmentSchedule)
  const projectTeams = useAdminAction(setDepartmentProjectTeams)
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Departments</CardTitle>
        <CardDescription>
          The group each person works in, like Engineers or Project Managers. Team schedule: always shows its people there, when booked shows them
          only while they have a booking in view. Project teams tab: its people show there with the projects they are on, start to finish. A department
          gives no access.
        </CardDescription>
        <CardAction>
          <Button variant="outline" size="sm" onClick={() => setEditing('new')}>
            Add department
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="px-0 sm:px-6">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4 sm:pl-2">Department</TableHead>
              <TableHead>Team schedule</TableHead>
              <TableHead className="hidden sm:table-cell">Project teams tab</TableHead>
              <TableHead className="text-right">People</TableHead>
              <TableHead className="w-32">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {departments.map((d, i) => (
              <TableRow key={d.id}>
                <TableCell className="pl-4 font-medium sm:pl-2">{d.name}</TableCell>
                <TableCell>
                  <SearchSelect
                    aria-label={`${d.name} on the team schedule`}
                    size="sm"
                    value={d.scheduleMode}
                    disabled={schedule.isPending}
                    onChange={(e) => schedule.mutate([d.id, e.target.value as ScheduleMode])}
                    className="w-32 sm:w-36"
                  >
                    {(Object.keys(SCHEDULE_MODE_LABEL) as ScheduleMode[]).map((m) => (
                      <SearchSelectOption key={m} value={m}>
                        {SCHEDULE_MODE_LABEL[m]}
                      </SearchSelectOption>
                    ))}
                  </SearchSelect>
                </TableCell>
                <TableCell className="hidden sm:table-cell">
                  <Switch
                    aria-label={`${d.name} on the Project teams tab`}
                    checked={d.projectTeams}
                    disabled={projectTeams.isPending}
                    onCheckedChange={(on) => projectTeams.mutate([d.id, on])}
                  />
                </TableCell>
                <TableCell className="text-right tabular-nums">{d.people}</TableCell>
                <TableCell className="pr-4 sm:pr-2">
                  <div className="flex justify-end gap-0.5">
                    <Button size="icon-sm" variant="ghost" aria-label={`Move ${d.name} up`} disabled={i === 0} onClick={() => move.mutate([d.id, 'up'])}>
                      <ArrowUp />
                    </Button>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Move ${d.name} down`}
                      disabled={i === departments.length - 1}
                      onClick={() => move.mutate([d.id, 'down'])}
                    >
                      <ArrowDown />
                    </Button>
                    <Button size="icon-sm" variant="ghost" aria-label={`Rename ${d.name}`} onClick={() => setEditing(d)}>
                      <Pencil />
                    </Button>
                    <Button size="icon-sm" variant="ghost" aria-label={`Remove ${d.name}`} disabled={d.people > 0} onClick={() => remove.mutate([d.id])}>
                      <Trash2 />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
            {departments.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="py-6 text-center text-muted-foreground">
                  No departments yet.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </CardContent>
      {editing && <DepartmentDialog department={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </Card>
  )
}

function DepartmentDialog({ department, onClose }: { department: Department | null; onClose: () => void }) {
  const [name, setName] = useState(department?.name ?? '')
  const save = useAdminAction(
    (value: string) => (department ? renameDepartment(department.id, value) : addDepartment(value).then(() => undefined)),
    () => `Saved ${name.trim()}`,
  )
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{department ? `Rename ${department.name}` : 'Add a department'}</DialogTitle>
          <DialogDescription>People keep their department when you rename it.</DialogDescription>
        </DialogHeader>
        <form
          id="department-form"
          className="grid gap-1.5"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate([name], { onSuccess: onClose })
          }}
        >
          <Label htmlFor="department-name">Name</Label>
          <Input id="department-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Project Managers" />
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="department-form" disabled={save.isPending}>
            Save department
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
