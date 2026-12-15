import { ArrowLeft, PenLine } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { decidePortalChangeOrder, type PortalChangeOrder } from '@/data/api'
import { formatDate } from '@/lib/dates'
import { PortalNotFound } from '@/features/portal/PortalProjectPage'
import { formatUsd, formatUsdCents } from './badges'
import { useCoAction, usePortalChangeOrder, usePortalChangeOrders } from './hooks'
import { useProjectId } from '@/features/projects/ProjectRefRoute'
import { projectRefOf } from '@/lib/projectRef'

const when = (iso: string | null) => (iso ? formatDate(iso.slice(0, 10), 'MMM d, yyyy') : '')

const CLIENT_STATUS: Record<PortalChangeOrder['status'], { label: string; cls: string }> = {
  sent: { label: 'Needs your signature', cls: 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange' },
  signed: { label: 'Signed', cls: 'bg-div-capri/15 text-[#00776f] dark:text-div-capri' },
  declined: { label: 'Declined', cls: 'bg-muted text-muted-foreground' },
}

export function PortalCoBadge({ status }: { status: PortalChangeOrder['status'] }) {
  const s = CLIENT_STATUS[status]
  return <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap ${s.cls}`}>{s.label}</span>
}

/** Portal project page card: change orders sent to the client, waiting ones first. */
export function PortalChangeOrdersCard({ projectId }: { projectId: string }) {
  const { data: cos = [] } = usePortalChangeOrders(projectId)
  if (!cos.length) return null
  const signedTotal = cos.filter((c) => c.status === 'signed').reduce((s, c) => s + c.total, 0)
  return (
    <Card className="gap-3 p-4 sm:p-5">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-display text-base font-semibold">Change orders</h2>
        <span className="text-xs text-muted-foreground">{formatUsd(signedTotal)} signed</span>
      </div>
      <ul className="grid divide-y">
        {cos.map((c) => (
          <li key={c.id}>
            <Link to={`/portal/projects/${projectRefOf(projectId)}/change-orders/${c.id}`} className="group flex items-center gap-3 py-2.5">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs text-muted-foreground">{c.number}</span>
                  <PortalCoBadge status={c.status} />
                </div>
                <div className="truncate text-sm font-medium group-hover:text-link group-hover:underline">{c.title}</div>
              </div>
              <div className="text-sm font-semibold tabular-nums">{formatUsd(c.total)}</div>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  )
}

function DecisionCard({ co }: { co: PortalChangeOrder }) {
  const [mode, setMode] = useState<'sign' | 'decline'>('sign')
  const [name, setName] = useState('')
  const [agree, setAgree] = useState(false)
  const [reason, setReason] = useState('')
  const decide = useCoAction(decidePortalChangeOrder, mode === 'sign' ? 'Signed. Your team has been told.' : 'Sent back to your team')

  if (co.status === 'signed')
    return (
      <Card className="gap-1 p-4 sm:p-5">
        <h2 className="font-display text-base font-semibold">Signed</h2>
        <p className="text-sm">
          Signed by <span className="font-medium">{co.signatureName}</span> on {when(co.decidedAt)}. Your team adds it to the contract.
        </p>
      </Card>
    )
  if (co.status === 'declined')
    return (
      <Card className="gap-1 p-4 sm:p-5">
        <h2 className="font-display text-base font-semibold">Declined</h2>
        <p className="text-sm text-muted-foreground">
          {when(co.decidedAt)}: {co.declineReason}
        </p>
      </Card>
    )

  return (
    <Card className="gap-3 border-div-orange/40 p-4 sm:p-5">
      <h2 className="font-display text-base font-semibold">Your decision</h2>
      <div role="tablist" aria-label="Decision" className="flex w-fit rounded-lg border p-0.5">
        {(['sign', 'decline'] as const).map((m) => (
          <button
            key={m}
            role="tab"
            aria-selected={mode === m}
            onClick={() => setMode(m)}
            className={`rounded-md px-3 py-1 text-xs font-medium ${mode === m ? 'bg-div-blue/10 text-div-blue-deep dark:text-div-blue' : 'text-muted-foreground'}`}
          >
            {m === 'sign' ? 'Approve and sign' : 'Decline'}
          </button>
        ))}
      </div>
      {mode === 'sign' ? (
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            decide.mutate([co.id, { decision: 'approved', signatureName: name }])
          }}
        >
          <label className="flex items-start gap-2.5 text-sm">
            <Checkbox checked={agree} onCheckedChange={(v) => setAgree(v === true)} aria-label="I approve this change" className="mt-0.5" />
            <span>
              I approve this change of {formatUsd(co.total)}
              {co.scheduleDays ? ` and ${co.scheduleDays} added working ${co.scheduleDays === 1 ? 'day' : 'days'}` : ''}, and authorize Diversified to proceed.
            </span>
          </label>
          <div className="grid gap-1.5">
            <Label htmlFor="sig">Type your full name to sign</Label>
            <Input id="sig" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" className="font-display text-base italic" />
          </div>
          <Button type="submit" disabled={!agree || name.trim().length < 3 || decide.isPending} className="w-full sm:w-fit">
            <PenLine /> Sign change order
          </Button>
        </form>
      ) : (
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            decide.mutate([co.id, { decision: 'declined', reason }])
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="decline">What should the team change?</Label>
            <Textarea id="decline" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <Button type="submit" variant="outline" disabled={!reason.trim() || decide.isPending} className="w-full sm:w-fit">
            Decline change order
          </Button>
        </form>
      )}
    </Card>
  )
}

/** /portal/projects/:projectId/change-orders/:changeOrderId. Sell prices only. */
export function PortalChangeOrderPage() {
  const { changeOrderId = '' } = useParams()
  const projectId = useProjectId() ?? ''
  const { data: co, isLoading } = usePortalChangeOrder(changeOrderId)

  if (isLoading) return <Skeleton className="h-96 rounded-xl" />
  if (!co) return <PortalNotFound what="Change order" backTo={`/portal/projects/${projectRefOf(projectId)}`} />

  return (
    <div className="grid gap-4">
      <Link to={`/portal/projects/${projectRefOf(projectId)}`} className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-link hover:underline">
        <ArrowLeft className="size-4" /> Back to the project
      </Link>
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-sm text-muted-foreground">{co.number}</span>
          <PortalCoBadge status={co.status} />
        </div>
        <h1 className="mt-1 font-display text-xl font-bold text-div-navy md:text-2xl dark:text-white">{co.title}</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Sent {when(co.sentAt)}
          {co.sentByName ? ` by ${co.sentByName}` : ''}
        </p>
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid min-w-0 content-start gap-4">
          <Card className="gap-2 p-4 sm:p-5">
            <h2 className="font-display text-base font-semibold">Scope of work</h2>
            <p className="text-sm whitespace-pre-line">{co.scope}</p>
            <dl className="grid grid-cols-2 gap-3 pt-1 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">Reason</dt>
                <dd>{co.reason}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Schedule impact</dt>
                <dd>{co.scheduleDays ? `${co.scheduleDays} working ${co.scheduleDays === 1 ? 'day' : 'days'}` : 'None'}</dd>
              </div>
            </dl>
          </Card>
          <Card className="gap-0 py-0">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr className="border-b">
                  <th className="px-4 py-2 font-medium">Item</th>
                  <th className="px-3 py-2 text-right font-medium">Qty</th>
                  <th className="px-4 py-2 text-right font-medium">Price</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {co.lines.map((l) => (
                  <tr key={l.id}>
                    <td className="px-4 py-2">{l.description}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                      {l.qty} {l.unit}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums">{formatUsdCents(l.extPrice)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t">
                  <td className="px-4 py-3 font-medium" colSpan={2}>
                    Change order total
                  </td>
                  <td className="px-4 py-3 text-right font-display text-lg font-bold text-div-navy tabular-nums dark:text-white">{formatUsd(co.total)}</td>
                </tr>
              </tfoot>
            </table>
          </Card>
        </div>
        <div className="grid min-w-0 content-start gap-4">
          <DecisionCard co={co} />
        </div>
      </div>
    </div>
  )
}
