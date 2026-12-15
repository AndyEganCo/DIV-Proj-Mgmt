import { Send } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { sendPortalMessage, type PortalThreadMessage } from '@/data/api'
import { cn } from '@/lib/utils'
import { timeAgo } from '@/features/notifications/events'
import { PersonChip } from '../components'
import { usePortalAction, usePortalMessages } from '../hooks'
import { Section } from './parts'

/** One message as the thread shows it. Both the demo and the beta portal map to this. */
export interface ThreadMessageView {
  id: string
  authorName: string
  /** Under the name: Diversified, or the person's title or company */
  authorLabel: string
  authorColor: string
  body: string
  createdAt: string
  mine: boolean
}

/**
 * The project conversation. Shared by the portal and the team's Client portal
 * tab: your own messages sit on the right.
 */
export function MessageThreadView({
  messages,
  placeholder,
  onSend,
  sending = false,
}: {
  messages: ThreadMessageView[]
  placeholder: string
  /** Resolves once sent, so the box clears only then. Leave out for a read only thread. */
  onSend?: (text: string) => Promise<unknown>
  sending?: boolean
}) {
  const [text, setText] = useState('')
  return (
    <div className="grid gap-4">
      {messages.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted-foreground">No messages yet.</p>
      ) : (
        <ol className="grid gap-4" aria-label="Messages">
          {messages.map((m) => (
            <li key={m.id} className={cn('flex gap-3', m.mine && 'flex-row-reverse')}>
              <PersonChip name={m.authorName} color={m.authorColor} />
              <div className={cn('min-w-0 max-w-[85%] rounded-xl px-4 py-3', m.mine ? 'rounded-tr-sm bg-div-blue/10' : 'rounded-tl-sm bg-muted/70')}>
                <div className="mb-1 flex flex-wrap items-baseline gap-x-2">
                  <span className="text-sm font-semibold">{m.authorName}</span>
                  {m.authorLabel && <span className="text-xs text-muted-foreground">{m.authorLabel}</span>}
                  <time dateTime={m.createdAt} className="text-xs text-muted-foreground">
                    {timeAgo(m.createdAt)}
                  </time>
                </div>
                <p className="text-sm leading-relaxed break-words whitespace-pre-wrap">{m.body}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
      {onSend && (
        <form
          className="grid gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void onSend(text).then(
              () => setText(''),
              () => undefined,
            )
          }}
        >
          <Textarea
            aria-label="Write a message"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={placeholder}
            className="min-h-20"
            maxLength={4000}
          />
          <div className="flex justify-end">
            <Button type="submit" size="sm" disabled={!text.trim() || sending}>
              <Send /> Send
            </Button>
          </div>
        </form>
      )}
    </div>
  )
}

/** The demo portal's conversation, on the demo store. */
export function MessageThread({ projectId, messages, placeholder }: { projectId: string; messages: PortalThreadMessage[]; placeholder: string }) {
  const send = usePortalAction(sendPortalMessage, 'Message sent')
  return (
    <MessageThreadView
      messages={messages.map((m) => ({ ...m, authorLabel: m.side === 'diversified' ? 'Diversified' : m.authorTitle }))}
      placeholder={placeholder}
      onSend={(text) => send.mutateAsync([projectId, text])}
      sending={send.isPending}
    />
  )
}

export function MessagesTab({ projectId }: { projectId: string }) {
  const { data, isLoading } = usePortalMessages(projectId)
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <Section title="Messages with your team">
        {isLoading || !data ? (
          <Skeleton className="h-40 rounded-lg" />
        ) : (
          <MessageThread projectId={projectId} messages={data} placeholder="Ask a question or let the team know something" />
        )}
      </Section>
      <p className="px-1 text-xs text-muted-foreground lg:pt-2">
        Your project manager and coordinator get every message here by email. For a question about one item, reply on that item so it stays with it.
      </p>
    </div>
  )
}
