import { ShieldCheck, UserPlus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { StatusBadge } from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { portalAccessStatus, portalInviteProblem, type PortalAccessPerson } from '@/data/api'
import type { PortalAudience } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { cn, joinParts } from '@/lib/utils'
import { useIssueRows } from '@/features/issues/hooks'
import { PersonChip } from '../components'
import { MessageThreadView } from '../hub/MessagesTab'
import { Empty, Section, Tag } from '../hub/parts'
import { threadView } from '../outside/OutsideProjectPage'
import {
  useCanManagePortal,
  useInvitePortalPerson,
  useOutsideMessages,
  usePortalAccess,
  useRemovePortalPerson,
  useResendPortalInvite,
  useSendOutsideMessage,
} from '../outside/hooks'
import { useProjectId } from '@/features/projects/ProjectRefRoute'
import { projectRefOf } from '@/lib/projectRef'

const STATUS_TAG = {
  invited: { tone: 'info', label: 'Invited' },
  joined: { tone: 'done', label: 'Signed in' },
  off: { tone: 'muted', label: 'Sign in off' },
} as const

/**
 * /projects/:projectId/client on the beta: who outside Diversified can see this project, the
 * conversation with them, and what is shared. Giving and taking away access goes through the
 * portal-access Edge Function; the project team and leads may do it, everyone else on staff reads.
 */
export function BetaClientPortalTab() {
  const projectId = useProjectId() ?? ''
  const access = usePortalAccess(projectId)
  const canManage = useCanManagePortal(projectId).data === true
  const [inviting, setInviting] = useState(false)
  const people = access.data ?? []

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-start gap-3 rounded-xl border bg-card p-4 text-sm">
        <span className="rounded-lg bg-div-blue/10 p-2 text-div-blue-deep">
          <ShieldCheck className="size-4" />
        </span>
        <p className="min-w-0 flex-1 text-muted-foreground">
          People you invite see only this project. Clients see issues marked Client visible and the updates you share on them. Contractors see the issues
          assigned to them. Both see the team, and the messages below. Nothing else: no internal notes, other projects, budget or schedule.
        </p>
        {canManage && (
          <Button onClick={() => setInviting(true)}>
            <UserPlus /> Invite
          </Button>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-4">
          <Section title="Who has access" count={people.length}>
            {access.isLoading ? (
              <Skeleton className="h-24 rounded-lg" />
            ) : access.isError ? (
              <Empty>Could not load the access list.</Empty>
            ) : people.length === 0 ? (
              <Empty>Nobody outside Diversified can see this project yet.</Empty>
            ) : (
              <ul className="grid divide-y">
                {people.map((p) => (
                  <AccessRow key={p.userId} projectId={projectId} person={p} canManage={canManage} />
                ))}
              </ul>
            )}
          </Section>
          <SharedItems projectId={projectId} />
        </div>
        <Conversation projectId={projectId} canWrite={canManage} />
      </div>

      <InviteDialog projectId={projectId} open={inviting} onOpenChange={setInviting} />
    </div>
  )
}

function AccessRow({ projectId, person, canManage }: { projectId: string; person: PortalAccessPerson; canManage: boolean }) {
  const resend = useResendPortalInvite(projectId)
  const remove = useRemovePortalPerson(projectId)
  const [confirming, setConfirming] = useState(false)
  const status = STATUS_TAG[portalAccessStatus(person)]
  return (
    <li className="flex flex-wrap items-center gap-3 py-3">
      <PersonChip name={person.name} color="var(--color-div-blue-deep)" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="truncate text-sm font-medium">{person.name}</span>
          <Tag tone="muted">{person.audience === 'client' ? 'Client' : 'Contractor'}</Tag>
          <Tag tone={status.tone}>{status.label}</Tag>
        </div>
        <div className="truncate text-xs text-muted-foreground">
          {joinParts([person.company, person.email], ' · ')}
        </div>
        <div className="text-xs text-muted-foreground">
          Invited by {person.invitedBy} {formatDate(person.invitedAt.slice(0, 10), 'MMM d')}
          {person.signedInAt && `, last signed in ${formatDate(person.signedInAt.slice(0, 10), 'MMM d')}`}
        </div>
      </div>
      {canManage && (
        <div className="flex gap-1">
          {!person.signedInAt && (
            <Button variant="ghost" size="sm" disabled={resend.isPending} onClick={() => resend.mutate(person.userId)}>
              Send again
            </Button>
          )}
          <Button variant="ghost" size="sm" className="text-div-red hover:text-div-red" onClick={() => setConfirming(true)}>
            Remove
          </Button>
        </div>
      )}
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove {person.name}?</DialogTitle>
            <DialogDescription>
              They lose access to this project at once. If this was their only project, their sign in is turned off too. Their messages stay in the
              conversation.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={remove.isPending}
              onClick={() =>
                remove.mutate(person.userId, {
                  onSuccess: () => setConfirming(false),
                })
              }
            >
              Remove access
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </li>
  )
}

function SharedItems({ projectId }: { projectId: string }) {
  const { data, isLoading } = useIssueRows({ projectId })
  const shared = (data ?? []).filter((i) => i.clientVisible)
  return (
    <Section title="Shared with the client" count={shared.length}>
      {isLoading ? (
        <Skeleton className="h-16 rounded-lg" />
      ) : shared.length === 0 ? (
        <Empty>No issues are shared yet. Turn on Client visible on an issue to share it.</Empty>
      ) : (
        <ul className="grid gap-1">
          {shared.map((i) => (
            <li key={i.id}>
              <Link
                to={`/projects/${encodeURIComponent(projectRefOf(projectId))}/issues/${encodeURIComponent(i.id)}`}
                className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-muted/60"
              >
                <span className="font-mono text-xs text-muted-foreground">T-{String(i.seq).padStart(4, '0')}</span>
                <span className="min-w-0 flex-1 truncate">{i.title}</span>
                <StatusBadge status={i.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}

function Conversation({ projectId, canWrite }: { projectId: string; canWrite: boolean }) {
  const { data, isLoading, isError } = useOutsideMessages(projectId)
  const send = useSendOutsideMessage(projectId)
  return (
    <Section title="Messages with the client and contractors" className="content-start">
      {isLoading ? (
        <Skeleton className="h-40 rounded-lg" />
      ) : isError || !data ? (
        <Empty>Could not load the messages.</Empty>
      ) : canWrite ? (
        <MessageThreadView
          messages={threadView(data)}
          placeholder="Write to everyone invited to this project"
          onSend={(t) => send.mutateAsync(t)}
          sending={send.isPending}
        />
      ) : (
        <>
          <MessageThreadView messages={threadView(data)} placeholder="" />
          <p className="text-xs text-muted-foreground">Only the project team and leads write here.</p>
        </>
      )}
    </Section>
  )
}

function InviteDialog({ projectId, open, onOpenChange }: { projectId: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [audience, setAudience] = useState<PortalAudience>('client')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [company, setCompany] = useState('')
  const [note, setNote] = useState('')
  const [tried, setTried] = useState(false)
  const invite = useInvitePortalPerson(projectId)
  const problem = portalInviteProblem({ email, name, company, audience })
  const close = () => {
    onOpenChange(false)
    setName('')
    setEmail('')
    setCompany('')
    setNote('')
    setTried(false)
  }
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(true) : close())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Invite to this project</DialogTitle>
          <DialogDescription>They sign in with their email and a one time code. No password.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            setTried(true)
            if (problem) return
            invite.mutate({ projectId, email, name, company, audience, note }, { onSuccess: close })
          }}
        >
          <div className="grid gap-1.5">
            <Label>They are</Label>
            <div className="flex w-fit rounded-lg border p-0.5 text-sm" role="radiogroup" aria-label="They are">
              {(['client', 'contractor'] as const).map((a) => (
                <button
                  key={a}
                  type="button"
                  role="radio"
                  aria-checked={audience === a}
                  onClick={() => setAudience(a)}
                  className={cn(
                    'rounded-md px-3 py-1',
                    audience === a ? 'bg-div-blue/10 font-semibold text-div-blue-deep dark:text-div-blue' : 'text-muted-foreground',
                  )}
                >
                  {a === 'client' ? 'Client' : 'Contractor'}
                </button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              {audience === 'client' ? 'Sees issues marked Client visible and the updates you share.' : 'Sees only the issues assigned to them.'}
            </p>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="pi-name">Name</Label>
            <Input id="pi-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="off" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="pi-email">Email</Label>
            <Input id="pi-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} autoComplete="off" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="pi-company">Company</Label>
            <Input id="pi-company" value={company} onChange={(e) => setCompany(e.target.value)} maxLength={120} autoComplete="off" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="pi-note">
              Note <span className="font-normal text-muted-foreground">(optional, goes in the email)</span>
            </Label>
            <Textarea id="pi-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} className="min-h-16" />
          </div>
          {tried && problem && (
            <p className="text-sm text-div-red" role="alert">
              {problem}
            </p>
          )}
          <p className="text-xs text-muted-foreground">We email them an invite. They sign in with this address and see only what you share on this project.</p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" disabled={invite.isPending}>
              Give access
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
