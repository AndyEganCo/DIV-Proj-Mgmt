import { CalendarRange } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { UserAvatar } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import type { ProjectScheduleView, ScheduleSummary } from '@/data/api'
import type { HealthStatus, ProjectStage } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { Gantt } from './Gantt'
import { useCreateScheduleFromTemplate, useProjectSchedule, useRebaselineSchedule } from './hooks'
import { TaskSheet } from './TaskSheet'
import { slipLabel, ZOOMS, type Zoom } from './timeline'
import { useProjectId } from '@/features/projects/ProjectRefRoute'

const HEALTH_TONE: Record<HealthStatus, string> = {
  'On track': 'bg-div-capri/15 text-[#00776f] dark:text-div-capri',
  'Needs attention': 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange',
  'At risk': 'bg-div-red/15 text-div-red dark:bg-div-red dark:text-white',
}

export function ProjectSchedulePage() {
  const projectId = useProjectId()
  const { data: view, isLoading } = useProjectSchedule(projectId)
  const [params, setParams] = useSearchParams()
  const zoom = (ZOOMS.some((z) => z.value === params.get('zoom')) ? params.get('zoom') : 'month') as Zoom
  const [showBaseline, setShowBaseline] = useState(true)
  const [showCritical, setShowCritical] = useState(true)
  // Until the PM opens or closes a phase, finished phases start closed so the open work is in view
  const [collapsedState, setCollapsed] = useState<Set<ProjectStage> | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const taskId = params.get('task')

  const setParam = (key: string, value: string | null) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p)
        if (value === null) next.delete(key)
        else next.set(key, value)
        return next
      },
      { replace: key === 'zoom' },
    )

  const scrollToToday = () => {
    const el = scrollRef.current
    const line = el?.querySelector<HTMLElement>('[data-today]')
    if (el && line && el.scrollTo) el.scrollTo({ left: Math.max(0, line.offsetLeft - el.clientWidth / 2), behavior: 'smooth' })
  }
  // Open on today, the way PMs read a schedule
  useEffect(() => {
    if (view?.tasks.length) requestAnimationFrame(scrollToToday)
  }, [view?.projectId, zoom, view?.tasks.length])

  if (isLoading) return <Skeleton className="h-96 rounded-xl" />
  if (!view) return <p>Project not found.</p>
  if (!view.tasks.length) return <NoSchedule view={view} />

  const task = view.tasks.find((t) => t.id === taskId) ?? null
  const collapsed = collapsedState ?? new Set(view.phases.filter((p) => p.percentComplete >= 100).map((p) => p.phase))
  const watch = view.tasks.filter((t) => t.status !== 'Complete' && (t.slipDays > 0 || t.status === 'Late')).sort((a, b) => b.slipDays - a.slipDays)

  return (
    <div className="space-y-4" style={{ ['--gantt-label' as string]: 'clamp(9.5rem, 32vw, 18rem)' }}>
      {view.summary && <SummaryStrip summary={view.summary} />}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex rounded-lg border p-0.5" role="group" aria-label="Zoom">
          {ZOOMS.map((z) => (
            <button
              key={z.value}
              type="button"
              aria-pressed={zoom === z.value}
              onClick={() => setParam('zoom', z.value === 'month' ? null : z.value)}
              className={cn(
                'rounded-md px-2.5 py-1 text-xs font-medium text-muted-foreground hover:text-foreground',
                zoom === z.value && 'bg-div-blue/10 text-div-blue-deep dark:text-div-blue',
              )}
            >
              {z.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <Switch id="show-critical" checked={showCritical} onCheckedChange={setShowCritical} />
          <Label htmlFor="show-critical" className="text-xs font-medium">
            Critical path
          </Label>
        </div>
        <div className="flex items-center gap-2">
          <Switch id="show-baseline" checked={showBaseline} onCheckedChange={setShowBaseline} />
          <Label htmlFor="show-baseline" className="text-xs font-medium">
            Baseline
          </Label>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={scrollToToday}>
            Today
          </Button>
          {view.canEdit && <RebaselineButton view={view} />}
        </div>
      </div>

      <Gantt
        view={view}
        zoom={zoom}
        showBaseline={showBaseline}
        showCritical={showCritical}
        collapsed={collapsed}
        onTogglePhase={(phase) =>
          setCollapsed(() => {
            const next = new Set(collapsed)
            if (next.has(phase)) next.delete(phase)
            else next.add(phase)
            return next
          })
        }
        onOpenTask={(id) => setParam('task', id)}
        selectedId={taskId}
        scrollRef={scrollRef}
      />

      <Legend />

      <Card className="gap-0 p-0">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <h2 className="font-display text-base font-semibold">Slipping and late</h2>
          <span className="text-xs text-muted-foreground">{watch.length ? `${watch.length} open` : 'Nothing behind baseline'}</span>
        </div>
        {watch.length ? (
          <ul className="divide-y">
            {watch.map((t) => (
              <li key={t.id}>
                <button type="button" onClick={() => setParam('task', t.id)} className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-muted/60">
                  <span
                    className={cn(
                      'mt-0.5 w-14 shrink-0 rounded-md px-1.5 py-0.5 text-center text-xs font-semibold tabular-nums',
                      t.status === 'Late' ? 'bg-div-red/15 text-div-red' : 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange',
                    )}
                  >
                    {t.status === 'Late' ? 'Late' : slipLabel(t.slipDays)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-2 text-sm font-medium">
                      {t.name}
                      {t.critical && <span className="text-xs font-medium text-div-red">Critical path</span>}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      Finish {formatDate(t.finish)}, baseline {formatDate(t.baselineFinish)}
                    </span>
                    {t.note && <span className="mt-1 block text-sm text-muted-foreground">{t.note}</span>}
                  </span>
                  {t.owner && <UserAvatar user={t.owner} className="size-6 shrink-0 text-[10px]" />}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-4 py-6 text-sm text-muted-foreground">Every open task is on its baseline.</p>
        )}
      </Card>

      <TaskSheet view={view} task={task} onClose={() => setParam('task', null)} />
    </div>
  )
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="min-w-0 rounded-xl border bg-card p-4">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 font-display text-xl font-bold text-div-navy tabular-nums sm:text-2xl dark:text-white">{value}</div>
      {sub && <div className={cn('mt-0.5 truncate text-xs text-muted-foreground', tone)}>{sub}</div>}
    </div>
  )
}

function SummaryStrip({ summary }: { summary: ScheduleSummary }) {
  const slip = summary.finishSlipDays
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Stat
        label="Forecast finish"
        value={formatDate(summary.finish, 'MMM d')}
        sub={slip > 0 ? `${slip} ${slip === 1 ? 'day' : 'days'} behind baseline` : slip < 0 ? `${-slip} days ahead of baseline` : 'On baseline'}
        tone={slip >= 10 ? 'font-semibold text-div-red' : slip > 0 ? 'font-semibold text-[#a35a00] dark:text-div-orange' : undefined}
      />
      <div className="min-w-0 rounded-xl border bg-card p-4">
        <div className="text-xs text-muted-foreground">Schedule health</div>
        <div className="mt-1.5">
          <span className={cn('inline-flex rounded-md px-2 py-0.5 text-sm font-semibold', HEALTH_TONE[summary.health])}>{summary.health}</span>
        </div>
        <div className="mt-1 truncate text-xs text-muted-foreground">{summary.reasons[0] ?? `Baseline finish ${formatDate(summary.baselineFinish, 'MMM d')}`}</div>
      </div>
      <Stat label="Complete" value={`${summary.percentComplete}%`} sub={summary.nextMilestone ? `Next: ${summary.nextMilestone.name}, ${formatDate(summary.nextMilestone.date, 'MMM d')}` : 'All milestones met'} />
      <Stat
        label="Slipping tasks"
        value={String(summary.slipping)}
        sub={`${summary.critical} on the critical path${summary.late ? `, ${summary.late} late` : ''}`}
        tone={summary.late ? 'text-div-red' : undefined}
      />
    </div>
  )
}

function Legend() {
  const item = 'flex items-center gap-1.5'
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted-foreground" aria-label="Legend">
      <span className={item}>
        <span className="h-3 w-6 rounded-[3px] border border-div-blue-deep/50 bg-div-blue/20" /> Forecast
      </span>
      <span className={item}>
        <span className="h-3 w-6 rounded-[3px] border border-div-capri/70 bg-div-capri/45" /> Done
      </span>
      <span className={item}>
        <span className="h-3 w-6 rounded-[3px] border-2 border-div-red" /> Critical path
      </span>
      <span className={item}>
        <span className="h-1 w-6 rounded-full bg-muted-foreground/30" /> Baseline
      </span>
      <span className={item}>
        <span className="size-2.5 rotate-45 rounded-[2px] bg-div-navy dark:bg-div-lavender" /> Milestone
      </span>
      <span className={item}>
        <span className="rounded-md bg-div-orange/15 px-1 text-[10px] font-semibold text-[#a35a00] dark:text-div-orange">+5d</span> Behind baseline
      </span>
    </div>
  )
}

function RebaselineButton({ view }: { view: ProjectScheduleView }) {
  const [open, setOpen] = useState(false)
  const rebaseline = useRebaselineSchedule()
  const slip = view.summary?.finishSlipDays ?? 0
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        Rebaseline
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rebaseline the schedule</DialogTitle>
            <DialogDescription>
              The current forecast becomes the approved plan and every slip resets to zero.
              {slip > 0 && ` The finish moves from ${formatDate(view.summary!.baselineFinish)} to ${formatDate(view.summary!.finish)}.`} Do this after the client agrees to the new dates,
              usually with a CO.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={rebaseline.isPending}
              onClick={() =>
                rebaseline.mutate(view.projectId, {
                  onSuccess: () => {
                    toast.success('Schedule rebaselined.')
                    setOpen(false)
                  },
                  onError: (e) => toast.error((e as Error).message),
                })
              }
            >
              Rebaseline
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

function NoSchedule({ view }: { view: ProjectScheduleView }) {
  const create = useCreateScheduleFromTemplate()
  return (
    <Empty className="rounded-xl border">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <CalendarRange />
        </EmptyMedia>
        <EmptyTitle>No schedule yet</EmptyTitle>
        <EmptyDescription>
          Start from the standard Div schedule: handoff, engineering, procurement, install, commissioning and closeout, placed between the project start, install
          and completion dates.
        </EmptyDescription>
      </EmptyHeader>
      {view.canEdit && (
        <EmptyContent>
          <Button
            disabled={create.isPending}
            onClick={() => create.mutate(view.projectId, { onSuccess: (n) => toast.success(`Schedule built with ${n} tasks.`), onError: (e) => toast.error((e as Error).message) })}
          >
            Build from template
          </Button>
        </EmptyContent>
      )}
    </Empty>
  )
}
