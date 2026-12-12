import { formatDistance, parseISO } from 'date-fns'
import { useState, type ReactNode } from 'react'
import { initials, UserAvatar } from '@/components/UserAvatar'
import { Textarea } from '@/components/ui/textarea'
import type { Contact, User } from '@/data/types'
import { now } from '@/lib/dates'
import { cn } from '@/lib/utils'

export function FieldLabel({ children, htmlFor }: { children: ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-1 block text-xs font-semibold tracking-wide text-muted-foreground uppercase">
      {children}
    </label>
  )
}

/** Avatar for a user, or a lavender initials chip for an outside contact. */
export function PersonAvatar({ person, className }: { person: User | Contact | undefined; className?: string }) {
  if (!person) return <span className={cn('inline-flex size-8 shrink-0 rounded-full bg-muted', className)} />
  if ('avatarColor' in person) return <UserAvatar user={person} className={className} />
  return (
    <span
      title={person.name}
      className={cn('inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-div-lavender text-xs font-semibold text-div-navy', className)}
    >
      {initials(person.name)}
    </span>
  )
}

export function TimeAgo({ at }: { at: string }) {
  const d = parseISO(at)
  return (
    <time dateTime={at} title={d.toLocaleString()} className="text-xs text-muted-foreground">
      {formatDistance(d, now(), { addSuffix: true })}
    </time>
  )
}

/** A textarea that saves when it loses focus, if the text changed. Give it key={value} so it resets when the saved value changes. */
export function BlurSaveTextarea({
  id,
  value,
  onSave,
  placeholder,
  className,
  'aria-label': ariaLabel,
}: {
  id?: string
  value: string
  onSave: (v: string) => void
  placeholder?: string
  className?: string
  'aria-label'?: string
}) {
  const [draft, setDraft] = useState(value)
  return (
    <Textarea
      id={id}
      aria-label={ariaLabel}
      value={draft}
      placeholder={placeholder}
      className={cn('min-h-16 text-sm', className)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft.trim() !== value.trim()) onSave(draft.trim())
      }}
    />
  )
}
