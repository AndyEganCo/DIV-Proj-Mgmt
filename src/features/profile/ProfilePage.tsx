import { Camera, Trash2 } from 'lucide-react'
import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { UserAvatar } from '@/components/UserAvatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Skeleton } from '@/components/ui/skeleton'
import { getCurrentUserId, REGIONS, type ProfilePatch, type ProfileView } from '@/data/api'
import type { Region, User } from '@/data/types'
import { featureOn } from '@/app/features'
import { useProfile, useProfileActions } from './hooks'

const HOLIDAYS: { value: User['holidaySet']; label: string }[] = [
  { value: 'US', label: 'United States' },
  { value: 'IN', label: 'India' },
]

/** /profile is your own profile; /profile/:userId is someone else's (admins can edit it). */
export function ProfilePage() {
  const { userId } = useParams()
  const id = userId ?? getCurrentUserId()
  const { data, isLoading } = useProfile(id)

  if (isLoading) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }
  if (!data) {
    return (
      <>
        <PageHeader title="Profile" />
        <p className="text-sm text-muted-foreground">That person was not found.</p>
      </>
    )
  }
  // Key on the person so the form starts fresh when you move between profiles
  return <Profile key={data.user.id} view={data} />
}

function Profile({ view }: { view: ProfileView }) {
  const { user, isSelf, canEdit, canEditAdminFields, teamName } = view
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <PageHeader
        title={isSelf ? 'My profile' : user.name}
        description={isSelf ? 'How you show up to your team on issues, the schedule and emails.' : user.title || undefined}
      />
      <PhotoCard user={user} canEdit={canEdit} />
      <DetailsCard view={view} teamName={teamName} canEditAdminFields={canEditAdminFields} />
      {isSelf && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Notifications</CardTitle>
            <CardDescription>
              Issue emails go to {user.email || 'your work email'} when you are assigned, mentioned or an issue you are on changes. Choosing which emails you get comes
              next.
            </CardDescription>
          </CardHeader>
        </Card>
      )}
    </div>
  )
}

function PhotoCard({ user, canEdit }: { user: User; canEdit: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  const { setPhoto, removePhoto } = useProfileActions(user.id)
  const busy = setPhoto.isPending || removePhoto.isPending
  return (
    <Card>
      <CardContent className="flex flex-wrap items-center gap-4">
        <UserAvatar user={user} className="size-20 text-2xl" />
        <div className="min-w-0 flex-1">
          <div className="font-display text-base font-semibold">{user.name}</div>
          <div className="text-sm text-muted-foreground">{user.title || 'No title yet'}</div>
        </div>
        {canEdit && (
          <div className="flex basis-full flex-wrap gap-2 sm:basis-auto">
            <input
              ref={input}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/heic"
              className="hidden"
              aria-label="Photo file"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) setPhoto.mutate(file)
              }}
            />
            <Button variant="outline" size="sm" disabled={busy} onClick={() => input.current?.click()}>
              <Camera /> {setPhoto.isPending ? 'Uploading' : user.photoPath ? 'Change photo' : 'Add photo'}
            </Button>
            {user.photoPath && (
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => removePhoto.mutate()}>
                <Trash2 /> Remove
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function DetailsCard({ view, teamName, canEditAdminFields }: { view: ProfileView; teamName: string | null; canEditAdminFields: boolean }) {
  const { user, canEdit, isSelf } = view
  const [form, setForm] = useState({
    name: user.name,
    phone: user.phone ?? '',
    holidaySet: user.holidaySet,
    title: user.title,
    region: user.region,
    location: user.location ?? '',
  })
  const { save } = useProfileActions(user.id)
  const dirty =
    form.name !== user.name ||
    form.phone !== (user.phone ?? '') ||
    form.holidaySet !== user.holidaySet ||
    (canEditAdminFields && (form.title !== user.title || form.region !== user.region || form.location !== (user.location ?? '')))

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const patch: ProfilePatch = { name: form.name, phone: form.phone, holidaySet: form.holidaySet }
    if (canEditAdminFields) Object.assign(patch, { title: form.title, region: form.region, location: form.location })
    save.mutate(patch)
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Details</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          <Field id="profile-name" label="Name">
            <Input id="profile-name" value={form.name} disabled={!canEdit} maxLength={120} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field
            id="profile-title"
            label="Title"
            hint={canEditAdminFields ? 'Director or VP in a title lets that person book anyone on the schedule.' : 'Set by an admin. It decides scheduling rights.'}
          >
            <Input
              id="profile-title"
              value={form.title}
              disabled={!canEditAdminFields}
              maxLength={120}
              placeholder={canEditAdminFields ? 'For example Design Engineer' : 'No title yet'}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
            />
          </Field>
          <Field id="profile-email" label="Email" hint={isSelf ? 'Your sign in address. Ask an admin to change it.' : 'Their sign in address.'}>
            <Input id="profile-email" value={user.email} readOnly disabled />
          </Field>
          <Field id="profile-phone" label="Phone">
            <Input
              id="profile-phone"
              type="tel"
              autoComplete="tel"
              value={form.phone}
              disabled={!canEdit}
              maxLength={40}
              placeholder="Work or mobile"
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
            />
          </Field>
          <Field id="profile-team" label="Team" hint={canEditAdminFields ? undefined : 'Set by an admin.'}>
            <div id="profile-team" className="flex h-9 items-center gap-2 text-sm">
              {teamName ? <Badge variant="secondary">{teamName}</Badge> : <span className="text-muted-foreground">Not on a team</span>}
              {canEditAdminFields && featureOn('schedule') && (
                <Link to="/schedule/setup" className="text-div-blue-deep hover:underline dark:text-div-blue">
                  Change on setup
                </Link>
              )}
            </div>
          </Field>
          <Field id="profile-region" label="Region">
            <NativeSelect
              id="profile-region"
              value={form.region}
              disabled={!canEditAdminFields}
              onChange={(e) => setForm({ ...form, region: e.target.value as Region })}
            >
              {REGIONS.map((r) => (
                <NativeSelectOption key={r} value={r}>
                  {r}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <Field id="profile-location" label="Location" hint={canEditAdminFields ? 'As Teams shows it, for example US-TN-virtual.' : 'Set by an admin.'}>
            <Input
              id="profile-location"
              value={form.location}
              disabled={!canEditAdminFields}
              maxLength={80}
              placeholder={canEditAdminFields ? 'US-TN-virtual' : 'No location yet'}
              onChange={(e) => setForm({ ...form, location: e.target.value })}
            />
          </Field>
          <Field id="profile-holidays" label="Holiday calendar" hint="Company holidays that show on your schedule row.">
            <NativeSelect
              id="profile-holidays"
              value={form.holidaySet}
              disabled={!canEdit}
              onChange={(e) => setForm({ ...form, holidaySet: e.target.value as User['holidaySet'] })}
            >
              {HOLIDAYS.map((h) => (
                <NativeSelectOption key={h.value} value={h.value}>
                  {h.label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          {canEdit && (
            <div className="flex items-end justify-end sm:col-span-2">
              <Button type="submit" disabled={!dirty || save.isPending}>
                {save.isPending ? 'Saving' : 'Save profile'}
              </Button>
            </div>
          )}
        </form>
      </CardContent>
    </Card>
  )
}

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}
