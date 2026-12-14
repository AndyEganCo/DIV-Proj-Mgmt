import { ArrowDown, ArrowUp, CalendarRange, Pencil, Search, Trash2, Upload } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, Navigate } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { UserAvatar } from '@/components/UserAvatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  addSchedulePerson,
  createTeam,
  deleteTeam,
  isAdmin,
  moveTeam,
  REGIONS,
  setPersonEmail,
  setScheduleSignIn,
  STAFF_DOMAIN,
  updateSchedulePerson,
  updateTeam,
  type NewPersonInput,
  type TeamInput,
} from '@/data/api'
import type { Region, Team, User } from '@/data/types'
import { useAdminAction } from '@/features/admin/hooks'
import { featureOn } from '@/app/features'
import { ScheduleTabs } from '../ScheduleTabs'
import { useScheduleSetup } from './hooks'
import { ImportPeopleDialog } from './ImportPeopleDialog'
import { ImportScheduleDialog } from './ImportScheduleDialog'

const NO_TEAM = ''

/** Admins set up the team schedule: teams and leads, and who is on the schedule. */
export function SetupPage() {
  const { data, isLoading } = useScheduleSetup()
  const [teamDialog, setTeamDialog] = useState<Team | 'new' | null>(null)
  const [personDialog, setPersonDialog] = useState<User | 'new' | null>(null)
  const [importing, setImporting] = useState(false)
  const [importingSchedule, setImportingSchedule] = useState(false)
  if (!isAdmin()) return <Navigate to="/schedule" replace />
  return (
    <div className="space-y-4">
      <PageHeader
        title="Team schedule setup"
        description="Teams, leads and the people on the schedule."
        actions={
          <>
            <Button variant="outline" onClick={() => setImportingSchedule(true)}>
              <CalendarRange />
              <span className="max-sm:sr-only">Import schedule</span>
            </Button>
            <Button variant="outline" onClick={() => setImporting(true)}>
              <Upload />
              <span className="max-sm:sr-only">Add from Excel</span>
            </Button>
            <Button onClick={() => setPersonDialog('new')}>Add person</Button>
          </>
        }
        className="pb-0"
      />
      <ScheduleTabs />
      {isLoading || !data ? (
        <Skeleton className="h-64 rounded-xl" />
      ) : (
        <>
          <TeamsCard teams={data.teams} people={data.people} onEdit={setTeamDialog} />
          <PeopleCard teams={data.teams} people={data.people} onEdit={setPersonDialog} />
        </>
      )}
      {teamDialog && data && <TeamDialog team={teamDialog === 'new' ? null : teamDialog} people={data.people} onClose={() => setTeamDialog(null)} />}
      <ImportPeopleDialog open={importing} onOpenChange={setImporting} />
      <ImportScheduleDialog open={importingSchedule} onOpenChange={setImportingSchedule} />
      {personDialog && data && (
        <PersonDialog person={personDialog === 'new' ? null : personDialog} teams={data.teams} onClose={() => setPersonDialog(null)} />
      )}
    </div>
  )
}

function TeamsCard({ teams, people, onEdit }: { teams: (Team & { members: number })[]; people: User[]; onEdit: (t: Team | 'new') => void }) {
  const move = useAdminAction(moveTeam)
  const remove = useAdminAction(deleteTeam, () => 'Team removed')
  const name = (id: string | null) => people.find((p) => p.id === id)?.name
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Teams</CardTitle>
        <CardDescription>The schedule lists teams in this order. A team lead books and moves work for their team.</CardDescription>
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

function PeopleCard({ teams, people, onEdit }: { teams: Team[]; people: User[]; onEdit: (u: User) => void }) {
  const [q, setQ] = useState('')
  const setTeam = useAdminAction(updateSchedulePerson, (u) => `${u.name} is on ${teams.find((t) => t.id === u.teamId)?.name ?? 'no team'}`)
  const signIn = useAdminAction(setScheduleSignIn, (u) =>
    u.signInOff ? `${u.name} can no longer sign in` : `${u.name} can sign in now. They enter their email on the sign in page to get a link.`,
  )
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    return s ? people.filter((u) => [u.name, u.title, u.email].some((f) => f.toLowerCase().includes(s))) : people
  }, [people, q])
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">People</CardTitle>
        <CardDescription>
          {people.length} {people.length === 1 ? 'person' : 'people'}. Everyone on a team shows on the schedule. Titles with director or VP can book anyone.
        </CardDescription>
        <CardAction className="col-span-2 col-start-1 row-start-3 w-full sm:col-span-1 sm:col-start-2 sm:row-span-2 sm:row-start-1 sm:w-56">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people" aria-label="Search people" className="pl-9" />
          </div>
        </CardAction>
      </CardHeader>
      <CardContent className="px-0 sm:px-6">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4 sm:pl-2">Person</TableHead>
              <TableHead>Team</TableHead>
              <TableHead className="hidden md:table-cell">Holidays</TableHead>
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
                      <div className="truncate font-medium">
                        {featureOn('profile') ? (
                          <Link to={`/profile/${u.id}`} className="hover:underline">
                            {u.name}
                          </Link>
                        ) : (
                          u.name
                        )}
                      </div>
                      <div className="truncate text-xs text-muted-foreground">{u.title || u.email || 'No email yet'}</div>
                    </div>
                  </div>
                </TableCell>
                <TableCell>
                  <SearchSelect
                    aria-label={`Team for ${u.name}`}
                    size="sm"
                    value={u.teamId ?? NO_TEAM}
                    onChange={(e) => setTeam.mutate([u.id, { teamId: e.target.value || null }])}
                    className="w-32 sm:w-40"
                  >
                    <SearchSelectOption value={NO_TEAM}>No team</SearchSelectOption>
                    {teams.map((t) => (
                      <SearchSelectOption key={t.id} value={t.id}>
                        {t.name}
                      </SearchSelectOption>
                    ))}
                  </SearchSelect>
                </TableCell>
                <TableCell className="hidden md:table-cell">{u.holidaySet === 'IN' ? 'India' : 'US'}</TableCell>
                <TableCell className="hidden sm:table-cell">
                  {!u.email ? (
                    <span className="text-sm text-muted-foreground">Needs email</span>
                  ) : u.signInOff ? (
                    <Button variant="outline" size="sm" disabled={signIn.isPending} onClick={() => signIn.mutate([u.id, true])}>
                      Turn on
                    </Button>
                  ) : isAdmin(u) ? (
                    <Badge variant="secondary">Admin</Badge>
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
                <TableCell colSpan={5} className="py-6 text-center text-muted-foreground">
                  {q ? `No one matches ${q}.` : 'No one yet. Add the people you schedule.'}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}

function TeamDialog({ team, people, onClose }: { team: Team | null; people: User[]; onClose: () => void }) {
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

function PersonDialog({ person, teams, onClose }: { person: User | null; teams: Team[]; onClose: () => void }) {
  const [form, setForm] = useState<NewPersonInput>({
    name: person?.name ?? '',
    email: person?.email ?? '',
    title: person?.title ?? '',
    teamId: person?.teamId ?? null,
    holidaySet: person?.holidaySet ?? 'US',
    region: person?.region ?? 'Faith & Performance',
  })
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
              const details = { name: form.name, title: form.title, teamId: form.teamId, holidaySet: form.holidaySet, region: form.region }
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
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="grid gap-1.5">
              <Label htmlFor="person-team">Team</Label>
              <SearchSelect id="person-team" value={form.teamId ?? ''} onChange={(e) => setForm({ ...form, teamId: e.target.value || null })} className="w-full">
                <SearchSelectOption value="">No team</SearchSelectOption>
                {teams.map((t) => (
                  <SearchSelectOption key={t.id} value={t.id}>
                    {t.name}
                  </SearchSelectOption>
                ))}
              </SearchSelect>
            </div>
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
          </div>
        </form>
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
