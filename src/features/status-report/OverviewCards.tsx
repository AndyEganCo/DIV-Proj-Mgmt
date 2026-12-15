import { ArrowRight, Mail, Pencil, Phone } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { UserAvatar } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { CLIENT_PHASES, KEY_ROLE_LABEL, milestoneSlipDays, type ProjectStatusView } from '@/data/api'
import type { Milestone } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { useCreateStatusDraft, useProjectStatus, useUpdateMilestone } from './hooks'
import { HealthBadge, MilestoneBadge, money, PaymentBadge } from './parts'
import { projectRefOf } from '@/lib/projectRef'

/**
 * Project overview cards for everything the weekly status report shows, so
 * the project page and the report never disagree.
 */

function Section({ title, action, children, className }: { title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Card className={cn('gap-4', className)}>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="font-display text-base">{title}</CardTitle>
        {action}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  )
}

function ViewLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="flex shrink-0 items-center gap-1 text-xs font-semibold text-link hover:underline">
      {children} <ArrowRight className="size-3" aria-hidden />
    </Link>
  )
}

// ---------- Health and journey ----------

export function ProjectStatusStrip({ projectId }: { projectId: string }) {
  const { data, isLoading } = useProjectStatus(projectId)
  const create = useCreateStatusDraft()
  const navigate = useNavigate()
  if (isLoading) return <Skeleton className="h-40 rounded-xl" />
  if (!data) return null
  const { latest, draft, snapshot } = data
  const base = `/projects/${projectRefOf(projectId)}/status`

  const start = async () => {
    try {
      const r = await create.mutateAsync(projectId)
      navigate(`${base}/${r.id}`)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <Card className="gap-4 p-4 sm:p-5" aria-label="Project health">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-base font-semibold">Project health</h2>
          <p className="text-xs text-muted-foreground">
            {latest ? (
              <>
                From the status report for the week of {formatDate(latest.weekOf, 'MMM d')}.{' '}
                <Link to={`${base}/${latest.id}`} className="font-semibold text-link hover:underline">
                  View report
                </Link>
              </>
            ) : (
              'No status report sent yet.'
            )}
          </p>
        </div>
        {draft ? (
          <Button variant="outline" size="sm" asChild>
            <Link to={`${base}/${draft.id}`}>Continue draft report</Link>
          </Button>
        ) : (
          <Button variant="outline" size="sm" onClick={start} disabled={create.isPending}>
            New status report
          </Button>
        )}
      </div>

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {(['overall', 'schedule', 'budget'] as const).map((k) => (
          <div key={k} className="rounded-lg border px-3 py-2">
            <dt className="text-xs text-muted-foreground">{k === 'overall' ? 'Overall' : k === 'schedule' ? 'Schedule' : 'Budget'}</dt>
            <dd className="mt-1">{latest ? <HealthBadge status={latest.health[k]} /> : <span className="text-sm text-muted-foreground">Not set</span>}</dd>
          </div>
        ))}
        <div className="rounded-lg border px-3 py-2">
          <dt className="text-xs text-muted-foreground">Est. completion</dt>
          <dd className="mt-0.5 text-sm font-semibold">{latest ? formatDate(latest.estCompletion) : 'Not set'}</dd>
        </div>
      </dl>

      {latest?.narrative.summary && <p className="text-sm">{latest.narrative.summary}</p>}

      <div>
        <ol className="grid grid-cols-5 gap-1" aria-label="Client project journey">
          {CLIENT_PHASES.map((p, i) => {
            const current = i === snapshot.phaseIndex
            const done = i < snapshot.phaseIndex
            return (
              <li key={p.name} aria-current={current ? 'step' : undefined} className="min-w-0">
                <div className={cn('h-1.5 rounded-full', done ? 'bg-div-blue-deep' : current ? 'bg-div-blue' : 'bg-muted')} />
                <div className={cn('mt-1.5 hidden truncate text-xs sm:block', current ? 'font-semibold' : 'text-muted-foreground')}>{p.name}</div>
              </li>
            )
          })}
        </ol>
        <p className="mt-2 text-xs text-muted-foreground">
          Client phase: <span className="font-semibold text-foreground">Step {snapshot.phaseIndex + 1}, {CLIENT_PHASES[snapshot.phaseIndex].name}</span>
          {snapshot.phaseEstCompletion && <> · phase ends {formatDate(snapshot.phaseEstCompletion, 'MMM d, yyyy')}</>}
        </p>
      </div>
    </Card>
  )
}

// ---------- Schedule ----------

export function ScheduleCard({ projectId }: { projectId: string }) {
  const { data } = useProjectStatus(projectId)
  const [editing, setEditing] = useState<ProjectStatusView['milestones'][number] | null>(null)
  if (!data) return null
  return (
    <Section title="Schedule" action={<ViewLink to={`/projects/${projectRefOf(projectId)}/schedule`}>Gantt</ViewLink>}>
      <div className="-mx-1 overflow-x-auto">
        <table className="w-full min-w-[34rem] text-left text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b">
              <th className="px-1 py-1.5 font-semibold">Milestone</th>
              <th className="px-1 py-1.5 font-semibold">Start</th>
              <th className="px-1 py-1.5 font-semibold">Target</th>
              <th className="px-1 py-1.5 text-right font-semibold">Done</th>
              <th className="px-1 py-1.5 font-semibold">Status</th>
              <th className="w-8" aria-label="Edit" />
            </tr>
          </thead>
          <tbody>
            {data.milestones.map((m) => (
              <tr key={m.id} className="border-b last:border-0">
                <td className="px-1 py-2 font-medium">{m.name}</td>
                <td className="px-1 py-2 whitespace-nowrap text-muted-foreground">{formatDate(m.start, 'MMM d')}</td>
                <td className="px-1 py-2 whitespace-nowrap text-muted-foreground">
                  {formatDate(m.target, 'MMM d')}
                  {m.percentComplete < 100 && m.baselineTarget && m.target > m.baselineTarget && (
                    <span className="ml-1.5 text-xs font-semibold text-[#a35a00] dark:text-div-orange" title={`Baseline ${formatDate(m.baselineTarget)}`}>
                      +{milestoneSlipDays(m)}d
                    </span>
                  )}
                </td>
                <td className="px-1 py-2 text-right tabular-nums">{m.percentComplete}%</td>
                <td className="px-1 py-2">
                  <MilestoneBadge state={m.state} />
                </td>
                <td className="px-1 py-2">
                  <Button variant="ghost" size="icon" className="size-7" aria-label={`Edit ${m.name}`} onClick={() => setEditing(m)}>
                    <Pencil className="size-3.5" />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && <MilestoneDialog milestone={editing} onClose={() => setEditing(null)} />}
    </Section>
  )
}

function MilestoneDialog({ milestone, onClose }: { milestone: Milestone; onClose: () => void }) {
  const [start, setStart] = useState(milestone.start)
  const [target, setTarget] = useState(milestone.target)
  const [pct, setPct] = useState(String(milestone.percentComplete))
  const update = useUpdateMilestone()
  const save = async () => {
    try {
      await update.mutateAsync({ id: milestone.id, patch: { start, target, percentComplete: Number(pct) || 0 } })
      toast.success('Schedule updated')
      onClose()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{milestone.name}</DialogTitle>
          <DialogDescription>Changes show on the next status report.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1 text-sm">
            <span className="font-medium">Start</span>
            <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Target</span>
            <Input type="date" value={target} onChange={(e) => setTarget(e.target.value)} />
          </label>
          <label className="col-span-2 space-y-1 text-sm">
            <span className="font-medium">Percent done</span>
            <Input type="number" min={0} max={100} step={5} value={pct} onChange={(e) => setPct(e.target.value)} />
          </label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} disabled={update.isPending}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ---------- Client action items ----------

export function ClientActionItemsCard({ projectId }: { projectId: string }) {
  const { data } = useProjectStatus(projectId)
  if (!data) return null
  const items = data.snapshot.actionItems
  return (
    <Section title="Client action items and RFIs" action={<ViewLink to={`/projects/${projectRefOf(projectId)}/rfis`}>RFI log</ViewLink>}>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">No open client visible items.</p>
      ) : (
        <ul className="-my-2 divide-y">
          {items.slice(0, 6).map((a) => (
            <li key={a.issueId}>
              <Link to={a.link ?? `/projects/${projectRefOf(projectId)}/issues/${a.issueId}`} className="-mx-2 flex flex-wrap items-center gap-x-3 gap-y-0.5 rounded-lg px-2 py-2 hover:bg-muted/60">
                <span className="w-14 shrink-0 font-mono text-xs text-muted-foreground">{a.number}</span>
                <span className="min-w-0 flex-1 basis-40 truncate text-sm">{a.title}</span>
                <span className="text-xs text-muted-foreground">{a.assignedTo}</span>
                <span className={cn('w-14 text-right text-xs tabular-nums', a.pastDue ? 'font-semibold text-div-red' : 'text-muted-foreground')}>
                  {a.dueDate ? formatDate(a.dueDate, 'MMM d') : ''}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {items.length > 6 && <p className="mt-2 text-xs text-muted-foreground">{items.length - 6} more on the status report</p>}
    </Section>
  )
}

// ---------- Financials ----------

export function FinancialsCard({ projectId }: { projectId: string }) {
  const { data } = useProjectStatus(projectId)
  const [open, setOpen] = useState(false)
  if (!data) return null
  const f = data.snapshot.financials
  const tiles = [
    { label: 'Contract value', value: f.totals.contract, note: `${money(f.originalContract)} original` },
    { label: 'Invoiced', value: f.totals.invoiced },
    { label: 'Paid', value: f.totals.paid },
    { label: 'Remaining to invoice', value: f.totals.remaining },
  ]
  return (
    <Section
      title="Financial log"
      action={
        <Button variant="ghost" size="sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {open ? 'Hide lines' : `Show ${f.lines.length} lines`}
        </Button>
      }
    >
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.label} className="min-w-0 rounded-lg border px-3 py-2">
            <dt className="text-xs text-muted-foreground">{t.label}</dt>
            <dd className="truncate font-display text-base font-bold tabular-nums">{money(t.value)}</dd>
            {t.note && <dd className="truncate text-[11px] text-muted-foreground">{t.note}</dd>}
          </div>
        ))}
      </dl>
      <p className="mt-2 text-xs text-muted-foreground">
        Contract executed {f.executedDate ? formatDate(f.executedDate) : 'not yet'}. Billing syncs from D365.
      </p>
      {open && (
        <div className="-mx-1 mt-3 overflow-x-auto">
          <table className="w-full min-w-[36rem] text-left text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr className="border-b">
                <th className="px-1 py-1.5 font-semibold">Line item</th>
                <th className="px-1 py-1.5 text-right font-semibold">Value</th>
                <th className="px-1 py-1.5 font-semibold">Contract</th>
                <th className="px-1 py-1.5 text-right font-semibold">Invoiced</th>
                <th className="px-1 py-1.5 font-semibold">Payment</th>
              </tr>
            </thead>
            <tbody>
              {f.lines.map((l) => (
                <tr key={l.label} className="border-b last:border-0">
                  <td className="px-1 py-2">{l.label}</td>
                  <td className="px-1 py-2 text-right tabular-nums">{money(l.value)}</td>
                  <td className={cn('px-1 py-2', l.contractStatus === 'Not issued' && 'text-muted-foreground')}>{l.contractStatus}</td>
                  <td className="px-1 py-2 text-right tabular-nums">{money(l.invoiced)}</td>
                  <td className="px-1 py-2">
                    <PaymentBadge status={l.payment} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  )
}

// ---------- Key people ----------

export function KeyPeopleCard({ projectId }: { projectId: string }) {
  const { data } = useProjectStatus(projectId)
  if (!data) return null
  return (
    <Section title="Key people">
      <ul className="space-y-3">
        {data.snapshot.team.map((t) => (
          <li key={t.role} className="flex items-center gap-3">
            <UserAvatar user={{ name: t.name, avatarColor: '#0762C8' }} className="size-8" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{t.name}</div>
              <div className="truncate text-xs text-muted-foreground">{KEY_ROLE_LABEL[t.role]}</div>
            </div>
            <a href={`mailto:${t.email}`} className="rounded-full p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={`Email ${t.name}`}>
              <Mail className="size-4" />
            </a>
            {t.phone && (
              <a href={`tel:${t.phone.replace(/[^0-9+]/g, '')}`} className="rounded-full p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={`Call ${t.name}, ${t.phone}`}>
                <Phone className="size-4" />
              </a>
            )}
          </li>
        ))}
      </ul>
    </Section>
  )
}
