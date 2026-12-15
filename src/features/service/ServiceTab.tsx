import { CheckCircle2, Plus, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { PriorityBadge } from '@/components/StatusBadge'
import { UserAvatar } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import type { HypercareState, ServiceView, TicketInput, WarrantyState } from '@/data/api'
import { ISSUE_PRIORITIES, type IssuePriority, type ServiceTicketStatus } from '@/data/types'
import { useProjectTeam } from '@/features/risks/hooks'
import { useUsers } from './useUsers'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import {
  useAcceptHandoff,
  useCreateTicket,
  useServiceView,
  useSetHandoffItem,
  useSetServiceLead,
  useSetTicketStatus,
  useSyncHypercare,
} from './hooks'
import { useProjectId } from '@/features/projects/ProjectRefRoute'

const pill = 'rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap'
const WARRANTY_TONE: Record<WarrantyState, string> = {
  'Not started': 'bg-muted text-muted-foreground',
  Active: 'bg-div-capri/15 text-[#00776f] dark:text-div-capri',
  Expiring: 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange',
  Expired: 'bg-muted text-muted-foreground line-through',
}
const HYPERCARE_COPY: Record<HypercareState, string> = {
  'Not set': 'No hypercare date in D365 yet',
  'Not started': 'Starts at substantial completion',
  Active: 'In hypercare',
  Ended: 'Hypercare ended',
}
const TICKET_TONE: Record<ServiceTicketStatus, string> = {
  Open: 'bg-div-blue/15 text-div-blue-deep dark:text-div-blue',
  Scheduled: 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange',
  Resolved: 'bg-div-capri/15 text-[#00776f] dark:text-div-capri',
}

function Hypercare({ view, projectId }: { view: ServiceView; projectId: string }) {
  const sync = useSyncHypercare()
  const h = view.handoff
  return (
    <Card className="gap-3 p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-xs font-semibold text-muted-foreground">Hypercare</div>
          <div className="font-display text-lg font-bold text-div-navy dark:text-white">{HYPERCARE_COPY[view.hypercare.state]}</div>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={async () => {
            await sync.mutateAsync(projectId)
            toast.success('Hypercare dates synced from D365')
          }}
          disabled={sync.isPending}
        >
          <RefreshCw /> Sync D365
        </Button>
      </div>
      {h.hypercareStart && h.hypercareEnd && (
        <>
          <Progress value={view.hypercare.percentUsed} aria-label="Hypercare used" />
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>{formatDate(h.hypercareStart, 'MMM d, yyyy')}</span>
            <span>{view.hypercare.daysLeft !== null ? `${view.hypercare.daysLeft} days left` : ''}</span>
            <span>{formatDate(h.hypercareEnd, 'MMM d, yyyy')}</span>
          </div>
        </>
      )}
      <div className="text-xs text-muted-foreground">
        During hypercare the PM hears about every service ticket.
        {h.d365SyncedAt && ` Synced from D365 ${formatDate(h.d365SyncedAt.slice(0, 10), 'MMM d')}.`}
      </div>
    </Card>
  )
}

function Handoff({ view, projectId }: { view: ServiceView; projectId: string }) {
  const setItem = useSetHandoffItem()
  const setLead = useSetServiceLead()
  const accept = useAcceptHandoff()
  const { data: users = [] } = useUsers()
  const h = view.handoff
  const locked = !!h.acceptedAt
  return (
    <Card className="gap-0 py-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <div className="text-sm font-semibold">
          Handoff to service{' '}
          <span className="font-normal text-muted-foreground">
            {view.handoffDone} of {h.items.length}
          </span>
        </div>
        {locked ? (
          <span className="flex items-center gap-1.5 text-xs font-medium text-[#00776f] dark:text-div-capri">
            <CheckCircle2 className="size-4" /> Accepted {formatDate(h.acceptedAt!.slice(0, 10), 'MMM d')}
          </span>
        ) : (
          <Button
            size="sm"
            variant="outline"
            disabled={!view.canAccept || accept.isPending}
            onClick={async () => {
              await accept.mutateAsync(projectId)
              toast.success('Handoff accepted. The PM has been told.')
            }}
          >
            Accept handoff
          </Button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2.5 text-sm">
        <span className="text-muted-foreground">Service lead</span>
        <SearchSelect
          size="sm"
          aria-label="Service lead"
          value={h.serviceLeadId ?? ''}
          disabled={locked}
          onChange={async (e) => {
            if (!e.target.value) return
            await setLead.mutateAsync({ projectId, userId: e.target.value })
            toast.success('Service lead named and notified')
          }}
        >
          <SearchSelectOption value="">Pick someone</SearchSelectOption>
          {users.map((u) => (
            <SearchSelectOption key={u.id} value={u.id}>
              {u.name}
            </SearchSelectOption>
          ))}
        </SearchSelect>
      </div>
      <ul className="divide-y">
        {h.items.map((i) => (
          <li key={i.key} className="flex items-center gap-3 px-4 py-2.5 text-sm">
            <Checkbox
              id={`ho-${i.key}`}
              checked={i.done}
              disabled={locked}
              onCheckedChange={(v) => setItem.mutate({ projectId, key: i.key, done: v === true })}
            />
            <label htmlFor={`ho-${i.key}`} className={cn('flex-1', i.done && 'text-muted-foreground')}>
              {i.label}
            </label>
            {i.doneAt && <span className="text-xs text-muted-foreground">{formatDate(i.doneAt.slice(0, 10), 'MMM d')}</span>}
          </li>
        ))}
      </ul>
    </Card>
  )
}

function NewTicketDialog({
  projectId,
  systems,
  open,
  onOpenChange,
}: {
  projectId: string
  systems: string[]
  open: boolean
  onOpenChange: (o: boolean) => void
}) {
  const create = useCreateTicket()
  const { data: team = [] } = useProjectTeam(projectId)
  const [form, setForm] = useState<TicketInput>({
    title: '',
    system: systems[0] ?? '',
    priority: 'Medium',
    reportedBy: '',
    assigneeId: null,
    scheduledFor: null,
  })
  const set = <K extends keyof TicketInput>(k: K, v: TicketInput[K]) => setForm((f) => ({ ...f, [k]: v }))
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault()
            const t = await create.mutateAsync({ projectId, input: form })
            toast.success(`${t.number} opened`, { description: t.inWarranty ? 'Covered by warranty' : 'Not covered, billable' })
            onOpenChange(false)
            setForm((f) => ({ ...f, title: '' }))
          }}
        >
          <DialogHeader>
            <DialogTitle className="font-display">New service ticket</DialogTitle>
            <DialogDescription>Warranty coverage is checked against the system you pick.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="svc-title">Problem</Label>
            <Input
              id="svc-title"
              value={form.title}
              onChange={(e) => set('title', e.target.value)}
              placeholder="Projector will not power on"
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="svc-system">System</Label>
              <SearchSelect id="svc-system" className="w-full" value={form.system} onChange={(e) => set('system', e.target.value)}>
                {systems.map((s) => (
                  <SearchSelectOption key={s} value={s}>
                    {s}
                  </SearchSelectOption>
                ))}
              </SearchSelect>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="svc-priority">Priority</Label>
              <SearchSelect
                id="svc-priority"
                className="w-full"
                value={form.priority}
                onChange={(e) => set('priority', e.target.value as IssuePriority)}
              >
                {ISSUE_PRIORITIES.map((p) => (
                  <SearchSelectOption key={p} value={p}>
                    {p}
                  </SearchSelectOption>
                ))}
              </SearchSelect>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="svc-reported">Reported by</Label>
              <Input
                id="svc-reported"
                value={form.reportedBy}
                onChange={(e) => set('reportedBy', e.target.value)}
                placeholder="Owner tech director"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="svc-assignee">Assign to</Label>
              <SearchSelect
                id="svc-assignee"
                className="w-full"
                value={form.assigneeId ?? ''}
                onChange={(e) => set('assigneeId', e.target.value || null)}
              >
                <SearchSelectOption value="">Unassigned</SearchSelectOption>
                {team
                  .filter((m) => m.role !== 'viewer')
                  .map((m) => (
                    <SearchSelectOption key={m.userId} value={m.userId}>
                      {m.user.name}
                    </SearchSelectOption>
                  ))}
              </SearchSelect>
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="svc-date">Visit date</Label>
            <Input id="svc-date" type="date" value={form.scheduledFor ?? ''} onChange={(e) => set('scheduledFor', e.target.value || null)} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!form.title.trim() || create.isPending}>
              Open ticket
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** /projects/:projectId/service: warranty, the handoff to service, hypercare and service tickets */
export function ServiceTab() {
  const projectId = useProjectId() ?? ''
  const { data: view, isLoading } = useServiceView(projectId)
  const setStatus = useSetTicketStatus()
  const [adding, setAdding] = useState(false)
  if (isLoading || !view) return <Skeleton className="h-96 rounded-xl" />
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-muted-foreground">
          After closeout the job moves to service. Warranty dates per system, the handoff checklist, hypercare from D365 and service tickets live
          here.
        </p>
        <Button onClick={() => setAdding(true)}>
          <Plus /> New ticket
        </Button>
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[1fr_380px]">
        <div className="grid gap-4">
          <Card className="gap-0 py-0">
            <div className="border-b px-4 py-3 text-sm font-semibold">Service tickets</div>
            {view.tickets.length === 0 ? (
              <p className="px-4 py-6 text-sm text-muted-foreground">No service tickets.</p>
            ) : (
              <ul className="divide-y">
                {view.tickets.map((t) => (
                  <li key={t.id} className="flex items-start gap-3 px-4 py-3">
                    <span className="w-16 shrink-0 pt-0.5 font-mono text-xs text-muted-foreground">{t.number}</span>
                    <div className="min-w-0 flex-1">
                      <div className={cn('text-sm font-semibold', t.status === 'Resolved' && 'text-muted-foreground')}>{t.title}</div>
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        {t.system} · {t.reportedBy || 'Owner'} · opened {formatDate(t.openedAt.slice(0, 10), 'MMM d')}
                        {t.scheduledFor && t.status === 'Scheduled' && ` · visit ${formatDate(t.scheduledFor, 'EEE, MMM d')}`}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <span className={cn(pill, TICKET_TONE[t.status])}>{t.status}</span>
                        <PriorityBadge priority={t.priority} />
                        <span
                          className={cn(pill, t.inWarranty ? 'bg-div-capri/15 text-[#00776f] dark:text-div-capri' : 'bg-muted text-muted-foreground')}
                        >
                          {t.inWarranty ? 'In warranty' : 'Billable'}
                        </span>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-2">
                      <UserAvatar user={t.assignee} className="size-7 text-[10px]" />
                      {t.status !== 'Resolved' && (
                        <Button size="sm" variant="ghost" onClick={() => setStatus.mutate({ id: t.id, status: 'Resolved' })}>
                          Resolve
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card className="gap-0 overflow-x-auto py-0">
            <div className="border-b px-4 py-3 text-sm font-semibold">Warranty coverage</div>
            {view.warranties.length === 0 ? (
              <p className="px-4 py-6 text-sm text-muted-foreground">No warranties recorded. They start at substantial completion.</p>
            ) : (
              <table className="w-full min-w-[560px] text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2 font-medium">System</th>
                    <th className="px-4 py-2 font-medium">Coverage</th>
                    <th className="px-4 py-2 font-medium">Ends</th>
                    <th className="px-4 py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {view.warranties.map((w) => (
                    <tr key={w.id}>
                      <td className="px-4 py-2.5 font-medium">{w.system}</td>
                      <td className="px-4 py-2.5">
                        {w.coverage}, {w.provider}
                        <div className="text-xs text-muted-foreground">{w.terms}</div>
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">{formatDate(w.end)}</td>
                      <td className="px-4 py-2.5">
                        <span className={cn(pill, WARRANTY_TONE[w.state])}>{w.state === 'Expiring' ? `Ends in ${w.daysLeft} days` : w.state}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </div>
        <div className="grid gap-4">
          <Hypercare view={view} projectId={projectId} />
          <Handoff view={view} projectId={projectId} />
        </div>
      </div>
      <NewTicketDialog key={view.systems.join()} projectId={projectId} systems={view.systems} open={adding} onOpenChange={setAdding} />
    </div>
  )
}
