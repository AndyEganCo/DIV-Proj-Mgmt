import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { requestColleagueAccess } from '@/data/api'
import { PersonChip } from '../components'
import { usePortalAction, usePortalPeople } from '../hooks'
import { TeamList } from './OverviewTab'
import { Section, Tag } from './parts'

function AskForAccess({ projectId }: { projectId: string }) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [note, setNote] = useState('')
  const ask = usePortalAction(requestColleagueAccess)
  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        ask.mutate([projectId, { name, email, note }], {
          onSuccess: () => {
            toast.success(`Asked your project manager to add ${name.trim()}`)
            setName('')
            setEmail('')
            setNote('')
          },
        })
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="col-name">Name</Label>
          <Input id="col-name" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="col-email">Email</Label>
          <Input id="col-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="col-note">What they need to see</Label>
        <Textarea id="col-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Our media director, for the training videos" className="min-h-16" />
      </div>
      <Button type="submit" variant="outline" disabled={!name.trim() || !email.trim() || ask.isPending}>
        Ask to add them
      </Button>
      <p className="text-xs text-muted-foreground">Your project manager approves it, then they get an email invite with a sign in code. No password needed.</p>
    </form>
  )
}

/** Who is on the project, and asking for a colleague to get access. */
export function PeopleTab({ projectId }: { projectId: string }) {
  const { data, isLoading } = usePortalPeople(projectId)
  if (isLoading || !data) return <Skeleton className="h-64 rounded-xl" />
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="grid min-w-0 content-start gap-4">
        <Section title="Your Diversified team">
          <TeamList team={data.team} />
        </Section>
        {data.contractors.length > 0 && (
          <Section title="Contractors with access">
            <ul className="grid gap-2 text-sm">
              {data.contractors.map((c) => (
                <li key={c.name}>
                  <span className="font-medium">{c.name}</span> <span className="text-muted-foreground">{c.company}</span>
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">They see the schedule, drawings and their own items. Never your sign offs, change orders or costs.</p>
          </Section>
        )}
      </div>
      <div className="grid min-w-0 content-start gap-4">
        <Section title="From your side" count={data.yourSide.length}>
          <ul className="grid gap-3">
            {data.yourSide.map((p) => (
              <li key={p.email} className="flex items-center gap-3">
                <PersonChip name={p.name} color={p.avatarColor} className="size-9" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">{p.name}</div>
                  <div className="truncate text-xs text-muted-foreground">{p.title}</div>
                </div>
                {p.status === 'invited' && <Tag tone="info">Invited</Tag>}
                {p.status === 'requested' && <Tag tone="waiting">Awaiting PM</Tag>}
              </li>
            ))}
          </ul>
        </Section>
        {data.canRequest && (
          <Section title="Add a colleague">
            <AskForAccess projectId={projectId} />
          </Section>
        )}
      </div>
    </div>
  )
}
