import { MapPin } from 'lucide-react'
import { memo, type CSSProperties, type Ref } from 'react'
import { UserAvatar } from '@/components/UserAvatar'
import type { ScheduleBoard, ScheduledAssignment, WeekLoad } from '@/data/api'
import type { ISODate, Region, TimeOff, User } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { DAY_PX, dayOffset, LANE_GAP, LANE_PX, packLanes, ROW_PAD, rowHeight, spanPx, WEEK_PX, WORK_TYPE_COLOR } from './layout'

export type ColorBy = 'project' | 'workType'

export interface PersonRowData {
  person: User
  assignments: ScheduledAssignment[]
  timeOff: (TimeOff & { userId: string })[]
  loads: Record<ISODate, WeekLoad>
}

export interface GroupData {
  region: Region
  rows: PersonRowData[]
}

interface Geometry {
  start: ISODate
  days: number
  weeks: ISODate[]
  today: ISODate
  thisWeek: ISODate
}

/** Week lines and shaded weekends, drawn as one background per row. */
const TRACK_BG: CSSProperties = {
  backgroundImage: `linear-gradient(to right, var(--border) 1px, transparent 1px), linear-gradient(to right, transparent ${5 * DAY_PX}px, color-mix(in oklab, var(--muted) 70%, transparent) ${5 * DAY_PX}px)`,
  backgroundSize: `${WEEK_PX}px 100%`,
}

/** Hatched block for PTO and holidays. */
const OFF_BG: CSSProperties = {
  backgroundImage: 'repeating-linear-gradient(135deg, color-mix(in oklab, var(--muted-foreground) 18%, transparent) 0 4px, transparent 4px 9px)',
  backgroundColor: 'color-mix(in oklab, var(--card) 70%, transparent)',
}

const barColor = (a: ScheduledAssignment, colorBy: ColorBy) => (colorBy === 'project' ? a.project.color : WORK_TYPE_COLOR[a.workType])

function loadText(load: WeekLoad | undefined) {
  if (!load) return null
  if (load.availableDays === 0) return { label: 'Out', className: 'text-muted-foreground' }
  if (load.loadPct === 0)
    return {
      label: 'Free',
      className: 'text-div-blue-deep dark:text-div-blue',
    }
  if (load.loadPct > 100) return { label: `${load.loadPct}%`, className: 'text-div-red font-bold' }
  return { label: `${load.loadPct}%`, className: 'text-muted-foreground' }
}

const PersonRow = memo(function PersonRow({
  row,
  geo,
  colorBy,
  onSelect,
}: {
  row: PersonRowData
  geo: Geometry
  colorBy: ColorBy
  onSelect: (a: ScheduledAssignment) => void
}) {
  const { lanes, count } = packLanes(row.assignments)
  const height = rowHeight(count)
  const load = loadText(row.loads[geo.thisWeek])
  return (
    <div className="flex border-b last:border-b-0" data-testid="schedule-row">
      <div className="sticky left-0 z-10 flex w-(--name-w) shrink-0 items-center gap-3 border-r bg-card px-2 sm:px-4" style={{ height }}>
        <UserAvatar user={row.person} className="size-8" />
        <div className="hidden min-w-0 flex-1 sm:block">
          <div className="truncate text-sm font-semibold">{row.person.name}</div>
          <div className="truncate text-xs text-muted-foreground">{row.person.title}</div>
        </div>
        {load && (
          <span className={cn('hidden text-xs tabular-nums sm:inline', load.className)} title="Load this week">
            {load.label}
          </span>
        )}
      </div>
      <div className="relative shrink-0" style={{ ...TRACK_BG, width: geo.days * DAY_PX, height }}>
        {row.timeOff.map((t) => {
          const { left, width } = spanPx(geo.start, geo.days, t.start, t.end)
          if (!width) return null
          return (
            <div
              key={t.id}
              title={`${t.label}, ${formatDate(t.start, 'MMM d')}${t.end !== t.start ? ` to ${formatDate(t.end, 'MMM d')}` : ''}`}
              className="absolute inset-y-1 flex items-start overflow-hidden rounded-md border border-dashed border-muted-foreground/30 px-1 pt-0.5"
              style={{ ...OFF_BG, left, width }}
            >
              {width >= 48 && <span className="truncate text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">{t.label}</span>}
            </div>
          )
        })}
        {geo.weeks.map((w, i) => {
          const l = row.loads[w]
          if (!l || l.loadPct <= 100) return null
          return (
            <div
              key={w}
              title={`Over booked ${l.loadPct}% the week of ${formatDate(w, 'MMM d')}`}
              className="absolute bottom-0 h-1 rounded-full bg-div-red"
              style={{ left: i * WEEK_PX + 2, width: 5 * DAY_PX - 4 }}
            />
          )
        })}
        {row.assignments.map((a) => {
          const { left, width } = spanPx(geo.start, geo.days, a.start, a.end)
          if (!width) return null
          const past = a.end < geo.today
          return (
            <button
              key={a.id}
              type="button"
              onClick={() => onSelect(a)}
              aria-label={`${a.title} for ${row.person.name}, ${formatDate(a.start, 'MMM d')} to ${formatDate(a.end, 'MMM d')}`}
              className={cn(
                'absolute z-[1] flex items-center gap-1 overflow-hidden rounded-full px-2 text-left text-[11px] font-semibold whitespace-nowrap text-white shadow-sm ring-offset-1 ring-offset-card transition outline-none hover:ring-2 hover:ring-div-blue focus-visible:ring-2 focus-visible:ring-div-blue',
                past && 'opacity-50',
              )}
              style={{
                left: left + 1,
                width: width - 2,
                top: ROW_PAD + (lanes.get(a.id) ?? 0) * (LANE_PX + LANE_GAP),
                height: LANE_PX,
                backgroundColor: barColor(a, colorBy),
              }}
            >
              {a.onSite && <MapPin className="size-3 shrink-0" aria-label="On site" />}
              <span className="truncate">
                {a.project.code} · {a.workType}
              </span>
              {a.allocation < 100 && <span className="ml-auto shrink-0 rounded-full bg-white/25 px-1.5 text-[10px]">{a.allocation}%</span>}
            </button>
          )
        })}
      </div>
    </div>
  )
})

export function ScheduleGrid({
  board,
  groups,
  colorBy,
  today,
  thisWeek,
  onSelect,
  scrollerRef,
}: {
  board: ScheduleBoard
  groups: GroupData[]
  colorBy: ColorBy
  today: ISODate
  thisWeek: ISODate
  onSelect: (a: ScheduledAssignment) => void
  scrollerRef: Ref<HTMLDivElement>
}) {
  const days = board.weeks.length * 7
  const geo: Geometry = {
    start: board.start,
    days,
    weeks: board.weeks,
    today,
    thisWeek,
  }
  const trackWidth = days * DAY_PX
  const todayIdx = dayOffset(board.start, today)
  const showToday = todayIdx >= 0 && todayIdx < days
  const sprintSpans = board.sprints.map((s, i) => {
    const next = board.sprints[i + 1]
    const { left } = spanPx(board.start, days, s.start, s.start)
    const width = (next ? dayOffset(s.start, next.start) : 14) * DAY_PX
    const current = s.start <= today && (next ? today < next.start : today <= s.end)
    return { ...s, left, width, current }
  })

  return (
    <div
      ref={scrollerRef}
      className="schedule-board relative max-h-[calc(100dvh-20rem)] min-h-96 overflow-auto rounded-3xl border bg-card [--name-w:3.5rem] sm:[--name-w:16rem]"
      role="region"
      aria-label="People board"
      tabIndex={0}
    >
      <div className="relative" style={{ width: `calc(var(--name-w) + ${trackWidth}px)` }}>
        {/* Header: sprints then weeks */}
        <div className="sticky top-0 z-20 border-b bg-card">
          <div className="flex h-8 border-b">
            <div className="sticky left-0 z-30 flex w-(--name-w) shrink-0 items-center border-r bg-card px-2 text-xs font-semibold text-muted-foreground sm:px-4">
              <span className="hidden sm:inline">Sprint</span>
            </div>
            <div className="relative shrink-0" style={{ width: trackWidth }}>
              {sprintSpans.map((s) => (
                <div
                  key={s.id}
                  className={cn(
                    'absolute inset-y-0 flex items-center gap-2 overflow-hidden border-l-2 border-div-blue/40 px-2 text-xs whitespace-nowrap',
                    s.current && 'bg-div-blue/10',
                  )}
                  style={{ left: s.left, width: s.width }}
                >
                  <span className={cn('font-display font-bold', s.current ? 'text-div-blue-deep dark:text-div-blue' : 'text-foreground')}>
                    Sprint {s.number}
                  </span>
                  <span className="text-muted-foreground">
                    {formatDate(s.start, 'MMM d')} to {formatDate(s.end, 'MMM d')}
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className="flex h-8">
            <div className="sticky left-0 z-30 flex w-(--name-w) shrink-0 items-center border-r bg-card px-2 text-xs font-semibold text-muted-foreground sm:px-4">
              <span className="hidden sm:inline">Engineer · this week</span>
            </div>
            <div className="relative flex shrink-0" style={{ width: trackWidth }}>
              {board.weeks.map((w) => (
                <div
                  key={w}
                  className={cn(
                    'flex shrink-0 items-center border-l px-2 text-xs tabular-nums text-muted-foreground',
                    w === thisWeek && 'bg-div-blue/10 font-semibold text-div-blue-deep dark:text-div-blue',
                  )}
                  style={{ width: WEEK_PX }}
                >
                  {formatDate(w, 'MMM d')}
                </div>
              ))}
              {showToday && (
                <span
                  className="absolute bottom-0 z-10 -translate-x-1/2 translate-y-1/2 rounded-full bg-div-blue px-1.5 text-[10px] leading-4 font-bold text-div-navy"
                  style={{ left: todayIdx * DAY_PX + DAY_PX / 2 }}
                >
                  Today
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="relative">
          {groups.map((g) => (
            <section key={g.region} aria-label={g.region}>
              <div className="flex border-b bg-muted/60">
                <div className="sticky left-0 z-10 w-max px-3 py-1.5 text-xs font-bold tracking-wider text-div-navy uppercase dark:text-white">
                  {g.region} <span className="font-normal text-muted-foreground">· {g.rows.length}</span>
                </div>
              </div>
              {g.rows.map((row) => (
                <PersonRow key={row.person.id} row={row} geo={geo} colorBy={colorBy} onSelect={onSelect} />
              ))}
            </section>
          ))}

          {/* Sprint boundaries and today line */}
          <div className="pointer-events-none absolute inset-y-0 right-0" style={{ left: 'var(--name-w)' }} aria-hidden>
            {sprintSpans.map((s) => (
              <div key={s.id} className="absolute inset-y-0 w-0.5 bg-div-blue/25" style={{ left: s.left }} />
            ))}
            {showToday && <div className="absolute inset-y-0 z-[2] w-0.5 bg-div-blue" style={{ left: todayIdx * DAY_PX + DAY_PX / 2 - 1 }} />}
          </div>
        </div>
      </div>
    </div>
  )
}
