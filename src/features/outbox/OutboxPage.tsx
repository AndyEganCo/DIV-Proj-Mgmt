import { projectRef } from '@/lib/projectRef'
import { Mail, MessagesSquare, Send } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { NotificationEvent, OutboxMessage } from '@/data/types'
import { EVENT_META, timeAgo } from '@/features/notifications/events'
import { digestLabel } from './linkLabel'
import { useOutbox, useSendDailyDigest } from '@/features/notifications/hooks'
import { useProjects } from '@/features/projects/hooks'
import { cn } from '@/lib/utils'
import { EmailPreview } from './EmailPreview'
import { TeamsPreview } from './TeamsPreview'

type ChannelFilter = 'all' | OutboxMessage['channel']
const PAGE = 40

export function OutboxPage() {
  const [channel, setChannel] = useState<ChannelFilter>('all')
  const [event, setEvent] = useState<NotificationEvent | ''>('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [limit, setLimit] = useState(PAGE)
  const { data: messages = [], isLoading } = useOutbox({ channel: channel === 'all' ? undefined : channel, event: event || undefined })
  const { data: projects = [] } = useProjects()
  const digest = useSendDailyDigest()

  const selected = messages.find((m) => m.id === selectedId) ?? messages[0]
  const projectLabel = (m: OutboxMessage) => {
    const seg = m.link.match(/^\/projects\/([^/?#]+)/)?.[1]
    const p = projects.find((x) => x.id === seg || projectRef(x) === seg)
    return p ? `${p.code} ${p.name}` : undefined
  }
  const preview = (m: OutboxMessage) =>
    m.channel === 'email' ? <EmailPreview message={m} /> : <TeamsPreview message={m} projectLabel={projectLabel(m)} />

  return (
    <div>
      <PageHeader
        title="Email and Teams outbox"
        highlight="outbox"
        description="Every email and Teams post Project Hub sent. In the demo nothing leaves the building."
        actions={
          <Button
            disabled={digest.isPending}
            onClick={async () => {
              const sent = await digest.mutateAsync()
              toast.success(sent ? `Sent ${sent} daily ${sent === 1 ? 'digest' : 'digests'}` : 'No one on a daily digest has updates')
            }}
          >
            <Send /> Send daily digests
          </Button>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs value={channel} onValueChange={(v) => { setChannel(v as ChannelFilter); setSelectedId(null); setLimit(PAGE) }}>
          <TabsList>
            <TabsTrigger value="all">All</TabsTrigger>
            <TabsTrigger value="email">
              <Mail /> Email
            </TabsTrigger>
            <TabsTrigger value="teams">
              <MessagesSquare /> Teams
            </TabsTrigger>
          </TabsList>
        </Tabs>
        <SearchSelect
          aria-label="Event"
          value={event}
          onChange={(e) => { setEvent(e.target.value as NotificationEvent | ''); setSelectedId(null); setLimit(PAGE) }}
          className="min-w-44"
        >
          <SearchSelectOption value="">All events</SearchSelectOption>
          {(Object.keys(EVENT_META) as NotificationEvent[]).map((e) => (
            <SearchSelectOption key={e} value={e}>
              {EVENT_META[e].label}
            </SearchSelectOption>
          ))}
        </SearchSelect>
        <span className="text-sm text-muted-foreground">{messages.length} messages</span>
      </div>

      {isLoading ? (
        <Skeleton className="h-96 rounded-3xl" />
      ) : messages.length === 0 ? (
        <Card className="rounded-3xl border-dashed">
          <CardContent className="py-14 text-center text-sm text-muted-foreground">Nothing sent for this filter yet. Log or update an issue and it shows up here.</CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <Card className="min-w-0 gap-0 self-start rounded-3xl p-2">
            <ul className="space-y-0.5" aria-label="Sent messages">
              {messages.slice(0, limit).map((m) => {
                const active = selected?.id === m.id
                const Icon = m.channel === 'email' ? Mail : MessagesSquare
                return (
                  <li key={m.id}>
                    <button
                      type="button"
                      aria-current={active || undefined}
                      onClick={() => setSelectedId(m.id)}
                      className={cn(
                        'flex w-full items-start gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none',
                        active && 'bg-div-blue/10 ring-1 ring-div-blue/40 hover:bg-div-blue/10',
                      )}
                    >
                      <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                        <Icon className="size-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold">{m.subject}</span>
                        <span className="block truncate text-xs text-muted-foreground">To {m.to.join(', ')}</span>
                        <span className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                          <span>{digestLabel(m)}</span>
                          <span aria-hidden>·</span>
                          <time dateTime={m.createdAt}>{timeAgo(m.createdAt)}</time>
                        </span>
                      </span>
                    </button>
                    {active && <div className="px-1 pt-2 pb-3 lg:hidden">{preview(m)}</div>}
                  </li>
                )
              })}
            </ul>
            {messages.length > limit && (
              <Button variant="ghost" size="sm" className="mt-1 w-full" onClick={() => setLimit((l) => l + PAGE)}>
                Show {Math.min(PAGE, messages.length - limit)} more
              </Button>
            )}
          </Card>
          {selected && (
            <div className="hidden lg:block">
              <div className="sticky top-20">{preview(selected)}</div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
