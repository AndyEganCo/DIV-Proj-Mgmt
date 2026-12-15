import { CalendarPlus, FileText, Plus, Printer, Send, ListPlus, Trash2, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { CLIENT_PHASES, publishProblems, standardKeyDates, type StatusReportListItem, type StatusReportView } from '@/data/api'
import { HEALTH_STATUSES, type HealthStatus, type ReportMilestone, type StatusHealth, type StatusNarrative } from '@/data/types'
import { featureOn } from '@/app/features'
import { useCanEditProject } from '@/features/issue-form/hooks'
import { ViewOnlyNote } from '@/features/issues/ViewOnlyNote'
import { todayISO } from '@/lib/dates'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { useCreateStatusDraft, useDeleteStatusDraft, useProjectStatus, usePublishStatusReport, useStatusReport, useStatusReports, useStatusSuggestions, useUpdateStatusDraft } from './hooks'
import { HealthBadge } from './parts'
import { StatusReportDocument } from './StatusReportDocument'
import { ClientUpdateButton } from './ClientUpdateDialog'
import { useProjectId } from '@/features/projects/ProjectRefRoute'
import { projectRefOf } from '@/lib/projectRef'

/**
 * /projects/:projectId/status and /status/:reportId. History on the left, the
 * open report on the right: a draft opens in the editor, a published report
 * shows exactly what went out.
 */
export function StatusReportsTab() {
  const { reportId } = useParams()
  const projectId = useProjectId() ?? ''
  const navigate = useNavigate()
  const { data: reports, isLoading } = useStatusReports(projectId)
  const { data: status } = useProjectStatus(projectId)
  const create = useCreateStatusDraft()
  const { data: canEdit = false, isLoading: rightsLoading } = useCanEditProject(projectId)
  const selectedId = reportId ?? status?.draft?.id ?? status?.latest?.id
  const draft = status?.draft
  // The beta has no mock email outbox: publishing saves the report and tells the team in the app
  const sends = featureOn('outbox')

  const startDraft = async () => {
    try {
      const r = await create.mutateAsync(projectId)
      navigate(`/projects/${projectRefOf(projectId)}/status/${r.id}`)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold">Status reports</h2>
          <p className="text-sm text-muted-foreground">
            {featureOn('budget')
              ? "Weekly client report built from this project's schedule, action items and financials."
              : 'Weekly client report. The team and client action items fill in from the project. Print it or save a PDF to send.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {sends && <ClientUpdateButton projectId={projectId} />}
          {rightsLoading || (!canEdit && !draft) ? null : draft ? (
          <Button variant="outline" asChild>
            <Link to={`/projects/${projectRefOf(projectId)}/status/${draft.id}`}>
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

      {!rightsLoading && !canEdit && <ViewOnlyNote />}

      <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
        <History projectId={projectId} reports={reports} loading={isLoading} selectedId={selectedId} />
        <div className="min-w-0">
          {selectedId ? <ReportPane key={selectedId} reportId={selectedId} sends={sends} /> : !isLoading && <EmptyState onStart={canEdit ? startDraft : undefined} />}
        </div>
      </div>
    </div>
  )
}

function EmptyState({ onStart }: { onStart?: () => void }) {
  return (
    <Card className="items-center gap-3 p-8 text-center">
      <FileText className="size-6 text-muted-foreground" aria-hidden />
      <div>
        <div className="font-semibold">No status reports yet</div>
        <p className="text-sm text-muted-foreground">
          {onStart ? 'Start one and the team and client action items fill in from the project.' : 'The project team has not published one yet.'}
        </p>
      </div>
      {onStart && (
        <Button variant="outline" onClick={onStart}>
          <Plus /> New report
        </Button>
      )}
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
                to={`/projects/${projectRefOf(projectId)}/status/${r.id}`}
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

function ReportPane({ reportId, sends }: { reportId: string; sends: boolean }) {
  const { data, isLoading } = useStatusReport(reportId)
  if (isLoading) return <Skeleton className="h-[70vh] rounded-xl" />
  if (!data) return <p className="text-sm text-muted-foreground">Report not found.</p>
  if (data.report.status !== 'draft') return <PublishedReport view={data} />
  return data.canEdit ? <DraftEditor view={data} sends={sends} /> : <DraftPreview view={data} />
}

/** A draft for someone who can only look: the report as it stands */
function DraftPreview({ view }: { view: StatusReportView }) {
  const r = view.report
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">Draft started by {view.createdByName}. It is not published yet.</p>
      <StatusReportDocument weekOf={r.weekOf} health={r.health} estCompletion={r.estCompletion} narrative={r.narrative} snapshot={view.snapshot} footerNote="Draft" />
    </div>
  )
}

function PrintButton({ view }: { view: StatusReportView }) {
  return (
    <Button variant="outline" asChild>
      <Link to={`/projects/${projectRefOf(view.report.projectId)}/status/${view.report.id}/print`}>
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

function DraftEditor({ view, sends }: { view: StatusReportView; sends: boolean }) {
  const r = view.report
  const navigate = useNavigate()
  const [mode, setMode] = useState<'edit' | 'preview'>('edit')
  const [weekOf, setWeekOf] = useState(r.weekOf)
  const [health, setHealth] = useState<StatusHealth>(r.health)
  const [estCompletion, setEstCompletion] = useState(r.estCompletion)
  const [summary, setSummary] = useState(r.narrative.summary)
  const [phase, setPhase] = useState(view.snapshot.phaseIndex)
  // Key dates live on the report when the project has no project schedule (the beta)
  const ownSchedule = !view.projectSchedule
  const [schedule, setSchedule] = useState<ReportMilestone[]>(r.schedule ?? [])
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
  const saveAll = () =>
    update.mutateAsync({ id: r.id, patch: { weekOf, health, estCompletion, narrative, phaseIndex: phase, ...(ownSchedule ? { schedule } : {}) } })
  const saveSchedule = (next: ReportMilestone[]) => {
    setSchedule(next)
    save({ schedule: next })
  }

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

  const problems = publishProblems({ narrative, schedule: ownSchedule ? schedule : undefined })
  const doPublish = async () => {
    if (problems.length) {
      toast.error(problems[0])
      return
    }
    try {
      await saveAll()
      await publish.mutateAsync(r.id)
      if (sends) toast.success('Status report sent', { description: 'Emailed to the project team and the owner rep. It is saved in history.' })
      else toast.success('Status report published', { description: 'The project team gets a notice. Print it or save a PDF to send to the client.' })
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const doDelete = async () => {
    await remove.mutateAsync(r.id)
    navigate(`/projects/${projectRefOf(r.projectId)}/status`)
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
            <Send /> {sends ? 'Publish and send' : 'Publish'}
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
                <SearchSelect id={`sr-${f}`} className="w-full" value={health[f]} onChange={(e) => setHealthField(f, e.target.value as HealthStatus)}>
                  {HEALTH_STATUSES.map((s) => (
                    <SearchSelectOption key={s} value={s}>
                      {s}
                    </SearchSelectOption>
                  ))}
                </SearchSelect>
              </Field>
            ))}
            <Field label="Est. completion" htmlFor="sr-est">
              <Input id="sr-est" type="date" value={estCompletion} onChange={(e) => setEstCompletion(e.target.value)} onBlur={() => estCompletion && save({ estCompletion })} />
            </Field>
            <Field label="Project phase" htmlFor="sr-phase">
              <SearchSelect
                id="sr-phase"
                className="w-full"
                value={String(phase)}
                onChange={(e) => {
                  const next = Number(e.target.value)
                  setPhase(next)
                  save({ phaseIndex: next })
                }}
              >
                {CLIENT_PHASES.map((p, i) => (
                  <SearchSelectOption key={p.name} value={String(i)}>
                    {`${i + 1}. ${p.name}`}
                  </SearchSelectOption>
                ))}
              </SearchSelect>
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

          {ownSchedule && <KeyDates rows={schedule} estCompletion={estCompletion} onChange={saveSchedule} />}

          <p className="border-t pt-4 text-xs text-muted-foreground">
            {ownSchedule
              ? 'The team, client action items and contacts fill in from the project when you publish. Mark an issue Client visible to list it under action items. Switch to Preview to see the whole report.'
              : 'The team, project journey, schedule, action items, financial log and contacts fill in from the project when you publish. Switch to Preview to see the whole report.'}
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

/** Key dates the PM keeps on the report. Each new report starts from the last one's. */
function KeyDates({ rows, estCompletion, onChange }: { rows: ReportMilestone[]; estCompletion: string; onChange: (rows: ReportMilestone[]) => void }) {
  const [draft, setDraft] = useState(rows)
  const set = (i: number, patch: Partial<ReportMilestone>) => setDraft((d) => d.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const commit = (next = draft) => onChange(next)
  const today = todayISO()

  return (
    <section className="min-w-0 space-y-2" aria-label="Key dates">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <div className="text-sm font-medium">Key dates</div>
          <p className="text-xs text-muted-foreground">The schedule on the report. Next week's report starts from these.</p>
        </div>
        <div className="flex flex-wrap gap-1">
          {!draft.length && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                const next = standardKeyDates(today, estCompletion)
                setDraft(next)
                commit(next)
              }}
            >
              <CalendarPlus /> Add standard milestones
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              const next = [...draft, { name: '', start: today, target: today, percentComplete: 0 }]
              setDraft(next)
            }}
          >
            <Plus /> Add date
          </Button>
        </div>
      </div>
      {draft.length === 0 ? (
        <p className="rounded-lg border border-dashed px-3 py-3 text-sm text-muted-foreground">
          No key dates yet. The report leaves out the schedule until you add some.
        </p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {draft.map((r, i) => (
            <li key={i} className="grid grid-cols-2 gap-2 p-2 sm:grid-cols-[minmax(0,1fr)_9.5rem_9.5rem_5rem_auto] sm:items-center">
              <Input
                aria-label={`Milestone ${i + 1} name`}
                className="col-span-2 sm:col-span-1"
                placeholder="Milestone"
                value={r.name}
                onChange={(e) => set(i, { name: e.target.value })}
                onBlur={() => commit()}
              />
              <Input
                aria-label={`Milestone ${i + 1} start`}
                type="date"
                value={r.start}
                onChange={(e) => set(i, { start: e.target.value })}
                onBlur={() => commit()}
              />
              <Input
                aria-label={`Milestone ${i + 1} target`}
                type="date"
                value={r.target}
                onChange={(e) => set(i, { target: e.target.value })}
                onBlur={() => commit()}
              />
              <Input
                aria-label={`Milestone ${i + 1} percent done`}
                type="number"
                inputMode="numeric"
                min={0}
                max={100}
                value={r.percentComplete}
                onChange={(e) => set(i, { percentComplete: Number(e.target.value) })}
                onBlur={() => commit()}
              />
              <Button
                variant="ghost"
                size="icon"
                className="justify-self-end"
                aria-label={`Remove milestone ${i + 1}`}
                onClick={() => {
                  const next = draft.filter((_, j) => j !== i)
                  setDraft(next)
                  commit(next)
                }}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
