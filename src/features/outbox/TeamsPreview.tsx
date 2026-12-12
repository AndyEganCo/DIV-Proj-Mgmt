import { format, parseISO } from 'date-fns'
import { Hash } from 'lucide-react'
import { Link } from 'react-router'
import { DivMark } from '@/components/DivMark'
import type { OutboxMessage } from '@/data/types'
import { EVENT_META } from '@/features/notifications/events'
import { actionLabel } from './linkLabel'

/** What the post will look like in Teams: an Adaptive Card from the Project Hub app. */
export function TeamsPreview({ message, projectLabel }: { message: OutboxMessage; projectLabel?: string }) {
  const digest = !!message.digestItems
  const facts: [string, string][] = [
    ['Event', digest ? 'Daily digest' : EVENT_META[message.event].label],
    ...(projectLabel ? ([['Project', projectLabel]] as [string, string][]) : []),
    ['For', message.to.join(', ')],
  ]
  return (
    <div className="overflow-hidden rounded-2xl border bg-card text-card-foreground shadow-sm">
      <div className="flex items-center gap-2 border-b bg-muted/40 px-4 py-3 text-sm">
        <Hash className="size-4 shrink-0 text-muted-foreground" />
        <span className="truncate font-semibold">{projectLabel ? `${projectLabel.split(' ')[0]} project team` : 'Project Hub'}</span>
        <span className="shrink-0 text-muted-foreground">/ General</span>
      </div>
      <div className="flex gap-3 p-4 sm:p-6">
        <span className="bg-div-hero flex size-9 shrink-0 items-center justify-center rounded-lg text-white">
          <DivMark className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-semibold">Project Hub</span>
            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">App</span>
            <span className="text-xs text-muted-foreground">{format(parseISO(message.createdAt), 'MMM d h:mm a')}</span>
          </div>
          <div className="mt-2 max-w-md overflow-hidden rounded-xl border bg-background shadow-sm">
            <div className="bg-div-gradient h-1" />
            <div className="space-y-3 p-4">
              <div className="flex items-center gap-2">
                <DivMark className="size-5 text-div-navy dark:text-white" />
                <span className="text-xs font-semibold text-muted-foreground">Diversified Project Hub</span>
              </div>
              <div className="text-base leading-snug font-bold">{message.subject}</div>
              <p className="text-sm text-foreground/80">{message.body}</p>
              {digest && (
                <ul className="list-disc space-y-1 pl-5 text-sm">
                  {message.digestItems!.map((item, i) => (
                    <li key={i}>{item.title}</li>
                  ))}
                </ul>
              )}
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-xs">
                {facts.map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="font-semibold">{k}</dt>
                    <dd className="text-muted-foreground">{v}</dd>
                  </div>
                ))}
              </dl>
              <div className="flex flex-wrap gap-2 border-t pt-3">
                <Link to={message.link} className="rounded-md border px-3 py-1.5 text-sm font-semibold hover:bg-muted">
                  {actionLabel(message.link, digest)}
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
