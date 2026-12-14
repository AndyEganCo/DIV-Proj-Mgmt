import type { CSSProperties } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { ISODate } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { HOLIDAY_SET_LABEL, holidayLabelFit, holidayPattern, holidayTheme, labelSlot } from './holidayTheme'
import { packLanes, spanPx } from './layout'
import type { TimelineOff } from './Timeline'

/**
 * Time off in one timeline row. PTO and comp time are hatched blocks; holidays
 * sit on top of them as solid tinted blocks, so an overlap reads as a holiday
 * inside the PTO instead of two labels fighting. Each label sits in the part
 * of its block it can use, wraps when the row is tall enough, and the full
 * text is always in the tooltip. Clicking a holiday shows its details.
 */

const OFF_BG: CSSProperties = {
  backgroundImage: 'repeating-linear-gradient(135deg, color-mix(in oklab, var(--muted-foreground) 18%, transparent) 0 4px, transparent 4px 9px)',
  // Light enough that dark weekend columns still show through the hatch
  backgroundColor: 'color-mix(in oklab, var(--card) 35%, transparent)',
}

function rangeText(start: ISODate, end: ISODate) {
  return `${formatDate(start, 'MMM d')}${end !== start ? ` to ${formatDate(end, 'MMM d')}` : ''}`
}

export function OffBlocks({
  off,
  start,
  days,
  dayPx,
  textPx,
  height,
}: {
  off: TimelineOff[]
  start: ISODate
  days: number
  dayPx: number
  textPx: number
  height: number
}) {
  const fontSize = Math.max(10, textPx - 2)
  // Lines of text a block can hold: the block is inset 4px top and bottom
  const lines = Math.max(1, Math.floor((height - 10) / (fontSize * 1.25)))
  const holidays = off.filter((t) => t.type === 'Holiday').map((t) => ({ t, ...spanPx(start, days, t.start, t.end, dayPx) }))
  const others = off.filter((t) => t.type !== 'Holiday')
  // Overlapping PTO (an import and a hand added entry, say) splits the row into lanes
  const { lanes: laneOf, count: laneCount } = packLanes(others)
  const laneH = (height - 8 - (laneCount - 1) * 2) / Math.max(1, laneCount)
  const ptoLines = Math.max(1, Math.floor((laneH - 2) / (fontSize * 1.25)))
  const clamp: CSSProperties = { display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: lines, fontSize, lineHeight: 1.25 }

  return (
    <>
      {others.map((t) => {
        const { left, width } = spanPx(start, days, t.start, t.end, dayPx)
        if (!width) return null
        const title = `${t.label}, ${rangeText(t.start, t.end)}`
        const slot = labelSlot({ left, width }, holidays)
        const Tag = t.onOpen ? 'button' : 'div'
        return (
          <Tag
            key={t.id}
            {...(t.onOpen ? { type: 'button' as const, onClick: t.onOpen, 'aria-label': `${title}. Change or remove` } : {})}
            title={title}
            data-testid="off-block"
            className={cn(
              'absolute overflow-hidden rounded-md border border-dashed border-muted-foreground/30 text-left',
              t.onOpen && 'cursor-pointer outline-none hover:border-div-blue hover:border-solid focus-visible:ring-2 focus-visible:ring-div-blue',
            )}
            style={{ ...OFF_BG, left, width, top: 4 + (laneOf.get(t.id) ?? 0) * (laneH + 2), height: laneH }}
          >
            {slot.width >= 28 && (
              <span
                className="absolute top-px overflow-hidden px-1 font-medium text-muted-foreground"
                style={{ ...clamp, WebkitLineClamp: ptoLines, left: slot.left, width: slot.width }}
              >
                {t.label}
              </span>
            )}
          </Tag>
        )
      })}
      {holidays.map(({ t, left, width }) => {
        if (!width) return null
        const theme = holidayTheme(t.label)
        const Icon = theme.icon
        const title = `${t.label}, ${rangeText(t.start, t.end)}`
        const pattern = holidayPattern(theme)
        const tint = `color-mix(in oklab, ${theme.accent} ${theme.festive ? 13 : 9}%, var(--card))`
        const fit = holidayLabelFit(t.label, width - 7, fontSize, lines)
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
