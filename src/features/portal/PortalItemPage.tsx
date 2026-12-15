import { ArrowLeft, MapPin, Send } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { StatusBadge } from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { addPortalComment, type PortalItemDetail } from '@/data/api'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { timeAgo } from '@/features/notifications/events'
import { ApprovalBadge, DecisionPanel, PersonChip } from './components'
import { usePortalAction, usePortalItem } from './hooks'
import { PortalNotFound } from './PortalProjectPage'
import { useProjectId } from '@/features/projects/ProjectRefRoute'
import { projectRefOf } from '@/lib/projectRef'

function Conversation({ item }: { item: PortalItemDetail }) {
  const [text, setText] = useState('')
  const post = usePortalAction(addPortalComment, 'Message sent to the team')
  return (
    <Card className="gap-4 rounded-3xl">
      <CardHeader>
        <CardTitle className="font-display">Messages</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        {item.comments.length === 0 ? (
          <p className="text-sm text-muted-foreground">No messages yet. Ask a question or leave a note for the team below.</p>
        ) : (
          <ol className="grid gap-4">
            {item.comments.map((c) => (
              <li key={c.id} className={cn('flex gap-3', c.side === 'client' && 'flex-row-reverse')}>
                <PersonChip name={c.authorName} color={c.authorColor} />
                <div
                  className={cn(
                    'min-w-0 max-w-[85%] rounded-2xl px-4 py-3',
                    c.side === 'client' ? 'rounded-tr-sm bg-div-blue/10' : 'rounded-tl-sm bg-muted/70',
                  )}
                >
                  <div className="mb-1 flex flex-wrap items-baseline gap-x-2">
                    <span className="text-sm font-semibold">{c.authorName}</span>
                    {c.side === 'diversified' && <span className="text-xs text-muted-foreground">Diversified</span>}
                    <time dateTime={c.createdAt} className="text-xs text-muted-foreground">
                      {timeAgo(c.createdAt)}
                    </time>
                  </div>
                  <p className="text-sm leading-relaxed whitespace-pre-wrap">{c.body}</p>
                </div>
              </li>
            ))}
          </ol>
        )}
        <form
          className="grid gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            post.mutate([item.id, text], { onSuccess: () => setText('') })
          }}
        >
          <Textarea
            aria-label="Message the team"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Message the Diversified team"
            className="min-h-20"
          />
          <Button type="submit" variant="outline" size="sm" disabled={!text.trim() || post.isPending} className="ml-auto">
            <Send /> Send message
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}

/** /portal/projects/:projectId/items/:itemId */
export function PortalItemPage() {
  const { itemId = '' } = useParams()
  const projectId = useProjectId() ?? ''
  const { data: item, isLoading } = usePortalItem(itemId)

  if (isLoading)
    return (
      <div className="grid gap-6">
        <Skeleton className="h-32 rounded-3xl" />
        <Skeleton className="h-64 rounded-3xl" />
      </div>
    )
  if (!item || item.projectId !== projectId) return <PortalNotFound what="Item" backTo="/portal" />

  return (
    <div className="grid gap-6">
      <Link to={`/portal/projects/${projectRefOf(projectId)}`} className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-link hover:underline">
        <ArrowLeft className="size-4" /> Back to the project
      </Link>

      <div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-sm text-muted-foreground">{item.number}</span>
          {item.isPunch && <span className="text-xs font-semibold text-muted-foreground">Punch item</span>}
          <StatusBadge status={item.status} />
          <ApprovalBadge approval={item.approval} />
        </div>
        <h1 className="mt-2 font-display text-2xl font-bold text-div-navy md:text-3xl dark:text-white">{item.title}</h1>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
          {item.location && (
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-3.5" /> {item.location}
            </span>
          )}
          {item.closedDate ? <span>Closed {formatDate(item.closedDate)}</span> : item.dueDate && <span>Due {formatDate(item.dueDate)}</span>}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="order-2 grid min-w-0 content-start gap-6 lg:order-1">
          {item.description && (
            <Card className="gap-3 rounded-3xl">
              <CardHeader>
                <CardTitle className="font-display">Details</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm leading-relaxed whitespace-pre-wrap">{item.description}</p>
                {item.photos.length > 0 && (
                  <div className="mt-4 grid grid-cols-3 gap-2">
                    {item.photos.map((p) => (
                      <img key={p.id} src={p.url} alt={p.name} className="aspect-square w-full rounded-xl object-cover" />
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}
          <Conversation item={item} />
        </div>
        {item.approval && (
          <div className="order-1 min-w-0 lg:order-2">
            <Card className="gap-3 rounded-3xl lg:sticky lg:top-20">
              <CardHeader>
                <CardTitle className="font-display">Sign off</CardTitle>
              </CardHeader>
              <CardContent>
                <DecisionPanel itemId={item.id} approval={item.approval} />
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </div>
  )
}
