import { Plus, X } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { issuePeopleChoices } from '../people'
import { addIssuePerson, PERSON_ROLE_LABELS, removeIssuePerson } from '@/data/api'
import type { Contact, IssuePersonRole, User } from '@/data/types'
import { useAction, type IssueDetailData } from './hooks'
import { PersonAvatar } from './parts'
import { joinParts } from '@/lib/utils'

const ROLES: { role: IssuePersonRole; hint: string }[] = [
  { role: 'responsible', hint: 'Doing the work' },
  { role: 'consulted', hint: 'Asked for input' },
  { role: 'informComplete', hint: 'Told when it closes' },
  { role: 'watcher', hint: 'Every update' },
]

function AddPerson({
  role,
  team,
  others,
  contacts,
  exclude,
  onPick,
}: {
  role: IssuePersonRole
  team: User[]
  /** Everyone else in the company: picking one adds them to the project team */
  others: User[]
  contacts: Contact[]
  exclude: Set<string>
  onPick: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const label = PERSON_ROLE_LABELS[role].toLowerCase()
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-xs" aria-label={`Add ${label}`} className="text-link">
          <Plus />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72 rounded-2xl p-0" align="end">
        <Command>
          <CommandInput placeholder="Search people" />
          <CommandList>
            <CommandEmpty>No one found.</CommandEmpty>
            <CommandGroup heading="Project team">
              {team
                .filter((u) => !exclude.has(u.id))
                .map((u) => (
                  <CommandItem
                    key={u.id}
                    value={`${u.name} ${u.title}`}
                    onSelect={() => {
                      onPick(u.id)
                      setOpen(false)
                    }}
                  >
                    <PersonAvatar person={u} className="size-6 text-[10px]" />
                    <span className="flex-1 truncate">{u.name}</span>
                    <span className="truncate text-xs text-muted-foreground">{u.title}</span>
                  </CommandItem>
                ))}
            </CommandGroup>
            {others.some((u) => !exclude.has(u.id)) && (
              <CommandGroup heading="Everyone else, joins the team">
                {others
                  .filter((u) => !exclude.has(u.id))
                  .map((u) => (
                    <CommandItem
                      key={u.id}
                      value={`${u.name} ${u.title} ${u.email}`}
                      onSelect={() => {
                        onPick(u.id)
                        setOpen(false)
                      }}
                    >
                      <PersonAvatar person={u} className="size-6 text-[10px]" />
                      <span className="flex-1 truncate">{u.name}</span>
                      <span className="truncate text-xs text-muted-foreground">{u.title}</span>
                    </CommandItem>
                  ))}
              </CommandGroup>
            )}
            {role !== 'watcher' && (
              <CommandGroup heading="Outside contacts">
                {contacts
                  .filter((c) => !exclude.has(c.id))
                  .map((c) => (
                    <CommandItem
                      key={c.id}
                      value={`${c.name} ${c.company} ${c.role}`}
                      onSelect={() => {
                        onPick(c.id)
                        setOpen(false)
                      }}
                    >
                      <PersonAvatar person={c} className="size-6 text-[10px]" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{c.name}</span>
                        <span className="block truncate text-xs text-muted-foreground">{c.company}</span>
                      </span>
                    </CommandItem>
                  ))}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

export function IssuePeople({ detail, team, users, contacts }: { detail: IssueDetailData; team: User[]; users: User[]; contacts: Contact[] }) {
  const { issue, people } = detail
  const add = useAction(addIssuePerson)
  const remove = useAction(removeIssuePerson)
  const choices = issuePeopleChoices(team, users)
  const find = (id: string): User | Contact | undefined => users.find((u) => u.id === id) ?? contacts.find((c) => c.id === id)

  return (
    <Card className="gap-4 rounded-3xl">
      <CardHeader>
        <CardTitle className="font-display">People</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-5">
        {ROLES.map(({ role, hint }) => {
          const here = people.filter((p) => p.role === role)
          return (
            <section key={role} aria-label={PERSON_ROLE_LABELS[role]}>
              <div className="mb-2 flex items-center gap-2">
                <h3 className="text-xs font-semibold tracking-wide whitespace-nowrap text-muted-foreground uppercase">{PERSON_ROLE_LABELS[role]}</h3>
                <span className="truncate text-xs text-muted-foreground">{hint}</span>
                <span className="ml-auto">
                  <AddPerson role={role} team={choices.team} others={choices.others} contacts={contacts} exclude={new Set(here.map((p) => p.personId))} onPick={(id) => add.mutate([issue.id, id, role])} />
                </span>
              </div>
              {here.length === 0 ? (
                <p className="text-sm text-muted-foreground">No one yet.</p>
              ) : (
                <ul className="grid gap-2">
                  {here.map((p) => {
                    const person = find(p.personId)
                    const sub = person && ('company' in person ? joinParts([person.role, person.company]) : person.title)
                    return (
                      <li key={p.personId} className="group flex items-center gap-2.5">
                        <PersonAvatar person={person} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 text-sm font-medium">
                            <span className="truncate">{person?.name ?? 'Unknown'}</span>
                            {p.personKind === 'contact' && <span className="rounded-full bg-secondary px-1.5 text-[10px] font-semibold text-secondary-foreground">Outside</span>}
                          </div>
                          <div className="truncate text-xs text-muted-foreground">{sub}</div>
                        </div>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          aria-label={`Remove ${person?.name ?? 'person'} from ${PERSON_ROLE_LABELS[role].toLowerCase()}`}
                          onClick={() => remove.mutate([issue.id, p.personId, role])}
                          className="opacity-60 group-hover:opacity-100"
                        >
                          <X />
                        </Button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          )
        })}
      </CardContent>
    </Card>
  )
}
