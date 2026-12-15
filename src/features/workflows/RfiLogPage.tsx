import { Download, Paperclip, Plus, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useOutletContext, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { getCurrentUserId, isRfiOpen, rfiStats, type ProjectSummary, type RfiRow } from '@/data/api'
import { formatDate } from '@/lib/dates'
import { useCanEditProject } from '@/features/issue-form/hooks'
import { ViewOnlyNote } from '@/features/issues/ViewOnlyNote'
import { useExportRfiLog, useRfis } from './hooks'
import { NewRfiDialog } from './NewRfiDialog'
import { BallInCourt, DueText, RfiStatusBadge, Segmented, StatTiles } from './parts'
import { downloadLog } from './xlsx'
import { useProjectId } from '@/features/projects/ProjectRefRoute'

type View = 'open' | 'draft' | 'closed' | 'all'
type Court = 'any' | 'div' | 'outside'

const inView = (r: RfiRow, view: View) =>
  view === 'all' || (view === 'open' ? isRfiOpen(r.status) : view === 'draft' ? r.status === 'Draft' : r.status === 'Closed' || r.status === 'Void')

/** /projects/:projectId/rfis: the project RFI log. */
export function RfiLogPage() {
  const projectId = useProjectId() ?? ''
  const ctx = useOutletContext<{ project?: ProjectSummary } | undefined>()
  const [params, setParams] = useSearchParams()
  const { data: rows, isLoading } = useRfis(projectId)
  const exportLog = useExportRfiLog()
  const { data: canEdit = true } = useCanEditProject(projectId)
  const [creating, setCreating] = useState(false)
  const view = (params.get('view') as View) || 'open'
  const court = (params.get('court') as Court) || 'any'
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
    return (rows ?? [])
      .filter((r) => inView(r, view))
      .filter((r) => court === 'any' || (court === 'div' ? r.ballInCourt?.internal : r.ballInCourt && !r.ballInCourt.internal))
      .filter((r) => !needle || `${r.number} ${r.subject} ${r.specSection} ${r.drawingRef} ${r.assignedTo?.name} ${r.assignedTo?.company}`.toLowerCase().includes(needle))
  }, [rows, view, court, q])

  if (isLoading || !rows)
    return (
      <div className="grid gap-4" aria-busy>
        <Skeleton className="h-20 rounded-xl" />
        <Skeleton className="h-64 rounded-xl" />
      </div>
    )

  const stats = rfiStats(rows)
  const count = (v: View) => rows.filter((r) => inView(r, v)).length

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold">RFIs</h2>
          <p className="text-sm text-muted-foreground">Questions to the architect, engineers, GC and owner, and who has the ball.</p>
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
          {canEdit && (
            <Button onClick={() => setCreating(true)}>
              <Plus /> New RFI
            </Button>
          )}
        </div>
      </div>

      {!canEdit && <ViewOnlyNote />}

      <StatTiles
        stats={[
          { label: 'Open', value: stats.open },
          { label: 'Ball in our court', value: stats.inDivCourt },
          { label: 'Past due', value: stats.pastDue, tone: stats.pastDue ? 'danger' : undefined },
          { label: 'Average days to answer', value: stats.avgDaysToAnswer ?? 'None yet' },
        ]}
      />

      <div className="flex flex-wrap items-center gap-3">
        <Segmented<View>
          label="Show"
          value={view}
          onChange={(v) => setParam('view', v, 'open')}
          options={[
            { value: 'open', label: 'Open', count: count('open') },
            { value: 'draft', label: 'Drafts', count: count('draft') },
            { value: 'closed', label: 'Closed', count: count('closed') },
            { value: 'all', label: 'All', count: rows.length },
          ]}
        />
        <Segmented<Court>
          label="Ball in court"
          value={court}
          onChange={(v) => setParam('court', v, 'any')}
          options={[
            { value: 'any', label: 'Anyone' },
            { value: 'div', label: 'Diversified' },
            { value: 'outside', label: 'Outside' },
          ]}
        />
        <label className="relative ml-auto w-full sm:w-64">
          <span className="sr-only">Search RFIs</span>
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setParam('q', e.target.value, '')} placeholder="Number, subject, spec, sheet" className="h-9 pl-8" />
        </label>
      </div>

      {visible.length === 0 ? (
        <div className="rounded-xl border border-dashed px-6 py-12 text-center">
          <p className="font-display font-bold">{rows.length ? 'No RFIs match' : 'No RFIs yet'}</p>
          <p className="mt-1 text-sm text-muted-foreground">{rows.length ? 'Try All, or clear the search.' : canEdit ? 'Log the first question for the design team with New RFI.' : 'The project team logs questions for the design team here.'}</p>
        </div>
      ) : (
        <>
          <div className="hidden overflow-hidden rounded-xl border bg-card md:block">
            <table className="w-full text-sm" aria-label="RFI log">
              <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-2 font-medium">RFI</th>
                  <th className="px-2 py-2 font-medium">Subject</th>
                  <th className="px-2 py-2 font-medium">Status</th>
                  <th className="px-2 py-2 font-medium">Ball in court</th>
                  <th className="px-2 py-2 font-medium">Sent</th>
                  <th className="px-2 py-2 font-medium">Due</th>
                  <th className="px-4 py-2 text-right font-medium">Days open</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {visible.map((r) => (
                  <tr key={r.id} className="align-top hover:bg-muted/40">
                    <td className="px-4 py-2.5 font-mono text-xs whitespace-nowrap text-muted-foreground">{r.number}</td>
                    <td className="max-w-md px-2 py-2.5">
                      <Link to={r.id} className="font-medium hover:text-link hover:underline">
                        {r.subject}
                      </Link>
                      <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                        {r.specSection && <span>Spec {r.specSection}</span>}
                        {r.drawingRef && <span>{r.drawingRef}</span>}
                        {r.costImpact !== 'None' && <span>Cost {r.costImpact === 'Yes' ? 'impact' : 'TBD'}</span>}
                        {r.attachmentCount > 0 && (
                          <span className="inline-flex items-center gap-0.5">
                            <Paperclip className="size-3" /> {r.attachmentCount}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-2 py-2.5">
                      <RfiStatusBadge status={r.status} />
                    </td>
                    <td className="w-52 max-w-52 px-2 py-2.5">
                      <BallInCourt party={r.ballInCourt} currentUserId={me} stacked />
                    </td>
                    <td className="px-2 py-2.5 whitespace-nowrap text-muted-foreground tabular-nums">{r.sentAt ? formatDate(r.sentAt.slice(0, 10), 'MMM d') : 'Not sent'}</td>
                    <td className="px-2 py-2.5 whitespace-nowrap">{r.status === 'Open' ? <DueText date={r.dueDate} daysPastDue={r.daysPastDue} /> : <span className="text-muted-foreground">{r.answeredAt ? `Answered ${formatDate(r.answeredAt.slice(0, 10), 'MMM d')}` : ''}</span>}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{r.daysOpen ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="grid gap-2 md:hidden" aria-label="RFI log">
            {visible.map((r) => (
              <li key={r.id}>
                <Link to={r.id} className="block rounded-xl border bg-card px-4 py-3 hover:bg-muted/40">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-muted-foreground">{r.number}</span>
                    <RfiStatusBadge status={r.status} />
                    <span className="ml-auto text-xs">{r.status === 'Open' && <DueText date={r.dueDate} daysPastDue={r.daysPastDue} />}</span>
                  </div>
                  <p className="mt-1 text-sm font-medium">{r.subject}</p>
                  <div className="mt-1">
                    <BallInCourt party={r.ballInCourt} currentUserId={me} />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}

      {canEdit && <NewRfiDialog projectId={projectId} open={creating} onOpenChange={setCreating} sharePointBase={ctx?.project?.sharePointUrl} />}
    </div>
  )
}
