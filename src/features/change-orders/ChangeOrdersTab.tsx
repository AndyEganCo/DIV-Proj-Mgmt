import { FileText, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { APPROVAL_STEP_LABEL, type ChangeOrderRow } from '@/data/api'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { ChangeOrderStatusBadge, formatPct, formatUsd } from './badges'
import { useChangeOrderLog } from './hooks'
import { NewChangeOrderDialog } from './NewChangeOrderDialog'
import { useProjectId } from '@/features/projects/ProjectRefRoute'

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <Card className="min-w-0 gap-1 px-4 py-3.5">
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      <div className="font-display text-xl font-bold text-div-navy tabular-nums sm:text-2xl dark:text-white">{value}</div>
      {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
    </Card>
  )
}

const FILTERS = [
  { key: 'open', label: 'Open', match: (r: ChangeOrderRow) => !['signed', 'declined', 'void'].includes(r.status) },
  { key: 'signed', label: 'Signed', match: (r: ChangeOrderRow) => r.status === 'signed' },
  { key: 'closed', label: 'Declined and void', match: (r: ChangeOrderRow) => r.status === 'declined' || r.status === 'void' },
  { key: 'all', label: 'All', match: () => true },
] as const

function nextStep(r: ChangeOrderRow): string {
  switch (r.status) {
    case 'requested':
      return 'Needs scope and pricing'
    case 'pricing':
      return `${r.lines.length} ${r.lines.length === 1 ? 'line' : 'lines'} priced`
    case 'review':
      return r.waitingOn.length ? `Waiting on ${r.waitingOn.map((s) => APPROVAL_STEP_LABEL[s].toLowerCase()).join(' and ')}` : 'In review'
    case 'approved':
      return 'Ready to send to the client'
    case 'sent':
      return r.sentAt ? `Sent ${formatDate(r.sentAt.slice(0, 10), 'MMM d')}` : 'With the client'
    case 'signed':
      return r.d365 ? `In D365 as ${r.d365.number}` : 'Signed, not yet in D365'
    case 'declined':
      return r.declineReason ?? 'Declined by the client'
    default:
      return ''
  }
}

/** /projects/:projectId/change-orders. The CO log with contract totals. */
export function ChangeOrdersTab() {
  const projectId = useProjectId()
  const { data: log, isLoading } = useChangeOrderLog(projectId)
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['key']>('open')
  // ?new=1&issue=<id> or ?new=1&rfi=<id> opens the form, started from an issue or RFI
  const [params, setParams] = useSearchParams()
  const [creating, setCreatingState] = useState(params.get('new') === '1')
  const fromIssue = params.get('issue')
  const fromRfi = params.get('rfi')
  const setCreating = (open: boolean) => {
    setCreatingState(open)
    if (!open && (params.has('new') || params.has('issue') || params.has('rfi'))) setParams({}, { replace: true })
  }

  if (isLoading || !log)
    return (
      <div className="grid gap-4">
        <Skeleton className="h-20 rounded-xl" />
        <Skeleton className="h-64 rounded-xl" />
      </div>
    )

  const f = FILTERS.find((x) => x.key === filter)!
  const rows = log.rows.filter(f.match)
  const signedCount = log.rows.filter((r) => r.status === 'signed').length
  const withClient = log.rows.filter((r) => r.status === 'sent').length
  const marginPct = log.approvedTotal ? log.approvedMargin / log.approvedTotal : 0

  return (
    <div className="grid min-w-0 gap-4">
      <div className="grid min-w-0 grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Original contract" value={formatUsd(log.originalContract)} sub={log.project.number} />
        <Stat label="Signed change orders" value={formatUsd(log.approvedTotal)} sub={`${signedCount} signed, ${formatPct(marginPct)} margin`} />
        <Stat label="Revised contract" value={formatUsd(log.revisedContract)} sub={log.unsyncedCount ? `${log.unsyncedCount} signed CO not in D365 yet` : 'Matches D365'} />
        <Stat
          label="Pending"
          value={formatUsd(log.pendingClientTotal + log.inProgressTotal)}
          sub={`${formatUsd(log.pendingClientTotal)} with the client in ${withClient}`}
        />
      </div>

      <Card className="min-w-0 gap-0 py-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
          <div className="flex items-center gap-2">
            <h2 className="font-display text-base font-semibold">Change order log</h2>
            <span className="text-sm text-muted-foreground">{log.rows.length}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div role="tablist" aria-label="Filter change orders" className="flex rounded-lg border p-0.5">
              {FILTERS.map((x) => (
                <button
                  key={x.key}
                  role="tab"
                  aria-selected={filter === x.key}
                  onClick={() => setFilter(x.key)}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-xs font-medium text-muted-foreground',
                    filter === x.key && 'bg-div-blue/10 text-div-blue-deep dark:text-div-blue',
                  )}
                >
                  {x.label} <span className="tabular-nums">{log.rows.filter(x.match).length}</span>
                </button>
              ))}
            </div>
            <Button size="sm" onClick={() => setCreating(true)}>
              <Plus /> New change order
            </Button>
          </div>
        </div>

        {rows.length === 0 ? (
          <p className="px-4 py-10 text-center text-sm text-muted-foreground">No change orders here.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr className="border-b">
                  <th className="px-4 py-2 font-medium">Change order</th>
                  <th className="hidden px-3 py-2 font-medium md:table-cell">Source</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="hidden px-3 py-2 font-medium lg:table-cell">Next</th>
                  <th className="px-3 py-2 text-right font-medium">Sell</th>
                  <th className="hidden px-4 py-2 text-right font-medium sm:table-cell">Margin</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-muted/40">
                    <td className="max-w-72 px-4 py-2.5">
                      <Link to={r.id} className="group block min-w-0">
                        <span className="font-mono text-xs text-muted-foreground">{r.number}</span>
                        <span className="block truncate font-medium group-hover:text-link group-hover:underline">{r.title}</span>
                      </Link>
                    </td>
                    <td className="hidden px-3 py-2.5 text-xs text-muted-foreground md:table-cell">
                      {r.sourceLabel}
                    </td>
                    <td className="px-3 py-2.5">
                      <ChangeOrderStatusBadge status={r.status} />
                    </td>
                    <td className="hidden max-w-64 truncate px-3 py-2.5 text-xs text-muted-foreground lg:table-cell">{nextStep(r)}</td>
                    <td className={cn('px-3 py-2.5 text-right tabular-nums', (r.status === 'declined' || r.status === 'void') && 'text-muted-foreground line-through')}>
                      {r.lines.length ? formatUsd(r.totals.price) : <span className="text-muted-foreground">Not priced</span>}
                    </td>
                    <td className="hidden px-4 py-2.5 text-right text-muted-foreground tabular-nums sm:table-cell">
                      {r.lines.length ? formatPct(r.totals.marginPct) : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2.5 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <FileText className="size-3.5" /> Signed COs feed the status report financial log and the project budget.
          </span>
          <span>
            Total, excluding declined and void:{' '}
            <span className="font-semibold text-foreground tabular-nums">
              {formatUsd(rows.filter((r) => r.status !== 'declined' && r.status !== 'void').reduce((s, r) => s + r.totals.price, 0))}
            </span>
          </span>
        </div>
      </Card>
      {projectId && <NewChangeOrderDialog projectId={projectId} issueId={fromIssue} rfiId={fromRfi} open={creating} onOpenChange={setCreating} />}
    </div>
  )
}
