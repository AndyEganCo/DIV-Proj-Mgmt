import { FileText, Plus, Printer, Send, ListPlus, Trash2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { publishProblems, type StatusReportListItem, type StatusReportView } from '@/data/api'
import { HEALTH_STATUSES, type HealthStatus, type StatusHealth, type StatusNarrative } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { useCreateStatusDraft, useDeleteStatusDraft, useProjectStatus, usePublishStatusReport, useStatusReport, useStatusReports, useStatusSuggestions, useUpdateStatusDraft } from './hooks'
import { HealthBadge } from './parts'
import { StatusReportDocument } from './StatusReportDocument'
import { ClientUpdateButton } from './ClientUpdateDialog'

/**
 * /projects/:projectId/status and /status/:reportId. History on the left, the
 * open report on the right: a draft opens in the editor, a published report
 * shows exactly what went out.
 */
export function StatusReportsTab() {
  const { projectId = '', reportId } = useParams()
  const navigate = useNavigate()
  const { data: reports, isLoading } = useStatusReports(projectId)
  const { data: status } = useProjectStatus(projectId)
  const create = useCreateStatusDraft()
  const selectedId = reportId ?? status?.draft?.id ?? status?.latest?.id
  const draft = status?.draft

  const startDraft = async () => {
    try {
      const r = await create.mutateAsync(projectId)
      navigate(`/projects/${projectId}/status/${r.id}`)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold">Status reports</h2>
          <p className="text-sm text-muted-foreground">Weekly client report built from this project's schedule, action items and financials.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ClientUpdateButton projectId={projectId} />
          {draft ? (
          <Button variant="outline" asChild>
            <Link to={`/projects/${projectId}/status/${draft.id}`}>
              <FileText /> Open draft
            </Link>
          </Button>
        ) : (
          <Button onClick={startDraft} disabled={create.isPending}>
            <Plus /> New report
          </Button>
          )}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
        <History projectId={projectId} reports={reports} loading={isLoading} selectedId={selectedId} />
        <div className="min-w-0">{selectedId ? <ReportPane key={selectedId} reportId={selectedId} /> : !isLoading && <EmptyState onStart={startDraft} />}</div>
      </div>
    </div>
  )
}

function EmptyState({ onStart }: { onStart: () => void }) {
  return (
    <Card className="items-center gap-3 p-8 text-center">
      <FileText className="size-6 text-muted-foreground" aria-hidden />
      <div>
        <div className="font-semibold">No status reports yet</div>
        <p className="text-sm text-muted-foreground">Start one and the schedule, action items and financials fill in from the project.</p>
      </div>
      <Button variant="outline" onClick={onStart}>
        <Plus /> New report
      </Button>
    </Card>
  )
}

function History({ projectId, reports, loading, selectedId }: { projectId: string; reports?: StatusReportListItem[]; loading: boolean; selectedId?: string }) {
  return (
    <Card className="gap-0 self-start p-0">
      <div className="border-b px-4 py-3 text-sm font-semibold">History</div>
      {loading ? (
        <div className="space-y-2 p-4">
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
        </div>
      ) : !reports?.length ? (
        <p className="p-4 text-sm text-muted-foreground">No reports yet.</p>
      ) : (
        <ul className="divide-y" aria-label="Report history">
          {reports.map((r) => (
            <li key={r.id}>
              <Link
                to={`/projects/${projectId}/status/${r.id}`}
                aria-current={r.id === selectedId ? 'page' : undefined}
                className={cn('block px-4 py-3 hover:bg-muted/60', r.id === selectedId && 'bg-muted')}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium">Week of {formatDate(r.weekOf, 'MMM d')}</span>
                  {r.status === 'draft' ? (
                    <span className="rounded-md bg-secondary px-2 py-0.5 text-xs font-semibold text-secondary-foreground">Draft</span>
                  ) : (
                    <HealthBadge status={r.health.overall} />
                  )}
                </div>
                <div className="mt-0.5 truncate text-xs text-muted-foreground">
                  {r.status === 'draft' ? `Started by ${r.createdByName}` : `Sent ${formatDate(r.publishedAt?.slice(0, 10), 'MMM d')} by ${r.publishedByName}`}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

function ReportPane({ reportId }: { reportId: string }) {
  const { data, isLoading } = useStatusReport(reportId)
  if (isLoading) return <Skeleton className="h-[70vh] rounded-xl" />
  if (!data) return <p className="text-sm text-muted-foreground">Report not found.</p>
  return data.report.status === 'draft' ? <DraftEditor view={data} /> : <PublishedReport view={data} />
}

function PrintButton({ view }: { view: StatusReportView }) {
  return (
    <Button variant="outline" asChild>
      <Link to={`/projects/${view.report.projectId}/status/${view.report.id}/print`}>
        <Printer /> Print or PDF
      </Link>
    </Button>
  )
}

function PublishedReport({ view }: { view: StatusReportView }) {
  const r = view.report
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          Sent {formatDate(r.publishedAt?.slice(0, 10))} by {view.publishedByName}. Published reports keep the data they were sent with.
        </p>
        <PrintButton view={view} />
      </div>
      <StatusReportDocument
        weekOf={r.weekOf}
        health={r.health}
        estCompletion={r.estCompletion}
        narrative={r.narrative}
        snapshot={view.snapshot}
        footerNote={`Sent ${formatDate(r.publishedAt?.slice(0, 10))} by ${view.publishedByName}`}
      />
    </div>
  )
}

// ---------- Draft editor ----------

type ListKey = Exclude<keyof StatusNarrative, 'summary'>
const LISTS: { key: ListKey; label: string; hint: string }[] = [
  { key: 'completed', label: 'Completed this period', hint: 'One item per line.' },
  { key: 'lookingAhead', label: 'Looking ahead, next two weeks', hint: 'One item per line.' },
  { key: 'risks', label: 'Challenges and risks', hint: 'Leave empty if there are none.' },
  { key: 'needFromClient', label: 'What we need from you', hint: 'Decisions, approvals or information from the client.' },
]

const toText = (items: string[]) => items.join('\n')
const toList = (text: string) => text.split('\n')

function DraftEditor({ view }: { view: StatusReportView }) {
  const r = view.report
  const navigate = useNavigate()
  const [mode, setMode] = useState<'edit' | 'preview'>('edit')
  const [weekOf, setWeekOf] = useState(r.weekOf)
  const [health, setHealth] = useState<StatusHealth>(r.health)
  const [estCompletion, setEstCompletion] = useState(r.estCompletion)
  const [summary, setSummary] = useState(r.narrative.summary)
  const [lists, setLists] = useState<Record<ListKey, string>>({
    completed: toText(r.narrative.completed),
    lookingAhead: toText(r.narrative.lookingAhead),
    risks: toText(r.narrative.risks),
    needFromClient: toText(r.narrative.needFromClient),
  })
  const update = useUpdateStatusDraft()
  const publish = usePublishStatusReport()
  const remove = useDeleteStatusDraft()
  const suggest = useStatusSuggestions()

  const narrative: StatusNarrative = {
    summary,
    completed: toList(lists.completed),
    lookingAhead: toList(lists.lookingAhead),
    risks: toList(lists.risks),
    needFromClient: toList(lists.needFromClient),
  }
  const save = (patch: Parameters<typeof update.mutate>[0]['patch']) => update.mutate({ id: r.id, patch })
  const saveAll = () => update.mutateAsync({ id: r.id, patch: { weekOf, health, estCompletion, narrative } })

  const setHealthField = (field: keyof StatusHealth, value: HealthStatus) => {
    const next = { ...health, [field]: value }
    setHealth(next)
    save({ health: next })
  }

  const fill = async (key: ListKey) => {
    const s = await suggest.mutateAsync(r.projectId)
    const items = s[key]
    if (!items.length) {
      toast('Nothing in the project data for this section yet.')
      return
    }
    const merged = [...new Set([...toList(lists[key]).filter((x) => x.trim()), ...items])]
    setLists((l) => ({ ...l, [key]: toText(merged) }))
    save({ narrative: { [key]: merged } })
  }

  const problems = publishProblems({ narrative })
  const doPublish = async () => {
    if (problems.length) {
      toast.error(problems[0])
      return
    }
    try {
      await saveAll()
      await publish.mutateAsync(r.id)
      toast.success('Status report sent', { description: 'Emailed to the project team and the owner rep. It is saved in history.' })
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const doDelete = async () => {
    await remove.mutateAsync(r.id)
    navigate(`/projects/${r.projectId}/status`)
    toast('Draft deleted')
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg border p-0.5" role="tablist" aria-label="Editor view">
          {(['edit', 'preview'] as const).map((m) => (
            <button
              key={m}
              role="tab"
              aria-selected={mode === m}
              onClick={async () => {
                if (m === 'preview') await saveAll()
                setMode(m)
              }}
              className={cn('rounded-md px-3 py-1 text-sm font-medium', mode === m ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:text-foreground')}
            >
              {m === 'edit' ? 'Edit' : 'Preview'}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={doDelete} disabled={remove.isPending}>
            <Trash2 /> Delete draft
          </Button>
          <PrintButton view={view} />
          <Button onClick={doPublish} disabled={publish.isPending}>
            <Send /> Publish and send
          </Button>
        </div>
      </div>

      {mode === 'preview' ? (
        <StatusReportDocument weekOf={weekOf} health={health} estCompletion={estCompletion} narrative={narrative} snapshot={view.snapshot} footerNote="Draft" />
      ) : (
        <Card className="gap-5 p-4 sm:p-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Week of" htmlFor="sr-week">
              <Input id="sr-week" type="date" value={weekOf} onChange={(e) => setWeekOf(e.target.value)} onBlur={() => weekOf && save({ weekOf })} />
            </Field>
            {(['overall', 'schedule', 'budget'] as const).map((f) => (
              <Field key={f} label={f === 'overall' ? 'Overall status' : f === 'schedule' ? 'Schedule' : 'Budget'} htmlFor={`sr-${f}`}>
                <NativeSelect id={`sr-${f}`} className="w-full" value={health[f]} onChange={(e) => setHealthField(f, e.target.value as HealthStatus)}>
                  {HEALTH_STATUSES.map((s) => (
                    <NativeSelectOption key={s} value={s}>
                      {s}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
            ))}
            <Field label="Est. completion" htmlFor="sr-est">
              <Input id="sr-est" type="date" value={estCompletion} onChange={(e) => setEstCompletion(e.target.value)} onBlur={() => estCompletion && save({ estCompletion })} />
            </Field>
          </div>

          <Field label="Status summary" htmlFor="sr-summary" hint="Two or three sentences the client reads first.">
            <Textarea id="sr-summary" rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} onBlur={() => save({ narrative: { summary } })} />
          </Field>

          {LISTS.map((l) => (
            <Field
              key={l.key}
              label={l.label}
              htmlFor={`sr-${l.key}`}
              hint={l.hint}
              action={
                <Button variant="ghost" size="sm" onClick={() => fill(l.key)} disabled={suggest.isPending}>
                  <ListPlus /> Fill from project
                </Button>
              }
            >
              <Textarea
                id={`sr-${l.key}`}
                rows={4}
                value={lists[l.key]}
                onChange={(e) => setLists((x) => ({ ...x, [l.key]: e.target.value }))}
                onBlur={() => save({ narrative: { [l.key]: toList(lists[l.key]) } })}
              />
            </Field>
          ))}

          <p className="border-t pt-4 text-xs text-muted-foreground">
            The team, project journey, schedule, action items, financial log and contacts fill in from the project when you publish. Switch to Preview to
            see the whole report.
          </p>
        </Card>
      )}
    </div>
  )
}

function Field({ label, htmlFor, hint, action, children }: { label: string; htmlFor: string; hint?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex items-end justify-between gap-2">
        <Label htmlFor={htmlFor}>{label}</Label>
        {action}
      </div>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

