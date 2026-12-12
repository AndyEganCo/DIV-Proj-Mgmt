import { format, parseISO } from 'date-fns'
import { Link } from 'react-router'
import { DivMark } from '@/components/DivMark'
import type { OutboxMessage } from '@/data/types'
import { actionLabel, EMAIL_FROM, messageKind } from './linkLabel'

/** What the email will look like in Outlook: Diversified branded, one clear button. */
export function EmailPreview({ message }: { message: OutboxMessage }) {
  const digest = !!message.digestItems
  return (
    <div className="overflow-hidden rounded-2xl border bg-card text-card-foreground shadow-sm">
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 border-b bg-muted/40 px-4 py-3 text-xs">
        <dt className="text-muted-foreground">From</dt>
        <dd className="truncate">{EMAIL_FROM}</dd>
        <dt className="text-muted-foreground">To</dt>
        <dd className="break-words">{message.to.join('; ')}</dd>
        <dt className="text-muted-foreground">Subject</dt>
        <dd className="font-semibold">{message.subject}</dd>
        <dt className="text-muted-foreground">Sent</dt>
        <dd>{format(parseISO(message.createdAt), 'EEE, MMM d, h:mm a')}</dd>
      </dl>

      <div className="bg-muted/30 p-3 sm:p-6">
        <div className="mx-auto max-w-xl overflow-hidden rounded-2xl bg-background shadow-sm ring-1 ring-border">
          <div className="bg-div-hero flex items-center gap-2 px-6 py-4 text-white">
            <DivMark className="size-7" />
            <div className="leading-tight">
              <div className="font-display text-sm font-bold tracking-wide">Diversified</div>
              <div className="text-[11px] text-white/60">Project Hub</div>
            </div>
          </div>
          <div className="bg-div-gradient h-1" />
          <div className="space-y-4 px-6 py-6">
            <div className="text-xs font-semibold tracking-wider text-div-blue-deep uppercase dark:text-div-blue">
              {messageKind(message)}
            </div>
            <h3 className="font-display text-lg leading-snug font-bold text-div-navy dark:text-white">{message.subject}</h3>
            <p className="text-sm leading-relaxed text-foreground/80">{message.body}</p>
            {digest && (
              <ul className="divide-y rounded-xl border text-sm">
                {message.digestItems!.map((item, i) => (
                  <li key={i} className="px-4 py-2.5">
                    <Link to={item.link} className="text-link hover:underline">
                      {item.title}
                    </Link>
                    {item.meta && <div className="mt-0.5 text-xs text-muted-foreground">{item.meta}</div>}
                  </li>
                ))}
              </ul>
            )}
            <Link
              to={message.link}
              className="bg-div-gradient inline-flex items-center rounded-full px-6 py-2.5 text-sm font-semibold text-white shadow-sm hover:brightness-110"
            >
              {actionLabel(message.link, digest)}
            </Link>
          </div>
          <div className="border-t px-6 py-4 text-[11px] leading-relaxed text-muted-foreground">
            You get this because you are on this work in Project Hub. Change how you hear from us in your notification settings.
            <br />
            Diversified, Project Hub
          </div>
        </div>
      </div>
    </div>
  )
}
