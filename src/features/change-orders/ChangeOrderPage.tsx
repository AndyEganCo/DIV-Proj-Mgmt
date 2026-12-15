import { ArrowLeft, Check, Link2, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import {
  APPROVAL_STEP_LABEL,
  CHANGE_ORDER_REASONS,
  CHANGE_ORDER_SOURCE_LABEL,
  DIRECTOR_THRESHOLD,
  EQUIPMENT_MARGIN,
  LABOR_RATES,
  LABOR_ROLES,
  MARGIN_FLOOR,
  priceFromMargin,
  decideChangeOrderStep,
  removeChangeOrderLine,
  reviseChangeOrder,
  saveChangeOrderLine,
  sendChangeOrderToClient,
  submitChangeOrder,
  syncChangeOrderToD365,
  updateChangeOrder,
  voidChangeOrder,
  type ChangeOrderDetail,
} from '@/data/api'
import type { ChangeOrderApprovalStep, ChangeOrderLineKind, ChangeOrderReason, LaborRole } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { ChangeOrderStatusBadge, formatPct, formatUsd, formatUsdCents } from './badges'
import { useChangeOrder, useCoAction } from './hooks'
import { useProjectId } from '@/features/projects/ProjectRefRoute'
import { projectRefOf } from '@/lib/projectRef'

const when = (iso: string | null | undefined) => (iso ? formatDate(iso.slice(0, 10), 'MMM d, yyyy') : '')

// ---------- Progress ----------

const STAGES = ['Requested', 'Pricing', 'Internal review', 'With client', 'Signed', 'In D365'] as const

function stageIndex(co: ChangeOrderDetail): number {
  if (co.d365) return 6
  return { requested: 0, pricing: 1, review: 2, approved: 3, sent: 3, signed: 5, declined: 3, void: -1 }[co.status]
}

function Progress({ co }: { co: ChangeOrderDetail }) {
  const at = stageIndex(co)
  if (at < 0) return null
  return (
    <ol aria-label="Change order progress" className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
      {STAGES.map((s, i) => {
        const done = i < at
        const current = i === at
        const declined = co.status === 'declined' && i === 3
        return (
          <li key={s} aria-current={current ? 'step' : undefined} className="grid gap-1">
            <span className={cn('h-1 rounded-full bg-muted', done && 'bg-div-blue', current && 'bg-div-blue/50', declined && 'bg-div-red')} />
            <span className={cn('text-xs text-muted-foreground', (done || current) && 'font-medium text-foreground')}>{declined ? 'Declined' : s}</span>
          </li>
        )
      })}
    </ol>
  )
}

// ---------- Scope ----------

function ScopeCard({ co }: { co: ChangeOrderDetail }) {
  const editable = co.actions.includes('edit')
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState({ title: co.title, scope: co.scope, reason: co.reason, scheduleDays: String(co.scheduleDays) })
  const save = useCoAction(updateChangeOrder, 'Saved')

  if (editing)
    return (
      <Card className="gap-3 p-4 sm:p-5">
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate([co.id, { ...form, scheduleDays: Number(form.scheduleDays) || 0 }], { onSuccess: () => setEditing(false) })
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="sc-title">Title</Label>
            <Input id="sc-title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="sc-scope">Scope of work</Label>
            <Textarea id="sc-scope" rows={4} value={form.scope} onChange={(e) => setForm({ ...form, scope: e.target.value })} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="sc-reason">Reason</Label>
              <SearchSelect id="sc-reason" className="w-full" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value as ChangeOrderReason })}>
                {CHANGE_ORDER_REASONS.map((r) => (
                  <SearchSelectOption key={r} value={r}>
                    {r}
                  </SearchSelectOption>
                ))}
              </SearchSelect>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="sc-days">Schedule impact, working days</Label>
              <Input id="sc-days" type="number" min={0} value={form.scheduleDays} onChange={(e) => setForm({ ...form, scheduleDays: e.target.value })} />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="outline" size="sm" disabled={save.isPending}>
              Save scope
            </Button>
          </div>
        </form>
      </Card>
    )

  return (
    <Card className="gap-3 p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <h2 className="font-display text-base font-semibold">Scope of work</h2>
        {editable && (
          <Button variant="ghost" size="sm" className="-mt-1 -mr-2" onClick={() => setEditing(true)}>
            Edit
          </Button>
        )}
      </div>
      <p className={cn('text-sm whitespace-pre-line', !co.scope && 'text-muted-foreground')}>{co.scope || 'Not written yet. The client sees this.'}</p>
      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-xs text-muted-foreground">Reason</dt>
          <dd>{co.reason}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Requested from</dt>
          <dd>
            {co.sourceIssue ? (
              <Link to={`/projects/${projectRefOf(co.projectId)}/issues/${co.sourceIssue.id}`} className="text-link hover:underline" title={co.sourceIssue.title}>
                {co.sourceIssue.number}
              </Link>
            ) : co.sourceRfi ? (
              <Link to={co.sourceRfi.link} className="text-link hover:underline" title={co.sourceRfi.subject}>
                {co.sourceRfi.number}
              </Link>
            ) : (
              <>
                {CHANGE_ORDER_SOURCE_LABEL[co.source.kind]}
                {co.source.ref ? `, ${co.source.ref}` : ''}
              </>
            )}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Schedule impact</dt>
          <dd>{co.scheduleDays ? `${co.scheduleDays} working ${co.scheduleDays === 1 ? 'day' : 'days'}` : 'None'}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Requested</dt>
          <dd>
            {when(co.requestedAt)} by {co.requestedByName}
          </dd>
        </div>
      </dl>
    </Card>
  )
}

// ---------- Lines ----------

const KINDS: { key: ChangeOrderLineKind; label: string }[] = [
  { key: 'labor', label: 'Labor' },
  { key: 'equipment', label: 'Equipment' },
  { key: 'other', label: 'Material or other' },
]

function AddLineForm({ coId }: { coId: string }) {
  const [kind, setKind] = useState<ChangeOrderLineKind>('labor')
  const [role, setRole] = useState<LaborRole>('Install tech')
  const [f, setF] = useState({ description: '', manufacturer: '', partNumber: '', qty: '', unitCost: '', unitPrice: '' })
  const save = useCoAction(saveChangeOrderLine, 'Line added')
  const reset = () => setF({ description: '', manufacturer: '', partNumber: '', qty: '', unitCost: '', unitPrice: '' })
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value })
  const cost = Number(f.unitCost) || 0
  const pricePlaceholder = kind === 'labor' ? String(LABOR_RATES[role].price) : cost ? priceFromMargin(cost).toFixed(2) : 'Sell'

  return (
    <form
      aria-label="Add a line"
      className="grid gap-3 border-t bg-muted/30 px-4 py-3"
      onSubmit={(e) => {
        e.preventDefault()
        save.mutate(
          [
            coId,
            {
              kind,
              laborRole: kind === 'labor' ? role : null,
              description: f.description,
              manufacturer: f.manufacturer,
              partNumber: f.partNumber,
              qty: kind === 'other' ? 1 : Number(f.qty),
              unitCost: Number(f.unitCost) || 0,
              unitPrice: Number(f.unitPrice) || 0,
            },
          ],
          { onSuccess: reset },
        )
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" aria-label="Line type" className="flex rounded-lg border bg-background p-0.5">
          {KINDS.map((k) => (
            <button
              key={k.key}
              type="button"
              role="tab"
              aria-selected={kind === k.key}
              onClick={() => setKind(k.key)}
              className={cn('rounded-md px-2.5 py-1 text-xs font-medium text-muted-foreground', kind === k.key && 'bg-div-blue/10 text-div-blue-deep dark:text-div-blue')}
            >
              {k.label}
            </button>
          ))}
        </div>
        <span className="text-xs text-muted-foreground">
          {kind === 'labor' ? 'Standard rates fill in. Override if quoted.' : kind === 'equipment' ? `Sell defaults to a ${Math.round(EQUIPMENT_MARGIN * 100)}% margin.` : 'One lot.'}
        </span>
      </div>
      <div className="grid gap-2 sm:grid-cols-6">
        {kind === 'labor' && (
          <SearchSelect aria-label="Role" className="w-full sm:col-span-2" value={role} onChange={(e) => setRole(e.target.value as LaborRole)}>
            {LABOR_ROLES.map((r) => (
              <SearchSelectOption key={r} value={r}>
                {r}
              </SearchSelectOption>
            ))}
          </SearchSelect>
        )}
        {kind === 'equipment' && (
          <>
            <Input aria-label="Manufacturer" placeholder="Manufacturer" value={f.manufacturer} onChange={set('manufacturer')} />
            <Input aria-label="Part number" placeholder="Part number" value={f.partNumber} onChange={set('partNumber')} />
          </>
        )}
        <Input
          aria-label="Description"
          placeholder={kind === 'labor' ? 'Task' : 'Description'}
          value={f.description}
          onChange={set('description')}
          className={kind === 'other' ? 'sm:col-span-4' : kind === 'labor' ? 'sm:col-span-2' : 'sm:col-span-2'}
        />
        {kind !== 'other' && <Input aria-label={kind === 'labor' ? 'Hours' : 'Quantity'} placeholder={kind === 'labor' ? 'Hours' : 'Qty'} type="number" min={0} step="any" value={f.qty} onChange={set('qty')} />}
        {kind !== 'labor' && <Input aria-label="Unit cost" placeholder="Cost" type="number" min={0} step="any" value={f.unitCost} onChange={set('unitCost')} />}
        <Input aria-label="Unit sell" placeholder={pricePlaceholder} type="number" min={0} step="any" value={f.unitPrice} onChange={set('unitPrice')} />
      </div>
      <div className="flex justify-end">
        <Button type="submit" variant="outline" size="sm" disabled={save.isPending || !f.description.trim()}>
          Add line
        </Button>
      </div>
    </form>
  )
}

function LinesCard({ co }: { co: ChangeOrderDetail }) {
  const editable = co.actions.includes('edit')
  const remove = useCoAction(removeChangeOrderLine)
  const t = co.totals
  return (
    <Card className="gap-0 py-0">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b px-4 py-3">
        <h2 className="font-display text-base font-semibold">Pricing</h2>
        <span className="text-xs text-muted-foreground">Cost and margin stay internal. The client sees sell only.</span>
      </div>
      {co.lines.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-muted-foreground">No lines yet. Add labor, equipment and materials below.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr className="border-b">
                <th className="px-4 py-2 font-medium">Line</th>
                <th className="px-3 py-2 text-right font-medium">Qty</th>
                <th className="hidden px-3 py-2 text-right font-medium sm:table-cell">Unit cost</th>
                <th className="hidden px-3 py-2 text-right font-medium sm:table-cell">Unit sell</th>
                <th className="px-3 py-2 text-right font-medium">Sell</th>
                {editable && <th className="w-10" />}
              </tr>
            </thead>
            <tbody className="divide-y">
              {co.lines.map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-2">
                    <div className="font-medium">{l.kind === 'labor' ? l.laborRole : l.description}</div>
                    <div className="text-xs text-muted-foreground">
                      {l.kind === 'labor' ? l.description : [l.manufacturer, l.partNumber].filter(Boolean).join(' ') || (l.kind === 'other' ? 'Material or other' : '')}
                      {l.irLineId && (
                        <Link
                          to={`/projects/${projectRefOf(co.projectId)}/equipment`}
                          className="ml-2 inline-flex items-center gap-0.5 text-link hover:underline"
                          title="On the D365 Items Required list"
                        >
                          <Link2 className="size-3" /> {co.irLines[l.id] ? `IR line ${co.irLines[l.id]}` : 'IR line'}
                        </Link>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                    {l.qty} {l.unit}
                  </td>
                  <td className="hidden px-3 py-2 text-right text-muted-foreground tabular-nums sm:table-cell">{formatUsdCents(l.unitCost)}</td>
                  <td className="hidden px-3 py-2 text-right tabular-nums sm:table-cell">{formatUsdCents(l.unitPrice)}</td>
                  <td className="px-3 py-2 text-right font-medium tabular-nums">{formatUsdCents(l.qty * l.unitPrice)}</td>
                  {editable && (
                    <td className="pr-2">
                      <Button variant="ghost" size="icon" className="size-8" aria-label={`Remove ${l.description}`} onClick={() => remove.mutate([co.id, l.id])}>
                        <Trash2 className="size-4" />
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {co.lines.length > 0 && (
        <dl className="grid grid-cols-2 gap-3 border-t px-4 py-3 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-xs text-muted-foreground">Labor</dt>
            <dd className="tabular-nums">
              {t.laborHours} hr, {formatUsd(t.laborPrice)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Cost</dt>
            <dd className="tabular-nums">{formatUsd(t.cost)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Margin</dt>
            <dd className={cn('tabular-nums', t.marginPct < MARGIN_FLOOR && 'text-div-red')}>
              {formatUsd(t.margin)}, {formatPct(t.marginPct)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Sell total</dt>
            <dd className="font-display text-lg font-bold text-div-navy tabular-nums dark:text-white">{formatUsd(t.price)}</dd>
          </div>
        </dl>
      )}
      {editable && <AddLineForm coId={co.id} />}
    </Card>
  )
}

// ---------- Side cards ----------

function ApprovalsCard({ co }: { co: ChangeOrderDetail }) {
  const [note, setNote] = useState('')
  const [sendingBack, setSendingBack] = useState<ChangeOrderApprovalStep | null>(null)
  const decide = useCoAction(decideChangeOrderStep, 'Decision recorded')
  const before = co.status === 'requested' || co.status === 'pricing'
  return (
    <Card className="gap-3 p-4">
      <CardHeader className="p-0">
        <CardTitle className="font-display text-sm">Internal approval</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 p-0 text-sm">
        {before && co.round === 0 && (
          <p className="text-xs text-muted-foreground">
            Needs {co.requiredSteps.map((s) => APPROVAL_STEP_LABEL[s].toLowerCase()).join(' and ')}. The director signs off over {formatUsd(DIRECTOR_THRESHOLD)}, or under{' '}
            {formatPct(MARGIN_FLOOR)} margin.
          </p>
        )}
        <ul className="grid gap-2">
          {co.steps.map((s) => (
            <li key={s.step} className="flex items-start gap-2.5">
              <span
                className={cn(
                  'mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border',
                  s.decision === 'approved' && 'border-div-capri bg-div-capri text-white',
                  s.decision === 'rejected' && 'border-div-red bg-div-red/15',
                  !s.decision && co.status === 'review' && 'border-div-orange',
                )}
              >
                {s.decision === 'approved' && <Check className="size-3" />}
              </span>
              <div className="min-w-0">
                <div className="font-medium">{APPROVAL_STEP_LABEL[s.step]}</div>
                <div className="text-xs text-muted-foreground">
                  {s.decision === 'approved' && `${s.byName}, ${when(s.at)}`}
                  {s.decision === 'rejected' && `Sent back by ${s.byName}: ${s.note}`}
                  {!s.decision && (co.status === 'review' ? 'Waiting' : before ? 'After submit' : '')}
                </div>
              </div>
            </li>
          ))}
        </ul>
        {co.canApprove.map((step) => (
          <div key={step} className="grid gap-2 rounded-lg border p-3">
            <div className="text-xs font-medium">Your {APPROVAL_STEP_LABEL[step].toLowerCase()}</div>
            {sendingBack === step && (
              <Textarea aria-label="What needs to change" rows={2} placeholder="What needs to change" value={note} onChange={(e) => setNote(e.target.value)} />
            )}
            <div className="flex flex-wrap gap-2">
              {sendingBack === step ? (
                <>
                  <Button size="sm" variant="outline" disabled={decide.isPending} onClick={() => decide.mutate([co.id, step, 'rejected', note], { onSuccess: () => setSendingBack(null) })}>
                    Send back
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setSendingBack(null)}>
                    Cancel
                  </Button>
                </>
              ) : (
                <>
                  <Button size="sm" disabled={decide.isPending} onClick={() => decide.mutate([co.id, step, 'approved', ''])}>
                    Approve
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setSendingBack(step)}>
                    Send back
                  </Button>
                </>
              )}
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}

function ClientCard({ co }: { co: ChangeOrderDetail }) {
  return (
    <Card className="gap-2 p-4 text-sm">
      <h3 className="font-display text-sm font-semibold">Client</h3>
      <div className="text-muted-foreground">{co.project.clientName}</div>
      {co.status === 'signed' && (
        <p>
          Signed by <span className="font-medium">{co.signatureName}</span> on {when(co.clientDecidedAt)} in the client portal.
        </p>
      )}
      {co.status === 'sent' && (
        <p>
          Sent {when(co.sentAt)}. Waiting on {co.clientNames.join(', ') || 'the client'} to sign in the portal.
        </p>
      )}
      {co.status === 'declined' && (
        <p>
          Declined {when(co.clientDecidedAt)}: <span className="italic">{co.declineReason}</span>
        </p>
      )}
      {!['sent', 'signed', 'declined'].includes(co.status) && (
        <p className="text-muted-foreground">
          {co.clientNames.length ? `${co.clientNames.join(', ')} will sign in the portal once it is sent.` : 'No client contact has portal access yet.'}
        </p>
      )}
      {co.documentId && (
        <Link to={`/projects/${projectRefOf(co.projectId)}/documents/${co.documentId}`} className="text-xs text-link hover:underline">
          CO document in SharePoint
        </Link>
      )}
    </Card>
  )
}

function D365Card({ co }: { co: ChangeOrderDetail }) {
  const equipment = co.lines.filter((l) => l.kind === 'equipment').length
  return (
    <Card className="gap-2 p-4 text-sm">
      <h3 className="font-display text-sm font-semibold">D365</h3>
      {co.d365 ? (
        <p>
          Contract line <span className="font-mono">{co.d365.number}</span>, synced {when(co.d365.syncedAt)}.
          {equipment > 0 && ` ${equipment} equipment ${equipment === 1 ? 'line goes' : 'lines go'} on the Items Required list.`}
        </p>
      ) : (
        <p className="text-muted-foreground">
          {co.status === 'signed'
            ? 'Signed. Sync it to add the contract line and its equipment to Items Required.'
            : 'Synced once the client signs: contract value, plus equipment on Items Required.'}
        </p>
      )}
      <p className="text-xs text-muted-foreground">{co.project.number}</p>
    </Card>
  )
}

function HistoryCard({ co }: { co: ChangeOrderDetail }) {
  return (
    <Card className="gap-2 p-4">
      <h3 className="font-display text-sm font-semibold">History</h3>
      <ol className="grid gap-2.5">
        {co.history.map((h) => (
          <li key={h.id} className="text-sm">
            <div>{h.text}</div>
            <div className="text-xs text-muted-foreground">
              {h.actorName}, {when(h.at)}
            </div>
          </li>
        ))}
      </ol>
    </Card>
  )
}

// ---------- Actions ----------

function Actions({ co }: { co: ChangeOrderDetail }) {
  const [panel, setPanel] = useState<'send' | 'void' | null>(null)
  const [text, setText] = useState('')
  const submit = useCoAction(submitChangeOrder, 'Submitted for approval')
  const send = useCoAction(sendChangeOrderToClient, 'Sent to the client portal')
  const revise = useCoAction(reviseChangeOrder, 'Reopened for pricing')
  const voidIt = useCoAction(voidChangeOrder, 'Change order voided')
  const sync = useCoAction(syncChangeOrderToD365, (n) => `Synced to D365 as ${n}`)
  const a = co.actions
  const close = () => {
    setPanel(null)
    setText('')
  }

  if (panel)
    return (
      <div className="grid w-full gap-2 rounded-lg border p-3 sm:max-w-md">
        <Label htmlFor="co-action-note">{panel === 'send' ? `Note to ${co.clientNames.join(', ') || 'the client'}` : 'Why is it void?'}</Label>
        <Textarea id="co-action-note" rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder={panel === 'send' ? 'Pricing good for 30 days' : 'Owner dropped the request'} />
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={close}>
            Cancel
          </Button>
          {panel === 'send' ? (
            <Button size="sm" disabled={send.isPending} onClick={() => send.mutate([co.id, text], { onSuccess: close })}>
              Send for signature
            </Button>
          ) : (
            <Button size="sm" variant="outline" disabled={voidIt.isPending} onClick={() => voidIt.mutate([co.id, text], { onSuccess: close })}>
              Void change order
            </Button>
          )}
        </div>
      </div>
    )

  return (
    <div className="flex flex-wrap items-center gap-2">
      {a.includes('void') && (
        <Button variant="ghost" size="sm" onClick={() => setPanel('void')}>
          Void
        </Button>
      )}
      {a.includes('revise') && (
        <Button variant="outline" size="sm" disabled={revise.isPending} onClick={() => revise.mutate([co.id])}>
          Reopen for pricing
        </Button>
      )}
      {a.includes('submit') && (
        <Button size="sm" disabled={submit.isPending || co.submitBlockers.length > 0} title={co.submitBlockers[0]} onClick={() => submit.mutate([co.id])}>
          Submit for approval
        </Button>
      )}
      {a.includes('send') && (
        <Button size="sm" onClick={() => setPanel('send')}>
          Send to client
        </Button>
      )}
      {a.includes('sync') && (
        <Button size="sm" disabled={sync.isPending} onClick={() => sync.mutate([co.id])}>
          Sync to D365
        </Button>
      )}
    </div>
  )
}

/** /projects/:projectId/change-orders/:changeOrderId */
export function ChangeOrderPage() {
  const { changeOrderId } = useParams()
  const projectId = useProjectId()
  const { data: co, isLoading } = useChangeOrder(changeOrderId)
  const back = (
    <Link to={`/projects/${projectRefOf(projectId)}/change-orders`} className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-link hover:underline">
      <ArrowLeft className="size-4" /> Change orders
    </Link>
  )

  if (isLoading)
    return (
      <div className="grid gap-4">
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-64 rounded-xl" />
      </div>
    )
  if (!co)
    return (
      <div className="grid gap-4">
        {back}
        <p className="text-sm text-muted-foreground">Change order not found.</p>
      </div>
    )

  return (
    <div className="grid gap-4">
      {back}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm text-muted-foreground">{co.number}</span>
            <ChangeOrderStatusBadge status={co.status} />
          </div>
          <h1 className="mt-1 font-display text-xl font-bold text-div-navy md:text-2xl dark:text-white">{co.title}</h1>
          {co.lines.length > 0 && (
            <div className="mt-0.5 text-sm text-muted-foreground">
              {formatUsd(co.totals.price)} sell, {formatPct(co.totals.marginPct)} margin
            </div>
          )}
        </div>
        <Actions co={co} />
      </div>
      {co.actions.includes('submit') && co.submitBlockers.length > 0 && co.status === 'pricing' && (
        <p className="text-xs text-muted-foreground">Before you submit: {co.submitBlockers.join('. ')}.</p>
      )}
      <Progress co={co} />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid min-w-0 content-start gap-4">
          <ScopeCard key={co.updatedAt} co={co} />
          <LinesCard co={co} />
        </div>
        <div className="grid min-w-0 content-start gap-4">
          <ApprovalsCard co={co} />
          <ClientCard co={co} />
          <D365Card co={co} />
          <HistoryCard co={co} />
        </div>
      </div>
    </div>
  )
}
