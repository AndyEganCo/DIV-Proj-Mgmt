import { Link } from 'react-router'
import { UserAvatar } from '@/components/UserAvatar'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { loadTone, type CapacityHeatMap, type HeatCell, type HeatCellItem, type LoadTone } from '@/data/api'
import type { Sprint, User } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { REGION_ORDER, WORK_TYPE_COLOR } from '../layout'

/** Status colors carry meaning only: orange over 80, red over 100. Everything under that is brand blue. */
export const TONE_CELL: Record<LoadTone, string> = {
  out: 'bg-muted text-muted-foreground bg-[repeating-linear-gradient(135deg,transparent_0_5px,var(--color-border)_5px_6px)]',
  free: 'text-muted-foreground border border-dashed border-border',
  light: 'text-foreground',
  busy: 'bg-div-orange/10 text-[#a35a00] ring-1 ring-div-orange/45 ring-inset dark:text-div-orange',
  over: 'bg-div-red/15 text-div-red ring-1 ring-div-red/70 ring-inset font-bold',
}

/** Blue fill that deepens with load, so light weeks still read at a glance. */
export function lightFill(pct: number) {
  return { backgroundColor: `color-mix(in oklab, var(--div-blue) ${Math.round(8 + pct * 0.34)}%, transparent)` }
}

export function sprintSpan(s: Pick<Sprint, 'start' | 'end'>) {
  const sameMonth = s.start.slice(0, 7) === s.end.slice(0, 7)
  return `${formatDate(s.start, 'MMM d')} to ${formatDate(s.end, sameMonth ? 'd' : 'MMM d')}`
}

function cellTitle(person: User, sprint: Sprint, c: HeatCell) {
  if (c.availableDays === 0) return `${person.name}, Sprint ${sprint.number}: out the whole sprint`
  const parts = [`${person.name}, Sprint ${sprint.number}: ${c.loadPct}% (${c.bookedDays} of ${c.availableDays} days booked)`]
  if (c.peakWeekPct !== c.loadPct) parts.push(`busiest week ${c.peakWeekPct}%`)
  if (c.daysOff) parts.push(`${c.daysOff} ${c.daysOff === 1 ? 'day' : 'days'} off`)
  return parts.join(', ')
}

/** Where a cell goes: that sprint on the team schedule, with just that person */
export function cellLink(person: Pick<User, 'id'>, sprint: Pick<Sprint, 'start'>) {
  return `/schedule?sprint=${sprint.start}&person=${person.id}`
}

function itemDates(i: HeatCellItem) {
  return i.start === i.end ? formatDate(i.start, 'MMM d') : `${formatDate(i.start, 'MMM d')} to ${formatDate(i.end, 'MMM d')}`
}

const MAX_ITEMS = 8

function CellDetail({ person, sprint, cell, items }: { person: User; sprint: Sprint; cell: HeatCell; items: HeatCellItem[] }) {
  const shown = items.slice(0, MAX_ITEMS)
  return (
    <div className="w-72 space-y-2 py-1 text-left">
      <div>
        <div className="font-semibold">
          {person.name}, Sprint {sprint.number}
        </div>
        <div className="opacity-80">
          {sprintSpan(sprint)}
          {cell.availableDays ? `, ${cell.loadPct}% booked, ${cell.bookedDays} of ${cell.availableDays} days` : ', out the whole sprint'}
        </div>
      </div>
      {items.length === 0 ? (
        <div className="opacity-80">Nothing booked. Click to add work.</div>
      ) : (
        <ul className="space-y-1">
          {shown.map((i) => (
            <li key={i.id} className="flex items-start gap-2">
              <span
                className={cn('mt-1 size-2 shrink-0 rounded-full', i.kind === 'off' && 'bg-current opacity-50')}
                style={i.workType ? { backgroundColor: WORK_TYPE_COLOR[i.workType] } : undefined}
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{i.title}</span>
                <span className="block opacity-80">
                  {itemDates(i)}
                  {i.allocation !== null && i.allocation !== 100 ? `, ${i.allocation}%` : ''}
                  {i.kind === 'off' ? ', out' : ''}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {items.length > MAX_ITEMS && <div className="opacity-80">and {items.length - MAX_ITEMS} more</div>}
      <div className="border-t border-current/20 pt-1.5 opacity-80">Click to open this sprint</div>
    </div>
  )
}

function Cell({ person, sprint, cell, items }: { person: User; sprint: Sprint; cell: HeatCell; items: HeatCellItem[] }) {
  const tone = loadTone(cell)
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Link
          to={cellLink(person, sprint)}
          data-testid="heat-cell"
          data-tone={tone}
          aria-label={`${cellTitle(person, sprint, cell)}. Open Sprint ${sprint.number} for ${person.name}`}
          className={cn(
            'relative flex h-9 items-center justify-center rounded-lg text-xs font-semibold tabular-nums outline-none hover:ring-2 hover:ring-div-blue focus-visible:ring-2 focus-visible:ring-div-blue',
            TONE_CELL[tone],
          )}
          style={tone === 'light' ? lightFill(cell.loadPct) : undefined}
        >
          {tone === 'out' ? 'Out' : `${cell.loadPct}%`}
          {tone !== 'out' && cell.daysOff > 0 && <span className="absolute top-1 right-1 size-1.5 rounded-full bg-muted-foreground/70" aria-hidden />}
        </Link>
      </TooltipTrigger>
      <TooltipContent side="bottom" className="max-w-none">
        <CellDetail person={person} sprint={sprint} cell={cell} items={items} />
      </TooltipContent>
    </Tooltip>
  )
}

export function HeatMap({ data }: { data: CapacityHeatMap }) {
  const groups = REGION_ORDER.map((region) => ({ region, people: data.people.filter((p) => p.region === region) })).filter((g) => g.people.length)
  const cols = data.sprints.length
  return (
    <div className="overflow-x-auto rounded-xl border bg-card" role="region" aria-label="Capacity heat map">
      <table className="w-full border-separate border-spacing-0 text-sm">
        <thead>
          <tr>
            <th scope="col" className="sticky left-0 z-20 min-w-36 bg-card px-3 py-3 text-left text-xs font-semibold text-muted-foreground sm:min-w-52 sm:px-4">
              Person
            </th>
            {data.sprints.map((s) => {
              const now = s.id === data.currentSprintId
              return (
                <th key={s.id} scope="col" className="min-w-[4.75rem] px-1 py-3 text-center align-bottom">
                  <div className={cn('font-display text-xs font-bold', now ? 'text-div-blue-deep dark:text-div-blue' : 'text-foreground')}>
                    Sprint {s.number}
                  </div>
                  <div className="text-[11px] font-normal whitespace-nowrap text-muted-foreground">{sprintSpan(s)}</div>
                  {now && <div className="mx-auto mt-1 h-0.5 w-8 rounded-full bg-div-blue" aria-label="Current sprint" />}
                </th>
              )
            })}
          </tr>
        </thead>
        {groups.map((g) => (
          <tbody key={g.region}>
            <tr>
              <th
                colSpan={cols + 1}
                scope="colgroup"
                className="sticky left-0 border-t bg-muted/40 px-3 py-1.5 text-left text-[11px] font-semibold tracking-wider text-muted-foreground uppercase sm:px-4"
              >
                {g.region}
              </th>
            </tr>
            {g.people.map((p) => (
              <tr key={p.id} data-testid="heat-row" className="group">
                <th scope="row" className="sticky left-0 z-10 bg-card px-3 py-1 text-left font-normal group-hover:bg-muted/50 sm:px-4">
                  <div className="flex items-center gap-2">
                    <UserAvatar user={p} className="hidden size-7 text-[10px] sm:inline-flex" />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold">{p.name}</div>
                      <div className="hidden truncate text-xs text-muted-foreground sm:block">{p.title}</div>
                    </div>
                  </div>
                </th>
                {data.sprints.map((s) => (
                  <td key={s.id} className={cn('px-1 py-1', s.id === data.currentSprintId && 'bg-div-blue/5')}>
                    <Cell person={p} sprint={s} cell={data.cells[p.id][s.id]} items={data.items[p.id]?.[s.id] ?? []} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
      {groups.length === 0 && (
        <div className="px-4 py-12 text-center text-sm text-muted-foreground">
          No one on the schedule matches these filters. <Link to="/schedule" className="text-div-blue-deep underline dark:text-div-blue">Open the board</Link>
        </div>
      )}
    </div>
  )
}

export function HeatLegend() {
  const items: { label: string; tone: LoadTone; pct?: number }[] = [
    { label: 'Open', tone: 'free' },
    { label: 'Up to 80%', tone: 'light', pct: 60 },
    { label: 'Over 80%', tone: 'busy' },
    { label: 'Over 100%', tone: 'over' },
    { label: 'Out', tone: 'out' },
  ]
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground" aria-label="Heat map legend">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          <span className={cn('h-3 w-5 rounded', TONE_CELL[i.tone])} style={i.pct ? lightFill(i.pct) : undefined} />
          {i.label}
        </span>
      ))}
      <span className="inline-flex items-center gap-1.5">
        <span className="size-1.5 rounded-full bg-muted-foreground/70" /> Some days off
      </span>
    </div>
  )
}
