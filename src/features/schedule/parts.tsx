import { useState, type KeyboardEvent, type ReactNode } from 'react'
import type { Utilization } from '@/data/api'
import { featureOn } from '@/app/features'
import { cn } from '@/lib/utils'

/** "82%" for a person or team, red past 100, blue when free, muted when out. */
export function UtilPill({ util, className, showOpen }: { util: Utilization | undefined; className?: string; showOpen?: boolean }) {
  if (!util) return null
  const title = `${util.bookedDays} of ${util.availableDays} days booked${util.daysOff ? `, ${util.daysOff} out` : ''}${util.openDays ? `, ${util.openDays} open` : ''}`
  let label = `${util.pct}%`
  let tone = 'bg-muted text-foreground'
  if (util.availableDays === 0) {
    label = 'Out'
    tone = 'bg-muted text-muted-foreground'
  } else if (util.pct > 100) tone = 'bg-div-red/15 text-div-red'
  else if (util.pct === 0) {
    label = 'Free'
    tone = 'bg-div-blue/15 text-div-blue-deep dark:text-div-blue'
  } else if (util.pct < 60) tone = 'bg-div-blue/10 text-div-blue-deep dark:text-div-blue'
  return (
    <span title={title} aria-label={`Utilization ${label}. ${title}`} className={cn('inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums', tone, className)}>
      {label}
      {showOpen && util.openDays > 0 && util.availableDays > 0 && <span className="font-medium opacity-80">· {util.openDays}d open</span>}
    </span>
  )
}

/** A thin bar for utilization in rollups. */
export function UtilBar({ pct }: { pct: number }) {
  return (
    <span className="relative inline-block h-1.5 w-16 overflow-hidden rounded-full bg-muted align-middle" aria-hidden>
      <span className={cn('absolute inset-y-0 left-0 rounded-full', pct > 100 ? 'bg-div-red' : 'bg-div-blue')} style={{ width: `${Math.min(100, pct)}%` }} />
    </span>
  )
}

const cellInput =
  'h-7 w-full min-w-0 rounded-md border border-transparent bg-transparent px-1.5 text-sm outline-none transition hover:border-border focus:border-div-blue focus:bg-background focus:ring-2 focus:ring-div-blue/20'

/**
 * A grid cell that edits in place. Saves on Enter or when focus leaves,
 * puts the old value back on Escape, and ignores a blur with no change.
 */
export function EditCell({
  value,
  onCommit,
  label,
  type = 'text',
  min,
  max,
  className,
  suffix,
  validate,
}: {
  value: string
  onCommit: (v: string) => void
  label: string
  type?: 'text' | 'number' | 'date'
  min?: number | string
  max?: number | string
  className?: string
  suffix?: ReactNode
  validate?: (v: string) => boolean
}) {
  // The draft only exists while the cell has focus, so outside changes always show
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    const v = (draft ?? value).trim()
    setDraft(null)
    if (v === value || !v || (validate && !validate(v))) return
    onCommit(v)
  }
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
    else if (e.key === 'Escape') {
      setDraft(value)
      const input = e.target as HTMLInputElement
      requestAnimationFrame(() => input.blur())
    }
  }
  return (
    <span className={cn('relative flex items-center', className)}>
      <input
        aria-label={label}
        type={type}
        min={min}
        max={max}
        value={draft ?? value}
        onFocus={() => setDraft(value)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={onKey}
        className={cn(cellInput, type !== 'text' && 'tabular-nums', suffix ? 'pr-5' : undefined)}
      />
      {suffix && <span className="pointer-events-none absolute right-1.5 text-xs text-muted-foreground">{suffix}</span>}
    </span>
  )
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  itemClassName,
}: {
  value: T
  options: { value: T; label: ReactNode }[]
  onChange: (v: T) => void
  label: string
  /** Extra classes for each option, for a tighter switch in a toolbar */
  itemClassName?: string
}) {
  return (
    <div className="inline-flex w-fit rounded-lg border p-0.5" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap text-muted-foreground transition hover:text-foreground',
            value === o.value && 'bg-secondary text-foreground',
            itemClassName,
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** A project page exists for this project, and this person can open it */
export function canOpenProject(p: { directoryOnly?: boolean } | null | undefined): boolean {
  return !!p && !p.directoryOnly && projectPagesOn()
}

/** Project pages exist: the demo's full hub, or the beta's list and Overview */
export function projectPagesOn(): boolean {
  return featureOn('projects') || featureOn('projectList')
}
