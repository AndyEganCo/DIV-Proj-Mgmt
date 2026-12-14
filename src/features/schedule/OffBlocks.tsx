import { Fragment, type CSSProperties } from 'react'
import { PlaneOff } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { ISODate } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { HOLIDAY_SET_LABEL, holidayLabelFit, holidayPattern, holidayTheme, labelSlot, shortHolidayName, textWidth } from './holidayTheme'
import { spanPx } from './layout'
import type { TimelineOff } from './Timeline'

/**
 * Time off in one timeline row, as one band behind the work bars, in a fixed
 * order: holidays on top (solid tinted blocks), then PTO and comp time
 * (hatched), then No travel (light stripes). Nothing splits into lanes, so
 * the row stays as tall as its work. Each label sits in the part of its block
 * nothing above covers; when that is too short (one day, tight zoom) the
 * label carries on into empty space to the right. The full text is always in
 * the tooltip. Clicking a holiday shows its details.
 */

const OFF_BG: CSSProperties = {
  backgroundImage: 'repeating-linear-gradient(135deg, color-mix(in oklab, var(--muted-foreground) 18%, transparent) 0 4px, transparent 4px 9px)',
  // Light enough that dark weekend columns still show through the hatch
  backgroundColor: 'color-mix(in oklab, var(--card) 35%, transparent)',
}

// No travel: the person is around, just not on site. Lighter, upright
// stripes so it reads as a cousin of PTO, not the same thing.
const NO_TRAVEL_BG: CSSProperties = {
  backgroundImage: 'repeating-linear-gradient(90deg, color-mix(in oklab, var(--muted-foreground) 12%, transparent) 0 2px, transparent 2px 7px)',
  backgroundColor: 'color-mix(in oklab, var(--card) 35%, transparent)',
}

/** Which block sits on top where they overlap: holidays, then PTO and comp, then No travel */
const RANK: Record<NonNullable<TimelineOff['type']>, number> = { NoTravel: 0, PTO: 1, Comp: 1, Holiday: 2 }

type Span = { left: number; width: number }

function rangeText(start: ISODate, end: ISODate) {
  return `${formatDate(start, 'MMM d')}${end !== start ? ` to ${formatDate(end, 'MMM d')}` : ''}`
}

/** Room for a label that starts at `from` and runs right: up to the next thing in the way, or the end of the board. */
export function roomRight(from: number, obstacles: Span[], trackEnd: number): number {
  let to = trackEnd
  for (const o of obstacles) if (o.left >= from - 0.5 && o.left < to) to = o.left
  return Math.max(0, to - from)
}

/** A row's time off in drawing order, bottom first: No travel, then PTO and comp, then holidays. */
export function stackOff(off: TimelineOff[], start: ISODate, days: number, dayPx: number) {
  return off
    .map((t) => ({ t, rank: RANK[t.type ?? 'PTO'], ...spanPx(start, days, t.start, t.end, dayPx) }))
    .filter((b) => b.width > 0)
    .sort((a, b) => a.rank - b.rank || a.t.start.localeCompare(b.t.start) || b.t.end.localeCompare(a.t.end) || a.t.id.localeCompare(b.t.id))
}

export function OffBlocks({
  off,
  start,
  days,
  dayPx,
  textPx,
  height,
  obstacles = [],
}: {
  off: TimelineOff[]
  start: ISODate
  days: number
  dayPx: number
  textPx: number
  height: number
  /** Work bars in the row, so a label spilling right stops before the next one */
  obstacles?: Span[]
}) {
  const fontSize = Math.max(10, textPx - 2)
  // Lines of text a block can hold: the block is inset 4px top and bottom
  const lines = Math.max(1, Math.floor((height - 10) / (fontSize * 1.25)))
  const clamp: CSSProperties = { display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: lines, fontSize, lineHeight: 1.25 }
  const trackEnd = days * dayPx
  const stack = stackOff(off, start, days, dayPx)
  const others = stack.filter((b) => b.t.type !== 'Holiday')
  const holidays = stack.filter((b) => b.t.type === 'Holiday')
  const besides = (i: number) => [...stack.filter((_, j) => j !== i), ...obstacles]

  // Each label: the free part of its block, spilling right when that is short
  const labels = others.map((b) => {
    const i = stack.indexOf(b)
    const icon = b.t.type === 'NoTravel'
    const want = textWidth(b.t.label, fontSize) + 8 + (icon ? fontSize + 4 : 0)
    // Not under anything drawn above it, and not under a work bar: the first gap the name fits, else the widest
    const slot = labelSlot(b, [...stack.slice(i + 1), ...obstacles], Math.min(want, b.width))
    const atEnd = slot.width > 0 && Math.abs(slot.left + slot.width - b.width) < 0.5
    const extra = want > slot.width && atEnd ? roomRight(b.left + b.width, besides(i), trackEnd) : 0
    const width = Math.min(want, slot.width + extra)
    // Wrap onto more lines only when no work shares these days; otherwise one line, so it never runs into a bar below
    const alone = !obstacles.some((o) => o.left < b.left + b.width && b.left < o.left + o.width)
    return { b, left: b.left + slot.left, width, oneLine: width > slot.width + 0.5 || !alone, icon }
  })

  return (
    <>
      {others.map(({ t, left, width }) => {
        const noTravel = t.type === 'NoTravel'
        const title = `${t.label}, ${rangeText(t.start, t.end)}${noTravel ? '. Can still be booked for remote work' : ''}`
        const Tag = t.onOpen ? 'button' : 'div'
        return (
          <Tag
            key={t.id}
            {...(t.onOpen ? { type: 'button' as const, onClick: t.onOpen, 'aria-label': `${title}. ${noTravel ? 'Open' : 'Change or remove'}` } : {})}
            title={title}
            data-testid={noTravel ? 'no-travel-block' : 'off-block'}
            className={cn(
              'absolute inset-y-1 overflow-hidden rounded-md border text-left',
              noTravel ? 'border-muted-foreground/25' : 'border-dashed border-muted-foreground/30',
              t.onOpen && 'cursor-pointer outline-none hover:border-div-blue hover:border-solid focus-visible:ring-2 focus-visible:ring-div-blue',
            )}
            style={{ ...(noTravel ? NO_TRAVEL_BG : OFF_BG), left, width }}
          />
        )
      })}
      {labels.map(({ b, left, width, oneLine, icon }) =>
        width < 24 ? null : (
          <span
            key={`label-${b.t.id}`}
            aria-hidden
            data-testid="off-label"
            className={cn('pointer-events-none absolute top-1.5 overflow-hidden px-1 font-medium text-muted-foreground', oneLine && 'truncate whitespace-nowrap')}
            style={{ ...(oneLine ? { fontSize, lineHeight: 1.25 } : clamp), left, width }}
          >
            {icon && width >= 44 && <PlaneOff className="mr-1 inline-block align-[-2px]" style={{ width: fontSize, height: fontSize }} />}
            {b.t.label}
          </span>
        ),
      )}
      {holidays.map(({ t, left, width }) => {
        const theme = holidayTheme(t.label)
        const Icon = theme.icon
        const title = `${t.label}, ${rangeText(t.start, t.end)}`
        const pattern = holidayPattern(theme)
        const tint = `color-mix(in oklab, ${theme.accent} ${theme.festive ? 13 : 9}%, var(--card))`
        const fit = holidayLabelFit(t.label, width - 7, fontSize, lines)
        const iconOnly = fit.iconOnly
        // Too narrow for its name: show it in the empty space to the right, when there is some
        const name = shortHolidayName(t.label)
        const room = iconOnly ? roomRight(left + width, besides(stack.findIndex((b) => b.t.id === t.id)), trackEnd) : 0
        const spillW = Math.min(textWidth(name, fontSize) + 8, room)
        return (
          <Fragment key={t.id}>
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  title={title}
                  aria-label={`${title}, holiday. Show details`}
                  data-testid="holiday-block"
                  data-theme={theme.key}
                  className={cn(
                    'absolute inset-y-1 z-[1] flex cursor-pointer gap-1 overflow-hidden rounded-md border text-left outline-none focus-visible:ring-2 focus-visible:ring-div-blue',
                    iconOnly ? 'items-start justify-center pt-1' : 'items-start px-0.5 pt-0.5',
                  )}
                  style={{
                    left,
                    width,
                    background: pattern ? `${pattern}, ${tint}` : tint,
                    borderColor: `color-mix(in oklab, ${theme.accent} 40%, transparent)`,
                    borderLeft: `2px solid ${theme.accent}`,
                  }}
                >
                  {fit.icon && <Icon aria-hidden className="mt-px shrink-0" style={{ color: theme.accent, width: fontSize + 1, height: fontSize + 1 }} />}
                  {!iconOnly && (
                    <span className="min-w-0 overflow-hidden font-medium text-foreground/80" style={{ ...clamp, fontSize: fit.fontSize }}>
                      {fit.text}
                    </span>
                  )}
                </button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-64 p-3" onClick={(e) => e.stopPropagation()}>
                <HolidayDetails off={t} />
              </PopoverContent>
            </Popover>
            {spillW >= 24 && (
              <span
                aria-hidden
                data-testid="off-label"
                className="pointer-events-none absolute top-1.5 z-[1] truncate px-1 font-medium whitespace-nowrap text-foreground/80"
                style={{ left: left + width, width: spillW, fontSize, lineHeight: 1.25 }}
              >
                {name}
              </span>
            )}
          </Fragment>
        )
      })}
    </>
  )
}

export function HolidayDetails({ off }: { off: TimelineOff }) {
  const theme = holidayTheme(off.label)
  const Icon = theme.icon
  const sameDay = off.start === off.end
  const people = off.holiday?.people ?? []
  const set = off.holiday?.set ?? null
  const shown = people.slice(0, 8)
  return (
    <div className="space-y-2.5 text-sm">
      <div className="flex items-start gap-2">
        <span
          className="grid size-7 shrink-0 place-items-center rounded-lg"
          style={{ background: `color-mix(in oklab, ${theme.accent} 14%, transparent)`, color: theme.accent }}
        >
          <Icon className="size-4" aria-hidden />
        </span>
        <div className="min-w-0">
          <div className="font-display font-semibold">{off.label}</div>
          <div className="text-xs text-muted-foreground">
            {sameDay ? formatDate(off.start, 'EEEE, MMM d, yyyy') : `${formatDate(off.start, 'EEE, MMM d')} to ${formatDate(off.end, 'EEE, MMM d, yyyy')}`}
          </div>
        </div>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
        <dt className="text-muted-foreground">Calendar</dt>
        <dd>{set ? HOLIDAY_SET_LABEL[set] : 'Company holiday'}</dd>
        <dt className="text-muted-foreground">Applies to</dt>
        <dd>
          {set ? `Everyone on ${set === 'IN' ? 'the India' : 'the US'} calendar` : 'Everyone'}
          {people.length > 0 && `, ${people.length} ${people.length === 1 ? 'person' : 'people'} here`}
        </dd>
      </dl>
      {shown.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {shown.join(', ')}
          {people.length > shown.length && ` and ${people.length - shown.length} more`}
        </p>
      )}
      <p className="text-xs text-muted-foreground">Paid holiday. It counts as a day off in % booked.</p>
    </div>
  )
}
