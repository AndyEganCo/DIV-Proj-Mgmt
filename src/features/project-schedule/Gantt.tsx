import { ChevronDown, ChevronRight } from 'lucide-react'
import { useMemo } from 'react'
import type { ProjectScheduleView, SchedulePhaseRow, ScheduleTaskRow } from '@/data/api'
import type { ProjectStage } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { barLeft, barWidth, buildScale, minorTicks, monthTicks, PHASE_ROW_PX, ROW_PX, slipLabel, type Scale, type Zoom } from './timeline'

type Row = { kind: 'phase'; phase: SchedulePhaseRow } | { kind: 'task'; task: ScheduleTaskRow }

interface GanttProps {
  view: ProjectScheduleView
  zoom: Zoom
  showBaseline: boolean
  showCritical: boolean
  collapsed: Set<ProjectStage>
  onTogglePhase: (phase: ProjectStage) => void
  onOpenTask: (id: string) => void
  selectedId: string | null
  scrollRef: React.Ref<HTMLDivElement>
}

const HEADER_PX = 44

/**
 * The project Gantt: phases with their tasks, forecast bars over the baseline,
 * finish to start links, a today line, and the critical path in red.
 * One scroll container; the task column sticks to the left.
 */
export function Gantt({ view, zoom, showBaseline, showCritical, collapsed, onTogglePhase, onOpenTask, selectedId, scrollRef }: GanttProps) {
  const scale = useMemo(
    () =>
      buildScale(
        view.tasks.flatMap((t) => [t.start, t.finish, t.baselineStart, t.baselineFinish]),
        zoom,
        view.today,
      ),
    [view, zoom],
  )
  const rows: Row[] = useMemo(
    () =>
      view.phases.flatMap((phase) => [
        { kind: 'phase' as const, phase },
        ...(collapsed.has(phase.phase) ? [] : view.tasks.filter((t) => t.phase === phase.phase).map((task) => ({ kind: 'task' as const, task }))),
      ]),
    [view, collapsed],
  )
  // Vertical center of each visible task row, for the dependency lines
  const { centers, height } = useMemo(() => {
    const centers = new Map<string, number>()
    let y = 0
    for (const r of rows) {
      if (r.kind === 'phase') y += PHASE_ROW_PX
      else {
        centers.set(r.task.id, y + ROW_PX / 2)
        y += ROW_PX
      }
    }
    return { centers, height: y }
  }, [rows])
  const months = monthTicks(scale)
  const minor = minorTicks(scale, zoom)
  const todayX = scale.x(view.today) + scale.dayPx / 2
  const weekPx = 7 * scale.dayPx
  const gridBg = {
    backgroundImage: `linear-gradient(to right, var(--border) 1px, transparent 1px)`,
    backgroundSize: `${zoom === 'quarter' ? weekPx * 4 : weekPx}px 100%`,
    backgroundPosition: `${scale.x(minor[0]?.date ?? scale.start)}px 0`,
  }

  return (
    <div ref={scrollRef} className="relative max-h-[70vh] overflow-auto rounded-xl border bg-card" role="region" aria-label="Project Gantt">
      <div className="relative" style={{ width: `calc(var(--gantt-label) + ${scale.width}px)` }}>
        {/* Header */}
        <div className="sticky top-0 z-20 flex border-b bg-card" style={{ height: HEADER_PX }}>
          <div className="sticky left-0 z-10 flex w-[var(--gantt-label)] shrink-0 items-end border-r bg-card px-3 pb-1.5 text-xs font-medium text-muted-foreground">
            Task
          </div>
          <div className="relative shrink-0" style={{ width: scale.width }}>
            {months.map((m) => (
              <div key={m.date} className="absolute top-0 border-l pl-1.5 pt-1 text-xs font-semibold whitespace-nowrap text-foreground" style={{ left: m.x, height: minor.length ? 22 : HEADER_PX }}>
                {m.label}
              </div>
            ))}
            {minor.map((t) => (
              <div
                key={t.date}
                className={cn('absolute bottom-1 text-[10px] text-muted-foreground tabular-nums', t.date === view.today && 'font-bold text-div-blue-deep dark:text-div-blue')}
                style={{ left: t.x, width: zoom === 'week' ? scale.dayPx : undefined, textAlign: zoom === 'week' ? 'center' : undefined, paddingLeft: zoom === 'week' ? 0 : 4 }}
              >
                {t.label}
              </div>
            ))}
          </div>
        </div>

        {/* Body */}
        <div className="relative">
          {rows.map((r) =>
            r.kind === 'phase' ? (
              <PhaseRow
                key={r.phase.phase}
                phase={r.phase}
                scale={scale}
                gridBg={gridBg}
                collapsed={collapsed.has(r.phase.phase)}
                showBaseline={showBaseline}
                onToggle={() => onTogglePhase(r.phase.phase)}
              />
            ) : (
              <TaskRow
                key={r.task.id}
                task={r.task}
                scale={scale}
                gridBg={gridBg}
                showBaseline={showBaseline}
                showCritical={showCritical}
                selected={selectedId === r.task.id}
                onOpen={() => onOpenTask(r.task.id)}
              />
            ),
          )}

          {/* Links and the today line sit over the timeline, under the label column */}
          <svg
            className="pointer-events-none absolute top-0"
            style={{ left: 'var(--gantt-label)', width: scale.width, height }}
            width={scale.width}
            height={height}
            aria-hidden
          >
            <defs>
              <marker id="gantt-arrow" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M0,0 L6,3 L0,6 z" className="fill-muted-foreground/60" />
              </marker>
              <marker id="gantt-arrow-critical" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M0,0 L6,3 L0,6 z" className="fill-div-red" />
              </marker>
            </defs>
            {view.tasks.map((t) =>
              t.dependsOn.map((predId) => {
                const pred = view.tasks.find((p) => p.id === predId)
                const y1 = centers.get(predId)
                const y2 = centers.get(t.id)
                if (!pred || y1 === undefined || y2 === undefined) return null
                const x1 = pred.kind === 'milestone' ? scale.x(pred.finish) + scale.dayPx / 2 + 6 : barLeft(scale, pred.start) + barWidth(scale, pred.start, pred.finish)
                const x2 = t.kind === 'milestone' ? scale.x(t.start) + scale.dayPx / 2 - 6 : barLeft(scale, t.start)
                const critical = showCritical && pred.critical && t.critical
                const elbow = Math.max(x1 + 4, Math.min(x2 - 4, x1 + 8))
                const d = x2 - 4 >= x1 ? `M${x1},${y1} H${elbow} V${y2} H${x2 - 1}` : `M${x1},${y1} h4 V${y2 - ROW_PX / 2 + 3} H${x2 - 6} V${y2} H${x2 - 1}`
                return (
                  <path
                    key={`${predId}-${t.id}`}
                    d={d}
                    fill="none"
                    strokeWidth={critical ? 1.5 : 1}
                    className={critical ? 'stroke-div-red' : 'stroke-muted-foreground/45'}
                    markerEnd={`url(#${critical ? 'gantt-arrow-critical' : 'gantt-arrow'})`}
                  />
                )
              }),
            )}
          </svg>
          <div
            data-today
            className="pointer-events-none absolute top-0 bottom-0 w-px bg-div-blue"
            style={{ left: `calc(var(--gantt-label) + ${todayX}px)` }}
            aria-hidden
          />
        </div>
      </div>
    </div>
  )
}

function PhaseRow({
  phase,
  scale,
  gridBg,
  collapsed,
  showBaseline,
  onToggle,
}: {
  phase: SchedulePhaseRow
  scale: Scale
  gridBg: React.CSSProperties
  collapsed: boolean
  showBaseline: boolean
  onToggle: () => void
}) {
  const left = barLeft(scale, phase.start)
  const width = barWidth(scale, phase.start, phase.finish)
  return (
    <div className="flex border-b bg-muted/40" style={{ height: PHASE_ROW_PX }}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={!collapsed}
        className="sticky left-0 z-10 flex w-[var(--gantt-label)] shrink-0 items-center gap-1.5 border-r bg-muted px-2 text-left text-xs font-semibold text-foreground"
      >
        {collapsed ? <ChevronRight className="size-3.5 shrink-0" /> : <ChevronDown className="size-3.5 shrink-0" />}
        <span className="truncate font-display">{phase.label}</span>
        <span className="ml-auto pl-1 font-normal text-muted-foreground tabular-nums">{phase.percentComplete}%</span>
      </button>
      <div className="relative shrink-0" style={{ width: scale.width, ...gridBg }}>
        {showBaseline && (
          <div
            className="absolute bottom-1.5 h-1 rounded-full bg-muted-foreground/25"
            style={{ left: barLeft(scale, phase.baselineStart), width: barWidth(scale, phase.baselineStart, phase.baselineFinish) }}
          />
        )}
        <div className="absolute top-2.5 h-2 rounded-[2px] bg-div-navy dark:bg-div-lavender" style={{ left, width }} title={`${phase.label}: ${formatDate(phase.start)} to ${formatDate(phase.finish)}`}>
          <span className="absolute -bottom-1 left-0 h-1.5 w-1 bg-inherit" />
          <span className="absolute right-0 -bottom-1 h-1.5 w-1 bg-inherit" />
        </div>
        {phase.slipDays > 0 && <SlipFlag days={phase.slipDays} style={{ left: left + width + 6, top: 7 }} />}
      </div>
    </div>
  )
}

function TaskRow({
  task,
  scale,
  gridBg,
  showBaseline,
  showCritical,
  selected,
  onOpen,
}: {
  task: ScheduleTaskRow
  scale: Scale
  gridBg: React.CSSProperties
  showBaseline: boolean
  showCritical: boolean
  selected: boolean
  onOpen: () => void
}) {
  const critical = showCritical && task.critical
  const done = task.status === 'Complete'
  const late = task.status === 'Late'
  const left = barLeft(scale, task.start)
  const width = barWidth(scale, task.start, task.finish)
  const end = task.kind === 'milestone' ? scale.x(task.finish) + scale.dayPx / 2 + 10 : left + width + 6
  const label = `${task.name}, ${task.kind === 'milestone' ? formatDate(task.finish) : `${formatDate(task.start)} to ${formatDate(task.finish)}`}, ${task.status}${task.slipDays > 0 ? `, ${task.slipDays} days behind baseline` : ''}${task.critical ? ', critical path' : ''}`
  return (
    <div className={cn('group flex border-b last:border-b-0', selected && 'bg-div-blue/5')} style={{ height: ROW_PX }}>
      <button
        type="button"
        onClick={onOpen}
        className={cn(
          'sticky left-0 z-10 flex w-[var(--gantt-label)] shrink-0 items-center gap-2 border-r bg-card py-1 pr-2 pl-7 text-left text-sm group-hover:bg-muted',
          selected && 'bg-muted',
        )}
        aria-label={`Open ${task.name}`}
      >
        <span className={cn('min-w-0 flex-1 truncate', critical && 'font-medium text-div-red')}>{task.name}</span>
        <span className="hidden shrink-0 text-xs text-muted-foreground tabular-nums md:inline">{formatDate(task.finish, 'MMM d')}</span>
      </button>
      <div className="relative shrink-0" style={{ width: scale.width, ...gridBg }}>
        {showBaseline && task.kind === 'task' && (
          <div
            className="absolute bottom-1 h-1 rounded-full bg-muted-foreground/30"
            style={{ left: barLeft(scale, task.baselineStart), width: barWidth(scale, task.baselineStart, task.baselineFinish) }}
            title={`Baseline ${formatDate(task.baselineStart)} to ${formatDate(task.baselineFinish)}`}
          />
        )}
        {showBaseline && task.kind === 'milestone' && task.baselineFinish !== task.finish && (
          <div
            className="absolute top-1/2 size-2.5 -translate-y-1/2 rotate-45 border border-muted-foreground/50"
            style={{ left: scale.x(task.baselineFinish) + scale.dayPx / 2 - 5 }}
            title={`Baseline ${formatDate(task.baselineFinish)}`}
          />
        )}
        {task.kind === 'milestone' ? (
          <button
            type="button"
            onClick={onOpen}
            aria-label={label}
            title={label}
            className={cn(
              'absolute top-1/2 size-3.5 -translate-y-1/2 rotate-45 rounded-[2px] border-2',
              done ? 'border-div-capri bg-div-capri' : late ? 'border-div-red bg-div-red' : 'border-div-navy bg-div-navy dark:border-div-lavender dark:bg-div-lavender',
              critical && !late && 'border-div-red',
            )}
            style={{ left: scale.x(task.finish) + scale.dayPx / 2 - 7 }}
          />
        ) : (
          <button
            type="button"
            onClick={onOpen}
            aria-label={label}
            title={label}
            className={cn(
              'absolute top-2 h-4 overflow-hidden rounded-[3px] border',
              done
                ? 'border-div-capri/70 bg-div-capri/45'
                : late
                  ? 'border-div-red bg-div-red/20'
                  : 'border-div-blue-deep/50 bg-div-blue/20 dark:border-div-blue/60',
              critical && 'border-2 border-div-red',
            )}
            style={{ left, width }}
          >
            {!done && task.percentComplete > 0 && (
              <span className={cn('absolute inset-y-0 left-0', late ? 'bg-div-red/60' : 'bg-div-blue-deep dark:bg-div-blue')} style={{ width: `${task.percentComplete}%` }} />
            )}
          </button>
        )}
        {task.slipDays > 0 && task.status !== 'Complete' && <SlipFlag days={task.slipDays} style={{ left: end, top: 9 }} />}
      </div>
    </div>
  )
}

function SlipFlag({ days, style }: { days: number; style: React.CSSProperties }) {
  return (
    <span
      className="absolute rounded-md bg-div-orange/15 px-1 text-[10px] leading-4 font-semibold whitespace-nowrap text-[#a35a00] dark:text-div-orange"
      style={style}
      title={`${days} days behind baseline`}
    >
      {slipLabel(days)}
    </span>
  )
}

