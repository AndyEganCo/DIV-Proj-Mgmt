import { AlertTriangle, ChevronDown, CopyPlus, ExternalLink, Plus } from 'lucide-react'
import { Fragment } from 'react'
import { Link } from 'react-router'
import { SearchSelect } from '@/components/SearchSelect'
import { UserAvatar } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { durationDays, endAfterWorkdays, type AssignmentPatch, type ScheduledAssignment, type Utilization } from '@/data/api'
import type { ISODate, Sprint, TimeOff, User } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { WORK_TYPE_COLOR } from './layout'
import { canOpenProject, EditCell, UtilPill } from './parts'
import { projectRefOf } from '@/lib/projectRef'

/**
 * The text view of one sprint, like the Smartsheet: teams as collapsible
 * groups, one row per task, every cell editable in place.
 */

export interface TableGroup {
  id: string
  title: string
  people: User[]
  tasks: ScheduledAssignment[]
  timeOff: (TimeOff & { userId: string })[]
  util?: Utilization
}

const ISO = /^\d{4}-\d{2}-\d{2}$/

function statusFor(pct: number): AssignmentPatch['status'] {
  return pct >= 100 ? 'Complete' : pct > 0 ? 'In Progress' : 'Planned'
}

/** Weighted by duration, the way the Smartsheet rolls up a parent row. */
export function rollupPercent(tasks: Pick<ScheduledAssignment, 'start' | 'end' | 'percentComplete'>[]) {
  const total = tasks.reduce((s, t) => s + durationDays(t), 0)
  if (!total) return 0
  return Math.round(tasks.reduce((s, t) => s + durationDays(t) * t.percentComplete, 0) / total)
}

export function ScheduleTable({
  sprint,
  groups,
  holidays,
  collapsed,
  onToggleGroup,
  flags,
  selected,
  onSelectChange,
  onOpen,
  onPatch,
  onAdd,
  onCopyForward,
  canEdit = () => true,
  meId,
}: {
  sprint: Sprint
  groups: TableGroup[]
  holidays: TimeOff[]
  collapsed: Set<string>
  onToggleGroup: (id: string) => void
  /** Conflict text by assignment id */
  flags: Map<string, string>
  selected: Set<string>
  onSelectChange: (next: Set<string>) => void
  onOpen: (id: string) => void
  onPatch: (a: ScheduledAssignment, patch: AssignmentPatch) => void
  onAdd: (groupId: string) => void
  onCopyForward: (ids: string[]) => void
  /** Managers edit tasks for these people. Other rows are read only. */
  canEdit?: (userId: string) => boolean
  /** The signed in person can update progress on their own tasks */
  meId?: string
}) {
  const sprintDays = durationDays(sprint)
  const toggle = (id: string, on: boolean) => {
    const next = new Set(selected)
    if (on) next.add(id)
    else next.delete(id)
    onSelectChange(next)
  }
  const th = 'px-2 py-2 text-left text-xs font-semibold text-muted-foreground whitespace-nowrap'
  const td = 'px-1 py-1 align-middle'

  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <table className="w-full min-w-[980px] border-collapse text-sm" aria-label={`Sprint ${sprint.number} bookings`}>
        <thead className="sticky top-0 z-10 bg-card">
          <tr className="border-b">
            <th className="w-9 px-2">
              <span className="sr-only">Select</span>
            </th>
            <th className={cn(th, 'w-20 text-right')}>% Complete</th>
            <th className={th}>Booking name</th>
            <th className={cn(th, 'w-16')}>Duration</th>
            <th className={cn(th, 'w-32')}>Start</th>
            <th className={cn(th, 'w-32')}>Finish</th>
            <th className={cn(th, 'w-48')}>Assigned to</th>
            <th className={cn(th, 'w-20')}>Project</th>
            <th className="w-20 px-2">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr className="border-b bg-div-navy/[0.03] dark:bg-white/[0.03]">
            <td />
            <td className="px-2 py-2 text-right font-display font-bold tabular-nums">{rollupPercent(groups.flatMap((g) => g.tasks))}%</td>
            <td className="px-2 py-2 font-display font-bold">Sprint {sprint.number}</td>
            <td className="px-2 py-2 tabular-nums">{sprintDays}d</td>
            <td className="px-2 py-2 tabular-nums">{formatDate(sprint.start, 'MM/dd/yy')}</td>
            <td className="px-2 py-2 tabular-nums">{formatDate(sprint.end, 'MM/dd/yy')}</td>
            <td colSpan={3} />
          </tr>
          {holidays.map((h) => (
            <tr key={h.id} className="border-b text-muted-foreground">
              <td />
              <td />
              <td className="px-2 py-1.5 pl-6 italic">
                {h.holidaySet === 'IN' ? 'GCC paid holiday' : 'Paid holiday'}, {h.label}
              </td>
              <td className="px-2 py-1.5 tabular-nums">{durationDays(h)}d</td>
              <td className="px-2 py-1.5 tabular-nums">{formatDate(h.start, 'MM/dd/yy')}</td>
              <td className="px-2 py-1.5 tabular-nums">{formatDate(h.end, 'MM/dd/yy')}</td>
              <td colSpan={3} className="px-2 py-1.5 text-xs">
                {h.holidaySet === 'IN' ? 'GCC India team' : 'US teams'}
              </td>
            </tr>
          ))}
          {groups.map((g) => {
            const isCollapsed = collapsed.has(g.id)
            const ids = g.tasks.filter((t) => canEdit(t.userId)).map((t) => t.id)
            const canAdd = g.people.some((p) => canEdit(p.id))
            const allOn = ids.length > 0 && ids.every((id) => selected.has(id))
            // Tasks and PTO rows, ordered by person then date like the sheet
            const rows = [
              ...g.tasks.map((t) => ({ kind: 'task' as const, key: t.id, userId: t.userId, start: t.start, task: t })),
              ...g.timeOff.map((t) => ({ kind: 'off' as const, key: t.id, userId: t.userId, start: t.start, off: t })),
            ].sort((a, b) => {
              const pa = g.people.findIndex((p) => p.id === a.userId)
              const pb = g.people.findIndex((p) => p.id === b.userId)
              return pa - pb || a.start.localeCompare(b.start)
            })
            return (
              <Fragment key={g.id}>
                <tr className="border-b bg-muted/50">
                  <td className="px-2">
                    <Checkbox
                      aria-label={`Select all ${g.title} bookings`}
                      checked={allOn}
                      disabled={!ids.length}
                      onCheckedChange={(v) => {
                        const next = new Set(selected)
                        ids.forEach((id) => (v ? next.add(id) : next.delete(id)))
                        onSelectChange(next)
                      }}
                    />
                  </td>
                  <td className="px-2 py-1.5 text-right font-semibold tabular-nums">{g.tasks.length ? `${rollupPercent(g.tasks)}%` : ''}</td>
                  <td className="px-1 py-1.5">
                    <button
                      type="button"
                      onClick={() => onToggleGroup(g.id)}
                      aria-expanded={!isCollapsed}
                      className="flex items-center gap-1.5 rounded-md px-1 font-display font-bold text-div-navy dark:text-white"
                    >
                      <ChevronDown className={cn('size-4 text-muted-foreground transition-transform', isCollapsed && '-rotate-90')} />
                      {g.title}
                    </button>
                  </td>
                  <td className="px-2 tabular-nums">{sprintDays}d</td>
                  <td className="px-2 tabular-nums">{formatDate(sprint.start, 'MM/dd/yy')}</td>
                  <td className="px-2 tabular-nums">{formatDate(sprint.end, 'MM/dd/yy')}</td>
                  <td className="px-2">
                    <span className="flex items-center gap-2 text-xs text-muted-foreground">
                      <UtilPill util={g.util} showOpen /> {g.people.length} people
                    </span>
                  </td>
                  <td colSpan={2} className="px-2 text-right">
                    {canAdd && (
                      <Button size="sm" variant="ghost" className="h-7" onClick={() => onAdd(g.id)} aria-label={`Add booking to ${g.title}`}>
                        <Plus /> Add
                      </Button>
                    )}
                  </td>
                </tr>
                {!isCollapsed &&
                  rows.map((r) => {
                    if (r.kind === 'off') {
                      const person = g.people.find((p) => p.id === r.userId)
                      return (
                        <tr key={r.key} className="border-b text-muted-foreground">
                          <td />
                          <td />
                          <td className="px-2 py-1.5 pl-8 italic">
                            {r.off.label} {person ? `, ${person.name.split(' ')[0]}` : ''}
                          </td>
                          <td className="px-2 tabular-nums">{durationDays(r.off)}d</td>
                          <td className="px-2 tabular-nums">{formatDate(r.off.start, 'MM/dd/yy')}</td>
                          <td className="px-2 tabular-nums">{formatDate(r.off.end, 'MM/dd/yy')}</td>
                          <td className="px-2">
                            {person && (
                              <span className="flex items-center gap-2">
                                <UserAvatar user={person} className="size-6 text-[10px]" />
                                <span className="truncate">{person.name}</span>
                              </span>
                            )}
                          </td>
                          <td colSpan={2} />
                        </tr>
                      )
                    }
                    const t = r.task
                    const flag = flags.get(t.id)
                    const editable = canEdit(t.userId)
                    const progress = editable || t.userId === meId
                    return (
                      <tr key={r.key} className={cn('border-b hover:bg-muted/30', selected.has(t.id) && 'bg-div-blue/5')} data-testid="task-row">
                        <td className="px-2">
                          {editable && (
                            <Checkbox aria-label={`Select ${t.title}`} checked={selected.has(t.id)} onCheckedChange={(v) => toggle(t.id, !!v)} />
                          )}
                        </td>
                        <td className={td}>
                          {!progress ? (
                            <span className="block px-1 text-right tabular-nums">{t.percentComplete}%</span>
                          ) : (
                            <EditCell
                              label={`Percent complete for ${t.title}`}
                              type="number"
                              min={0}
                              max={100}
                              value={String(t.percentComplete)}
                              suffix="%"
                              className="ml-auto w-16 [&_input]:text-right"
                              validate={(v) => Number(v) >= 0 && Number(v) <= 100}
                              onCommit={(v) => {
                                const pct = Math.round(Number(v))
                                onPatch(t, { percentComplete: pct, status: statusFor(pct) })
                              }}
                            />
                          )}
                        </td>
                        <td className={cn(td, 'pl-4')}>
                          <span className="flex items-center gap-1.5">
                            <span
                              className="size-2 shrink-0 rounded-full"
                              style={{ backgroundColor: WORK_TYPE_COLOR[t.workType] }}
                              title={t.workType}
                            />
                            {editable ? (
                              <EditCell
                                label={`Booking name for ${t.title}`}
                                value={t.title}
                                onCommit={(v) => onPatch(t, { title: v })}
                                className="flex-1"
                              />
                            ) : (
                              <span className="flex-1 truncate px-1">{t.title}</span>
                            )}
                            {flag && (
                              <span title={flag} aria-label={flag} className="shrink-0 text-div-red">
                                <AlertTriangle className="size-4" />
                              </span>
                            )}
                          </span>
                        </td>
                        <td className={td}>
                          {editable ? (
                            <EditCell
                              label={`Duration in working days for ${t.title}`}
                              type="number"
                              min={1}
                              max={60}
                              value={String(durationDays(t))}
                              suffix="d"
                              className="w-14"
                              validate={(v) => Number(v) >= 1 && Number(v) <= 60}
                              onCommit={(v) => onPatch(t, { end: endAfterWorkdays(t.start, Number(v)) })}
                            />
                          ) : (
                            <span className="px-1 tabular-nums">{`${durationDays(t)}d`}</span>
                          )}
                        </td>
                        <td className={td}>
                          {editable ? (
                            <EditCell
                              label={`Start for ${t.title}`}
                              type="date"
                              value={t.start}
                              validate={(v) => ISO.test(v)}
                              onCommit={(v) => onPatch(t, { start: v, end: endAfterWorkdays(v, durationDays(t)) })}
                            />
                          ) : (
                            <span className="px-1 tabular-nums">{formatDate(t.start, 'MM/dd/yy')}</span>
                          )}
                        </td>
                        <td className={td}>
                          {editable ? (
                            <EditCell
                              label={`Finish for ${t.title}`}
                              type="date"
                              value={t.end}
                              min={t.start}
                              validate={(v) => ISO.test(v) && v >= t.start}
                              onCommit={(v) => onPatch(t, { end: v as ISODate })}
                            />
                          ) : (
                            <span className="px-1 tabular-nums">{formatDate(t.end, 'MM/dd/yy')}</span>
                          )}
                        </td>
                        <td className={td}>
                          <span className="flex items-center gap-1.5">
                            <UserAvatar user={g.people.find((p) => p.id === t.userId)} className="size-6 text-[10px]" />
                            {!editable ? (
                              <span className="truncate">{g.people.find((p) => p.id === t.userId)?.name}</span>
                            ) : (
                              <SearchSelect
                                aria-label={`Assigned to for ${t.title}`}
                                value={t.userId}
                                onValueChange={(v) => onPatch(t, { userId: v })}
                                size="sm"
                                className="h-7 min-w-0 flex-1 border-transparent bg-transparent px-1 shadow-none hover:border-border data-[size=sm]:h-7 dark:bg-transparent"
                              >
                                {g.people
                                  .filter((p) => p.id === t.userId || canEdit(p.id))
                                  .map((p) => (
                                    <option key={p.id} value={p.id}>
                                      {p.name}
                                    </option>
                                  ))}
                              </SearchSelect>
                            )}
                          </span>
                        </td>
                        <td className="px-2">
                          {t.project && !canOpenProject(t.project) ? (
                            <span title={t.project.name} className="inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap">
                              <span className="size-2 rounded-full" style={{ backgroundColor: t.project.color }} />
                              {t.project.code}
                            </span>
                          ) : t.project ? (
                            <Link
                              to={`/projects/${projectRefOf(t.project.id)}`}
                              title={t.project.name}
                              className="inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap text-div-blue-deep hover:underline dark:text-div-blue"
                            >
                              <span className="size-2 rounded-full" style={{ backgroundColor: t.project.color }} />
                              {t.project.code}
                            </Link>
                          ) : (
                            <span className="text-xs text-muted-foreground">Internal</span>
                          )}
                        </td>
                        <td className="px-1 text-right whitespace-nowrap">
                          {editable && (
                            <Button
                              size="icon"
                              variant="ghost"
                              className="size-7"
                              aria-label={`Copy ${t.title} to next sprint`}
                              title="Copy to next sprint"
                              onClick={() => onCopyForward([t.id])}
                            >
                              <CopyPlus />
                            </Button>
                          )}
                          <Button
                            size="icon"
                            variant="ghost"
                            className="size-7"
                            aria-label={`Open ${t.title}`}
                            title="Open"
                            onClick={() => onOpen(t.id)}
                          >
                            <ExternalLink />
                          </Button>
                        </td>
                      </tr>
                    )
                  })}
                {!isCollapsed && rows.length === 0 && (
                  <tr className="border-b">
                    <td colSpan={9} className="px-4 py-3 pl-14 text-xs text-muted-foreground">
                      Nothing planned for this team in Sprint {sprint.number}.
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
