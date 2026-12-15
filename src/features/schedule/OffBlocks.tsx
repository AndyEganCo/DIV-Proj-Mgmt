import { useSyncExternalStore, type CSSProperties } from 'react'
import { PlaneOff } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { glowSnapshot, isGlowing, subscribeGlow } from '@/data/api'
import type { ISODate } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { HOLIDAY_SET_LABEL, holidayLabelFit, holidayPattern, holidayTheme, shortLabel } from './holidayTheme'
import { spanPx } from './layout'
import type { TimelineOff } from './Timeline'

/**
 * Time off in one timeline row: holidays (solid tinted blocks), PTO and comp
 * time (hatched) and No travel (light stripes). Each one has its own lane,
 * packed together with the work bars, so nothing on the schedule ever sits on
 * top of anything else. Labels never leave their block: when the block is too
 * short (one day, tight zoom) it shows a short name or just its icon, and the
 * full text is in the tooltip. Clicking a holiday shows its details.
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

type Lane = { top: number; height: number }

function rangeText(start: ISODate, end: ISODate) {
  return `${formatDate(start, 'MMM d')}${end !== start ? ` to ${formatDate(end, 'MMM d')}` : ''}`
}

/** Lane ids for time off, so they pack with the work bars without clashing with a booking id */
export const offLaneId = (t: Pick<TimelineOff, 'id'>) => `off:${t.id}`

export function OffBlocks({
  off,
  start,
  days,
  dayPx,
  textPx,
  laneOf,
  viewLeft = 0,
}: {
  off: TimelineOff[]
  start: ISODate
  days: number
  dayPx: number
  textPx: number
  /** Where each block sits: its own lane in the row, from the same packing as the bars */
  laneOf: (t: TimelineOff) => Lane
  /** Left edge of what is on screen, so a name stays in view when its block starts off to the left, like booking names */
  viewLeft?: number
}) {
  // Time off someone else just moved glows for a moment (board ids are <id>:<userId>)
  useSyncExternalStore(subscribeGlow, glowSnapshot)
  const glows = (t: TimelineOff) => isGlowing(t.id.split(':')[0])
  const fontSize = Math.max(10, textPx - 2)
  const blocks = off.map((t) => ({ t, lane: laneOf(t), ...spanPx(start, days, t.start, t.end, dayPx) })).filter((b) => b.width > 0)

  return (
    <>
      {blocks.map(({ t, lane, left, width }) => {
        // Lines of text the block can hold
        const lines = Math.max(1, Math.floor((lane.height - 4) / (fontSize * 1.25)))
        const clamp: CSSProperties = { display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: lines, fontSize, lineHeight: 1.25 }
        const box = { left, width, top: lane.top, height: lane.height }
        // Started off screen to the left: move the name to the visible part, never past the block
        const shift = Math.max(0, Math.min(viewLeft - left, width - 40))
        const shown = width - shift
        if (t.type === 'Holiday') {
          const theme = holidayTheme(t.label)
          const Icon = theme.icon
          const title = `${t.label}, ${rangeText(t.start, t.end)}`
          const pattern = holidayPattern(theme)
          const tint = `color-mix(in oklab, ${theme.accent} ${theme.festive ? 13 : 9}%, var(--card))`
          const fit = holidayLabelFit(t.label, shown - 7, fontSize, lines)
          const iconOnly = fit.iconOnly
          return (
            <Popover key={t.id}>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  title={title}
                  aria-label={`${title}, holiday. Show details`}
                  data-testid="holiday-block"
                  data-theme={theme.key}
                  className={cn(
                    'absolute flex cursor-pointer gap-1 overflow-hidden rounded-md border text-left outline-none focus-visible:ring-2 focus-visible:ring-div-blue',
                    iconOnly ? 'items-center justify-center' : 'items-center px-1',
                    glows(t) && 'schedule-glow',
                  )}
                  style={{
                    ...box,
                    ...(shift > 0 ? { paddingLeft: shift + 4 } : {}),
                    background: pattern ? `${pattern}, ${tint}` : tint,
                    borderColor: `color-mix(in oklab, ${theme.accent} 40%, transparent)`,
                    borderLeft: `2px solid ${theme.accent}`,
                  }}
                >
                  {fit.icon && <Icon aria-hidden className="shrink-0" style={{ color: theme.accent, width: fontSize + 1, height: fontSize + 1 }} />}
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
          )
        }
        const noTravel = t.type === 'NoTravel'
        const title = `${t.label}, ${rangeText(t.start, t.end)}${noTravel ? '. Can still be booked for remote work' : ''}`
        const Tag = t.onOpen ? 'button' : 'div'
        // One short line unless the block is wide and tall enough to wrap well
        const avail = shown - 8
        const showIcon = noTravel && avail >= 36
        const oneLine = lines === 1 || avail < 60
        const text = oneLine ? shortLabel(t.label, avail - (showIcon ? fontSize + 4 : 0), fontSize) : t.label
        return (
          <Tag
            key={t.id}
            {...(t.onOpen ? { type: 'button' as const, onClick: t.onOpen, 'aria-label': `${title}. ${noTravel ? 'Open' : 'Change or remove'}` } : {})}
            title={title}
            data-testid={noTravel ? 'no-travel-block' : 'off-block'}
            className={cn(
              'absolute flex items-center overflow-hidden rounded-md border px-1 text-left',
              noTravel ? 'border-muted-foreground/25' : 'border-dashed border-muted-foreground/30',
              t.onOpen && 'cursor-pointer outline-none hover:border-div-blue hover:border-solid focus-visible:ring-2 focus-visible:ring-div-blue',
              glows(t) && 'schedule-glow',
            )}
            style={{ ...(noTravel ? NO_TRAVEL_BG : OFF_BG), ...box }}
          >
            {avail >= 16 && (text || showIcon) && (
              <span
                data-testid="off-label"
                className={cn('min-w-0 overflow-hidden font-medium text-muted-foreground', oneLine && 'truncate whitespace-nowrap')}
                style={{ ...(oneLine ? { fontSize, lineHeight: 1.25 } : clamp), ...(shift > 0 ? { marginLeft: shift } : {}) }}
              >
                {showIcon && <PlaneOff aria-hidden className="mr-1 inline-block align-[-2px]" style={{ width: fontSize, height: fontSize }} />}
                {text}
              </span>
            )}
          </Tag>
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
