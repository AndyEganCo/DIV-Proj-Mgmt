import { Download, Plus, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useOutletContext, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { getCurrentUserId, submittalStats, type ProjectSummary, type SubmittalRow } from '@/data/api'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { useExportSubmittalLog, useSubmittals } from './hooks'
import { NewSubmittalDialog } from './NewSubmittalDialog'
import { ActionBadge, BallInCourt, DueText, OrderRiskBadge, Segmented, StatTiles, SubmittalStatusBadge } from './parts'
import { downloadLog } from './xlsx'
import { useProjectId } from '@/features/projects/ProjectRefRoute'

type View = 'open' | 'review' | 'returned' | 'closed' | 'all'

const inView = (s: SubmittalRow, view: View) =>
  view === 'all' ||
  (view === 'open' ? s.status !== 'Closed' : view === 'review' ? s.status === 'Submitted' : view === 'returned' ? s.status === 'Returned' : s.status === 'Closed')

/** /projects/:projectId/submittals: the project submittal log. */
export function SubmittalLogPage() {
  const projectId = useProjectId() ?? ''
  const ctx = useOutletContext<{ project?: ProjectSummary } | undefined>()
  const [params, setParams] = useSearchParams()
  const { data: rows, isLoading } = useSubmittals(projectId)
  const exportLog = useExportSubmittalLog()
  const [creating, setCreating] = useState(false)
  const view = (params.get('view') as View) || 'open'
  const q = params.get('q') ?? ''
  const me = getCurrentUserId()

  const setParam = (key: string, value: string, fallback: string) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p)
        if (value && value !== fallback) next.set(key, value)
        else next.delete(key)
        return next
      },
      { replace: true },
    )

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return (rows ?? []).filter((s) => inView(s, view)).filter((s) => !needle || `${s.number} ${s.title} ${s.specSection} ${s.type} ${s.reviewer?.name}`.toLowerCase().includes(needle))
  }, [rows, view, q])

  if (isLoading || !rows)
    return (
      <div className="grid gap-4" aria-busy>
        <Skeleton className="h-20 rounded-xl" />
        <Skeleton className="h-64 rounded-xl" />
      </div>
    )

  const stats = submittalStats(rows)
  const count = (v: View) => rows.filter((s) => inView(s, v)).length

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold">Submittals</h2>
          <p className="text-sm text-muted-foreground">Product data, shop drawings and samples out for review, and what has to be approved before we order.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={exportLog.isPending}
            onClick={() =>
              exportLog.mutate([projectId], {
                onSuccess: async (log) => {
                  await downloadLog(log)
                  toast.success(`Downloaded ${log.fileName}`)
                },
              })
            }
          >
            <Download /> Export log
          </Button>
          <Button onClick={() => setCreating(true)}>
            <Plus /> New submittal
          </Button>
        </div>
      </div>

      <StatTiles
        stats={[
          { label: 'Open', value: stats.open },
          { label: 'With reviewers', value: stats.inReview },
          { label: 'To resubmit', value: stats.needsResubmittal, tone: stats.needsResubmittal ? 'warn' : undefined },
          { label: 'Holding up orders', value: stats.orderRisk, tone: stats.orderRisk ? 'danger' : undefined },
        ]}
      />

      <div className="flex flex-wrap items-center gap-3">
        <Segmented<View>
          label="Show"
          value={view}
          onChange={(v) => setParam('view', v, 'open')}
          options={[
            { value: 'open', label: 'Open', count: count('open') },
            { value: 'review', label: 'In review', count: count('review') },
            { value: 'returned', label: 'To resubmit', count: count('returned') },
            { value: 'closed', label: 'Closed', count: count('closed') },
            { value: 'all', label: 'All', count: rows.length },
          ]}
        />
        <label className="relative ml-auto w-full sm:w-64">
          <span className="sr-only">Search submittals</span>
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setParam('q', e.target.value, '')} placeholder="Number, title, spec" className="h-9 pl-8" />
        </label>
      </div>

      {visible.length === 0 ? (
        <div className="rounded-xl border border-dashed px-6 py-12 text-center">
          <p className="font-display font-bold">{rows.length ? 'No submittals match' : 'No submittals yet'}</p>
          <p className="mt-1 text-sm text-muted-foreground">{rows.length ? 'Try All, or clear the search.' : 'Start the first package with New submittal.'}</p>
        </div>
      ) : (
        <>
          <div className="hidden overflow-hidden rounded-xl border bg-card md:block">
            <table className="w-full text-sm" aria-label="Submittal log">
              <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-2 font-medium">Submittal</th>
                  <th className="px-2 py-2 font-medium">Title</th>
                  <th className="px-2 py-2 font-medium">Status</th>
                  <th className="px-2 py-2 font-medium">Ball in court</th>
                  <th className="px-2 py-2 font-medium">Review due</th>
                  <th className="px-4 py-2 font-medium">Order by</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {visible.map((s) => (
                  <tr key={s.id} className="align-top hover:bg-muted/40">
                    <td className="px-4 py-2.5 font-mono text-xs whitespace-nowrap text-muted-foreground">
                      {s.number}
                      <span className="block">Rev {s.revision}</span>
                    </td>
                    <td className="max-w-md px-2 py-2.5">
                      <Link to={s.id} className="font-medium hover:text-link hover:underline">
                        {s.title}
                      </Link>
                      <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                        <span>{s.type}</span>
                        {s.specSection && <span>Spec {s.specSection}</span>}
                      </div>
                    </td>
                    <td className="px-2 py-2.5">
                      <div className="flex flex-wrap gap-1">
                        <SubmittalStatusBadge status={s.status} />
                        {s.action && <ActionBadge action={s.action} />}
                      </div>
                    </td>
                    <td className="w-52 max-w-52 px-2 py-2.5">
                      <BallInCourt party={s.ballInCourt} currentUserId={me} stacked />
                    </td>
                    <td className="px-2 py-2.5 whitespace-nowrap">{s.status === 'Submitted' ? <DueText date={s.dueDate} daysPastDue={s.daysPastDue} /> : <span className="text-muted-foreground">{s.returnedAt ? `Returned ${formatDate(s.returnedAt.slice(0, 10), 'MMM d')}` : ''}</span>}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <span className={cn('tabular-nums', !s.orderBy && 'text-muted-foreground')}>{s.orderBy ? formatDate(s.orderBy, 'MMM d') : 'None'}</span>
                      <div className="mt-0.5">
                        <OrderRiskBadge risk={s.orderRisk} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="grid gap-2 md:hidden" aria-label="Submittal log">
            {visible.map((s) => (
              <li key={s.id}>
                <Link to={s.id} className="block rounded-xl border bg-card px-4 py-3 hover:bg-muted/40">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-muted-foreground">
                      {s.number} Rev {s.revision}
                    </span>
                    <SubmittalStatusBadge status={s.status} />
                    {s.action && <ActionBadge action={s.action} />}
                    <OrderRiskBadge risk={s.orderRisk} />
                  </div>
                  <p className="mt-1 text-sm font-medium">{s.title}</p>
                  <div className="mt-1">
                    <BallInCourt party={s.ballInCourt} currentUserId={me} />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}

      <NewSubmittalDialog projectId={projectId} open={creating} onOpenChange={setCreating} sharePointBase={ctx?.project?.sharePointUrl} />
    </div>
  )
}
