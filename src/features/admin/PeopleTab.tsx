import { Pencil, Plus, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { UserAvatar } from '@/components/UserAvatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { createContact, REGIONS, syncUsersFromEntra, updateContact, updateUser, type ContactInput } from '@/data/api'
import type { AppRole, Contact, Region, User } from '@/data/types'
import { useAdminAction, useContacts, useUsers } from './hooks'
import { SyncNote } from './SyncNote'

export function PeopleTab() {
  const { data: users = [] } = useUsers()
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<User | null>(null)
  const admins = users.filter((u) => u.appRole === 'admin').length
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    return s ? users.filter((u) => [u.name, u.title, u.region, u.email].some((f) => f.toLowerCase().includes(s))) : users
  }, [users, q])

  return (
    <div className="space-y-6">
      <SyncNote source="Entra ID" detail="Names and emails come from Microsoft. Title, region and app role are set here." onSync={syncUsersFromEntra} />
      <Card className="rounded-3xl">
        <CardHeader>
          <CardTitle className="font-display">Diversified people</CardTitle>
          <CardDescription>
            {users.length} people, {admins} {admins === 1 ? 'admin' : 'admins'}
          </CardDescription>
          <CardAction className="col-span-2 col-start-1 row-start-3 w-full sm:col-span-1 sm:col-start-2 sm:row-span-2 sm:row-start-1 sm:w-64">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people" aria-label="Search people" className="rounded-full pl-9" />
            </div>
          </CardAction>
        </CardHeader>
        <CardContent className="px-0 sm:px-6">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-6 sm:pl-2">Person</TableHead>
                <TableHead className="hidden md:table-cell">Title</TableHead>
                <TableHead className="hidden lg:table-cell">Region</TableHead>
                <TableHead>App role</TableHead>
                <TableHead className="w-10">
                  <span className="sr-only">Edit</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((u) => (
                <TableRow key={u.id}>
                  <TableCell className="pl-6 sm:pl-2">
                    <div className="flex items-center gap-3">
                      <UserAvatar user={u} />
                      <div className="min-w-0">
                        <div className="truncate font-medium">{u.name}</div>
                        <div className="truncate text-xs text-muted-foreground md:hidden">{u.title}</div>
                        <div className="hidden truncate text-xs text-muted-foreground md:block">{u.email}</div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="hidden md:table-cell">{u.title}</TableCell>
                  <TableCell className="hidden lg:table-cell">{u.region}</TableCell>
                  <TableCell>{u.appRole === 'admin' ? <Badge>Admin</Badge> : <span className="text-muted-foreground">Member</span>}</TableCell>
                  <TableCell className="pr-4 sm:pr-2">
                    <Button size="icon-sm" variant="ghost" aria-label={`Edit ${u.name}`} onClick={() => setEditing(u)}>
                      <Pencil />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
              {shown.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                    No one matches {q}.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <ContactsCard />
      {editing && <UserDialog user={editing} onClose={() => setEditing(null)} />}
    </div>
  )
}

function UserDialog({ user, onClose }: { user: User; onClose: () => void }) {
  const [title, setTitle] = useState(user.title)
  const [region, setRegion] = useState<Region>(user.region)
  const [appRole, setAppRole] = useState<AppRole>(user.appRole)
  const save = useAdminAction(updateUser, (u) => `Saved ${u.name}`)
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="rounded-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3">
            <UserAvatar user={user} /> {user.name}
          </DialogTitle>
          <DialogDescription>{user.email}</DialogDescription>
        </DialogHeader>
        <form
          id="user-form"
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate([user.id, { title, region, appRole }], { onSuccess: onClose })
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="user-title">Title</Label>
            <Input id="user-title" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="user-region">Region</Label>
              <NativeSelect id="user-region" value={region} onChange={(e) => setRegion(e.target.value as Region)} className="w-full">
                {REGIONS.map((r) => (
                  <NativeSelectOption key={r} value={r}>
                    {r}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="user-role">App role</Label>
              <NativeSelect id="user-role" value={appRole} onChange={(e) => setAppRole(e.target.value as AppRole)} className="w-full">
                <NativeSelectOption value="member">Member</NativeSelectOption>
                <NativeSelectOption value="admin">Admin</NativeSelectOption>
              </NativeSelect>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">Admins manage lists, people and project teams.</p>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="user-form" disabled={save.isPending}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function ContactsCard() {
  const { data: contacts = [] } = useContacts()
  const [editing, setEditing] = useState<Contact | 'new' | null>(null)
  return (
    <Card className="rounded-3xl">
      <CardHeader>
        <CardTitle className="font-display">Outside contacts</CardTitle>
        <CardDescription>Owner reps, GC PMs and facilities staff. They get email updates but have no login yet.</CardDescription>
        <CardAction>
          <Button onClick={() => setEditing('new')}>
            <Plus /> Add contact
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="px-0 sm:px-6">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-6 sm:pl-2">Name</TableHead>
              <TableHead className="hidden md:table-cell">Company</TableHead>
              <TableHead className="hidden sm:table-cell">Role</TableHead>
              <TableHead className="hidden lg:table-cell">Email</TableHead>
              <TableHead className="w-10">
                <span className="sr-only">Edit</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {contacts.map((c) => (
              <TableRow key={c.id}>
                <TableCell className="pl-6 sm:pl-2">
                  <div className="flex flex-wrap items-center gap-2 font-medium">
                    {c.name}
                    {c.needsReview && (
                      <span className="rounded-full bg-div-orange/15 px-2 py-0.5 text-xs font-semibold text-div-orange">Needs review</span>
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground md:hidden">{c.company}</div>
                </TableCell>
                <TableCell className="hidden md:table-cell">{c.company}</TableCell>
                <TableCell className="hidden sm:table-cell">{c.role}</TableCell>
                <TableCell className="hidden lg:table-cell">
                  <a href={`mailto:${c.email}`} className="text-link hover:underline">
                    {c.email}
                  </a>
                </TableCell>
                <TableCell className="pr-4 sm:pr-2">
                  <Button size="icon-sm" variant="ghost" aria-label={`Edit ${c.name}`} onClick={() => setEditing(c)}>
                    <Pencil />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
      {editing && <ContactDialog contact={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </Card>
  )
}

const EMPTY: ContactInput = { name: '', email: '', company: '', role: '' }

function ContactDialog({ contact, onClose }: { contact: Contact | null; onClose: () => void }) {
  const [form, setForm] = useState<ContactInput>(contact ?? EMPTY)
  const create = useAdminAction(createContact, (c) => `Added ${c.name}`)
  const update = useAdminAction(updateContact, (c) => `Saved ${c.name}`)
  const pending = create.isPending || update.isPending
  const field = (key: keyof ContactInput, label: string, type = 'text') => (
    <div className="grid gap-1.5">
      <Label htmlFor={`contact-${key}`}>{label}</Label>
      <Input id={`contact-${key}`} type={type} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
    </div>
  )
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="rounded-3xl">
        <DialogHeader>
          <DialogTitle>{contact ? `Edit ${contact.name}` : 'Add outside contact'}</DialogTitle>
          <DialogDescription>Contacts can be added to issues as responsible, consulted or informed.</DialogDescription>
        </DialogHeader>
        <form
          id="contact-form"
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (contact) update.mutate([contact.id, form], { onSuccess: onClose })
            else create.mutate([form], { onSuccess: onClose })
          }}
        >
          {field('name', 'Name')}
          {field('email', 'Email', 'email')}
          <div className="grid gap-4 sm:grid-cols-2">
            {field('company', 'Company')}
            {field('role', 'Role')}
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="contact-form" disabled={pending || !form.name.trim() || !form.email.trim()}>
            {contact ? 'Save' : 'Add contact'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
