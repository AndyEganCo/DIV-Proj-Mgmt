import { canonicalProjectPath } from '@/lib/projectRef'
import { useNavigate } from 'react-router'
import type { Notification } from '@/data/types'
import { cn } from '@/lib/utils'
import { EVENT_META, timeAgo, TONE_CLASS } from './events'
import { useMarkRead } from './hooks'

/** One notice. Clicking marks it read and opens its link. */
export function NotificationItem({ n, compact, onOpen }: { n: Notification; compact?: boolean; onOpen?: () => void }) {
  const navigate = useNavigate()
  const markRead = useMarkRead()
  const meta = EVENT_META[n.event]
  const Icon = meta.icon
  return (
    <button
      type="button"
      onClick={() => {
        if (!n.read) markRead.mutate(n.id)
        onOpen?.()
        navigate(canonicalProjectPath(n.link))
      }}
      className={cn(
        'group flex w-full items-start gap-3 text-left transition-colors hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none',
        compact ? 'rounded-xl px-3 py-2.5' : 'rounded-2xl px-4 py-3',
        !n.read && 'bg-div-blue/5 dark:bg-div-blue/10',
      )}
    >
      <span className={cn('mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full', TONE_CLASS[meta.tone])} aria-hidden>
        <Icon className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn('block text-sm leading-snug', n.read ? 'font-medium text-foreground/80' : 'font-semibold')}>{n.title}</span>
        <span className={cn('mt-0.5 block text-sm text-muted-foreground', compact && 'line-clamp-1')}>{n.body}</span>
        {n.detail && <span className={cn('mt-0.5 block text-sm text-foreground/70', compact ? 'line-clamp-1' : 'line-clamp-3')}>{n.detail}</span>}
        <span className="mt-1 flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
          {n.context ? <span className="truncate">{n.context}</span> : <span>{meta.label}</span>}
          <span aria-hidden>·</span>
          <time dateTime={n.createdAt} className="shrink-0">
            {timeAgo(n.createdAt)}
          </time>
        </span>
      </span>
      {!n.read && <span className="mt-2 size-2.5 shrink-0 rounded-full bg-div-blue" aria-label="Unread" />}
    </button>
  )
}
