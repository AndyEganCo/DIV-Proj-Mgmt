import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * Click to edit pieces for the task detail sheet. Each one shows its value exactly where it
 * sits; people who may change it click the value and it turns into an input on the spot.
 * Enter or leaving the field saves, Escape puts it back.
 */

/** The hover look for a value you can click to change. Kept quiet so the sheet reads the same. */
export const editableLook =
  '-mx-1 cursor-pointer rounded-md px-1 text-left transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none'

/** Text values you can change carry a faint dashed underline, so the page reads as editable at a glance */
const textLook = 'underline decoration-muted-foreground/40 decoration-dashed underline-offset-4'

const inputLook =
  '-mx-1 w-[calc(100%+0.5rem)] min-w-0 rounded-md border border-input bg-background px-1 outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 dark:bg-input/30'

export function InPlaceText({
  value,
  onCommit,
  label,
  editable,
  children,
  type = 'text',
  min,
  max,
  suffix,
  multiline,
  placeholder,
  validate,
  className,
  inputClassName,
  nameFromValue,
}: {
  value: string
  onCommit: (v: string) => void
  /** What the field is, for screen readers: "Task name" reads "Edit task name" */
  label: string
  editable: boolean
  /** How the value shows when not editing. Defaults to the value. */
  children?: ReactNode
  type?: 'text' | 'number'
  min?: number
  max?: number
  suffix?: string
  multiline?: boolean
  placeholder?: string
  validate?: (v: string) => boolean
  className?: string
  inputClassName?: string
  /** In a heading, keep the value as the button's name so the heading still reads as the value */
  nameFromValue?: boolean
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const cancelled = useRef(false)
  const shown = children ?? value

  if (!editable) return <span className={className}>{shown}</span>

  if (draft === null) {
    return (
      <button
        type="button"
        aria-label={nameFromValue ? undefined : `Edit ${label.toLowerCase()}`}
        title={`Click to change the ${label.toLowerCase()}`}
        onClick={() => setDraft(value)}
        className={cn(editableLook, textLook, className)}
      >
        {shown || <span className="text-muted-foreground">{placeholder}</span>}
      </button>
    )
  }

  const commit = () => {
    const v = draft.trim()
    setDraft(null)
    if (cancelled.current) {
      cancelled.current = false
      return
    }
    if (v === value.trim() || (validate && !validate(v))) return
    onCommit(v)
  }
  const onKey = (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      cancelled.current = true
      e.currentTarget.blur()
    } else if (e.key === 'Enter' && (!multiline || e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      e.currentTarget.blur()
    }
  }
  const common = {
    'aria-label': label,
    'data-in-place': '',
    autoFocus: true,
    value: draft,
    placeholder,
    onBlur: commit,
    onKeyDown: onKey,
  }

  if (multiline) {
    return <textarea {...common} rows={3} onChange={(e) => setDraft(e.target.value)} className={cn(inputLook, 'py-1', className, inputClassName)} />
  }
  return (
    <span className={cn('relative inline-flex items-center', className)}>
      <input
        {...common}
        type={type}
        min={min}
        max={max}
        inputMode={type === 'number' ? 'numeric' : undefined}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setDraft(e.target.value)}
        className={cn(inputLook, type === 'number' && 'tabular-nums', suffix && 'pr-5', inputClassName)}
      />
      {suffix && <span className="pointer-events-none absolute right-1 text-xs text-muted-foreground">{suffix}</span>}
    </span>
  )
}

/** Start and end together: click the dates, change either, and they save when you leave the pair. */
export function InPlaceDates({
  start,
  end,
  editable,
  onCommit,
  children,
}: {
  start: string
  end: string
  editable: boolean
  onCommit: (range: { start: string; end: string }) => void
  children: ReactNode
}) {
  const [draft, setDraft] = useState<{ start: string; end: string } | null>(null)
  const cancelled = useRef(false)
  if (!editable) return <>{children}</>
  if (!draft) {
    return (
      <button type="button" aria-label="Edit dates" onClick={() => setDraft({ start, end })} className={cn(editableLook, textLook)}>
        {children}
      </button>
    )
  }
  const commit = () => {
    const d = draft
    setDraft(null)
    if (cancelled.current) {
      cancelled.current = false
      return
    }
    if (!d.start || !d.end || d.end < d.start || (d.start === start && d.end === end)) return
    onCommit(d)
  }
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      cancelled.current = true
      commit()
    } else if (e.key === 'Enter') {
      e.preventDefault()
      commit()
    }
  }
  return (
    <span
      className="flex flex-col gap-1 outline-none"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) commit()
      }}
    >
      <input
        aria-label="Start"
        data-in-place=""
        type="date"
        autoFocus
        value={draft.start}
        onChange={(e) => setDraft({ ...draft, start: e.target.value })}
        onKeyDown={onKey}
        className={cn(inputLook, 'tabular-nums')}
      />
      <input
        aria-label="End"
        data-in-place=""
        type="date"
        value={draft.end}
        min={draft.start}
        onChange={(e) => setDraft({ ...draft, end: e.target.value })}
        onKeyDown={onKey}
        className={cn(inputLook, 'tabular-nums')}
      />
    </span>
  )
}
