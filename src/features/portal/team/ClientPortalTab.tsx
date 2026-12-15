import { useMutation, useQuery } from '@tanstack/react-query'
import { ExternalLink, ShieldCheck, UserPlus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import {
  approveInviteRequest,
  getProjectAccess,
  inviteToPortal,
  isDiversifiedEmail,
  listClientMessagesForTeam,
  removePortalAccess,
  resendInvite,
  revokeInvite,
  type AccessInvite,
} from '@/data/api'
import type { PortalAudience } from '@/data/types'
import { cn, joinParts } from '@/lib/utils'
import { PersonChip } from '../components'
import { MessageThread } from '../hub/MessagesTab'
import { Section, shortDate, Tag } from '../hub/parts'
import { useProjectId } from '@/features/projects/ProjectRefRoute'

function useAction<A extends unknown[]>(fn: (...args: A) => Promise<unknown>, success: string) {
  return useMutation({
    mutationFn: (args: A) => fn(...args),
    onSuccess: () => toast.success(success),
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Something went wrong'),
  })
}

const STATUS: Record<AccessInvite['status'], { tone: 'waiting' | 'info' | 'done' | 'muted' | 'late'; label: string }> = {
  requested: { tone: 'waiting', label: 'Client asked' },
  pending: { tone: 'info', label: 'Invited' },
  accepted: { tone: 'done', label: 'Joined' },
  expired: { tone: 'late', label: 'Expired' },
  revoked: { tone: 'muted', label: 'Cancelled' },
}

function InviteDialog({ projectId, open, onOpenChange }: { projectId: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [audience, setAudience] = useState<PortalAudience>('client')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [company, setCompany] = useState('')
  const [message, setMessage] = useState('')
  const invite = useAction(inviteToPortal, 'Invite sent. It is in the outbox.')
  const staff = email.includes('@') && isDiversifiedEmail(email)
  const reset = () => {
    setName('')
    setEmail('')
    setCompany('')
    setMessage('')
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Invite to the portal</DialogTitle>
          <DialogDescription>They get an email link and a one time code. No password, no Microsoft account needed.</DialogDescription>
        </DialogHeader>
        <form
          id="invite-form"
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            invite.mutate([{ projectId, audience, name, email, company, message }], {
              onSuccess: () => {
                reset()
                onOpenChange(false)
              },
            })
          }}
        >
          <div role="radiogroup" aria-label="Access" className="inline-flex w-fit rounded-lg border p-0.5">
            {(['client', 'contractor'] as const).map((a) => (
              <button
                key={a}
                type="button"
                role="radio"
                aria-checked={audience === a}
                onClick={() => setAudience(a)}
                className={cn('rounded-md px-3 py-1 text-sm font-medium', audience === a ? 'bg-div-blue/10 text-div-blue-deep dark:text-div-blue' : 'text-muted-foreground')}
              >
                {a === 'client' ? 'Client' : 'Contractor'}
              </button>
            ))}
          </div>
          <p className="-mt-1 text-xs text-muted-foreground">
            {audience === 'client'
              ? 'Owner side: progress, sign offs, change orders, RFIs, photos, training and service.'
              : 'Outside firm: schedule, drawings, site updates and the items assigned to them. No costs or sign offs.'}
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="inv-name">Name</Label>
              <Input id="inv-name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="inv-email">Email</Label>
              <Input id="inv-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={staff} />
            </div>
          </div>
          {staff && (
            <p className="rounded-md bg-div-orange/10 px-3 py-2 text-xs">
              That is a Diversified address. Staff sign in with Microsoft and get access by being on the project team, not by invite.
            </p>
          )}
          {audience === 'contractor' && (
            <div className="grid gap-1.5">
              <Label htmlFor="inv-company">Company</Label>
              <Input id="inv-company" value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Ridgeline Electric" />
            </div>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="inv-message">Note in the email</Label>
            <Textarea id="inv-message" value={message} onChange={(e) => setMessage(e.target.value)} className="min-h-16" />
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form="invite-form" disabled={invite.isPending || staff || !name.trim() || !email.trim()}>
            Send invite
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** /projects/:id/client: who outside Div can see this project, invites, and the client conversation. */
export function ClientPortalTab() {
  const projectId = useProjectId() ?? ''
  const access = useQuery({ queryKey: ['portalAccess', projectId], queryFn: () => getProjectAccess(projectId) })
  const messages = useQuery({ queryKey: ['portalMessagesTeam', projectId], queryFn: () => listClientMessagesForTeam(projectId) })
  const [inviting, setInviting] = useState(false)
  const approve = useAction(approveInviteRequest, 'Approved. The invite is on its way.')
  const resend = useAction(resendInvite, 'Invite sent again with a new link')
  const revoke = useAction(revokeInvite, 'Invite cancelled')
  const remove = useAction(removePortalAccess, 'Access removed')

  if (access.isLoading || !access.data) return <Skeleton className="h-64 rounded-xl" />
  const a = access.data
  const open = a.invites.filter((i) => i.status === 'requested' || i.status === 'pending' || i.status === 'expired')
  const past = a.invites.filter((i) => i.status === 'accepted' || i.status === 'revoked')

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
      <div className="grid min-w-0 content-start gap-4">
        <Section
          title="Portal access"
          count={a.people.length}
          action={
            a.canManage && (
              <Button size="sm" onClick={() => setInviting(true)}>
                <UserPlus /> Invite
              </Button>
            )
          }
        >
          <ul className="grid divide-y">
            {a.people.map((p) => (
              <li key={p.userId} className="flex min-w-0 items-center gap-3 py-2.5">
                <PersonChip name={p.name} color={p.avatarColor} className="size-9" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold">{p.name}</span>
                    <Tag tone={p.audience === 'client' ? 'info' : 'muted'}>{p.audience === 'client' ? 'Client' : 'Contractor'}</Tag>
                  </div>
                  <div className="truncate text-xs text-muted-foreground">
                    {joinParts([p.title, p.email])}
                  </div>
                </div>
                {a.canManage && (
                  <Button variant="ghost" size="sm" onClick={() => remove.mutate([projectId, p.userId])}>
                    Remove
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Section>
        <Section title="Invites" count={open.length}>
          {open.length === 0 && <p className="text-sm text-muted-foreground">No open invites.</p>}
          <ul className="grid gap-2">
            {open.map((i) => (
              <li key={i.id} className={cn('rounded-lg border p-3', i.status === 'requested' && 'border-div-orange/50')}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold">{i.name}</span>
                  <Tag tone={STATUS[i.status].tone}>{STATUS[i.status].label}</Tag>
                  <span className="text-xs text-muted-foreground">{i.audience === 'client' ? 'Client' : 'Contractor'}</span>
                </div>
                <div className="text-xs text-muted-foreground">
                  {joinParts([i.email, i.company])}
                </div>
                <div className="mt-1 text-xs text-muted-foreground">
                  {i.status === 'requested'
                    ? `${i.requestedByName} asked ${shortDate(i.invitedAt)}`
                    : i.status === 'expired'
                      ? `Sent by ${i.invitedByName} ${shortDate(i.invitedAt)}, expired ${shortDate(i.expiresAt)}`
                      : `Sent by ${i.invitedByName} ${shortDate(i.invitedAt)}, link works to ${shortDate(i.expiresAt)}`}
                </div>
                {i.message && <p className="mt-1 text-sm">"{i.message}"</p>}
                {a.canManage && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {i.status === 'requested' ? (
                      <>
                        <Button size="sm" variant="outline" onClick={() => approve.mutate([i.id])}>
                          Approve and invite
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => revoke.mutate([i.id])}>
                          Decline
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button size="sm" variant="outline" onClick={() => resend.mutate([i.id])}>
                          Send again
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => revoke.mutate([i.id])}>
                          Cancel invite
                        </Button>
                        {i.status === 'pending' && (
                          <Button size="sm" variant="ghost" asChild>
                            <Link to={i.link} target="_blank">
                              Open invite link <ExternalLink />
                            </Link>
                          </Button>
                        )}
                      </>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
          {past.length > 0 && (
            <details className="text-sm">
              <summary className="cursor-pointer text-muted-foreground">History, {past.length}</summary>
              <ul className="mt-2 grid gap-1">
                {past.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center gap-2 text-xs">
                    <Tag tone={STATUS[i.status].tone}>{STATUS[i.status].label}</Tag>
                    {joinParts([i.name, i.email])}
                    <span className="text-muted-foreground">{shortDate(i.acceptedAt ?? i.invitedAt)}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </Section>
        <Section title="Messages with the client">
          {messages.data ? (
            <MessageThread projectId={projectId} messages={messages.data} placeholder="Reply to the client and contractors on this project" />
          ) : (
            <Skeleton className="h-32 rounded-lg" />
          )}
        </Section>
      </div>
      <div className="grid min-w-0 content-start gap-4">
        <Section title="How sign in works">
          <div className="flex items-start gap-3 text-sm">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-div-blue/10 text-div-blue-deep dark:text-div-blue">
              <ShieldCheck className="size-4" />
            </span>
            <div className="grid gap-2 text-muted-foreground">
              <p>
                <span className="font-medium text-foreground">Diversified people</span> sign in with Microsoft, onediversified.com accounts only. Being on the project team is their access.
              </p>
              <p>
                <span className="font-medium text-foreground">Clients and contractors</span> come in by invite only. They prove their email with a one time code each time. Remove them here and they lose the project at once.
              </p>
            </div>
          </div>
        </Section>
        <Section title="Diversified team" count={a.staff.length}>
          <ul className="grid gap-2">
            {a.staff.map((s) => (
              <li key={`${s.userId}-${s.role}`} className="flex items-center gap-2 text-sm">
                <PersonChip name={s.name} color={s.avatarColor} className="size-7 text-[10px]" />
                <span className="min-w-0 flex-1 truncate">{s.name}</span>
                <span className="text-xs text-muted-foreground">Microsoft</span>
              </li>
            ))}
          </ul>
        </Section>
      </div>
      <InviteDialog projectId={projectId} open={inviting} onOpenChange={setInviting} />
    </div>
  )
}
