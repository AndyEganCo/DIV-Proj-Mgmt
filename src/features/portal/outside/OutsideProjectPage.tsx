import { findProjectRef, projectRef, swapProjectSegment } from '@/lib/projectRef'
import { ArrowLeft, ChevronDown, Mail, MapPin } from 'lucide-react'
import { useState } from 'react'
import { Link, Navigate, useLocation, useParams, useSearchParams } from 'react-router'
import { PriorityBadge, StatusBadge } from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { OutsideItem, OutsideMessage, OutsideProject } from '@/data/api'
import { ISSUE_PRIORITIES, ISSUE_STATUSES, type IssuePriority, type IssueStatus } from '@/data/types'
import { daysPast, formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { timeAgo } from '@/features/notifications/events'
import { PersonChip } from '../components'
import { MessageThreadView, type ThreadMessageView } from '../hub/MessagesTab'
import { Empty, Section } from '../hub/parts'
import { useOutsideProject, useOutsideProjects, useSendOutsideMessage } from './hooks'

const TABS = ['overview', 'items', 'messages', 'people'] as const
type Tab = (typeof TABS)[number]

const NAVY = 'var(--color-div-navy)'
const OUTSIDE = 'var(--color-div-blue-deep)'

const isStatus = (s: string): s is IssueStatus => (ISSUE_STATUSES as readonly string[]).includes(s)
const isPriority = (s: string): s is IssuePriority => (ISSUE_PRIORITIES as readonly string[]).includes(s)
const isOpen = (i: OutsideItem) => i.status !== 'Complete' && i.status !== 'Cancelled'

/** Server messages as the shared thread shows them. */
export function threadView(messages: OutsideMessage[]): ThreadMessageView[] {
  return messages.map((m) => ({
    id: m.id,
    authorName: m.authorName,
    authorLabel: m.side === 'diversified' ? 'Diversified' : m.company,
    authorColor: m.side === 'diversified' ? NAVY : OUTSIDE,
    body: m.body,
    createdAt: m.createdAt,
    mine: m.mine,
  }))
}

function NotShared() {
  return (
    <Card className="border-dashed">
      <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
        <h2 className="font-display text-lg font-semibold">Project not found</h2>
        <p className="max-w-sm text-sm text-muted-foreground">
          It may not be shared with you, or the link is wrong. Ask your project manager if you expected to see it.
        </p>
        <Button variant="outline" asChild>
          <Link to="/portal">Back to your projects</Link>
        </Button>
      </CardContent>
    </Card>
  )
}

/** /portal/projects/:projectId on the beta. Tabs live in ?tab= so links can open one. */
export function OutsideProjectPage() {
  const { projectId: segment = '' } = useParams()
  const { pathname, search, hash } = useLocation()
  // The address carries the D365 number. Only the person's own projects are searched, so a
  // guessed number tells them nothing: it lands on the same "not shared" card as any other.
  const { data: mine, isLoading: listLoading } = useOutsideProjects()
  const match = mine ? findProjectRef(mine.map((p) => ({ id: p.id, ref: projectRef(p) })), segment) : null
  if (listLoading && !mine) return <Skeleton className="h-64 rounded-xl" />
  if (match && match.ref !== segment) return <Navigate to={`${swapProjectSegment(pathname, segment, match.ref)}${search}${hash}`} replace />
  return <OutsideProjectView projectId={match?.id ?? segment} />
}

function OutsideProjectView({ projectId }: { projectId: string }) {
  const [params, setParams] = useSearchParams()
  const tab: Tab = (TABS as readonly string[]).includes(params.get('tab') ?? '') ? (params.get('tab') as Tab) : 'overview'
  const { data, isLoading, isError } = useOutsideProject(projectId)

  if (isLoading) return <Skeleton className="h-64 rounded-xl" />
  if (isError || !data) return <NotShared />
  const { project } = data
  const open = data.items.filter(isOpen)

  return (
    <div className="grid gap-4">
      <Link to="/portal" className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Your projects
      </Link>
      <header>
        <div className="font-mono text-xs text-muted-foreground">{project.number}</div>
        <h1 className="font-display text-xl font-bold text-div-navy md:text-2xl dark:text-white">{project.name}</h1>
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
          {project.clientName && <span>{project.clientName}</span>}
          {project.siteAddress && (
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-3.5" /> {project.siteAddress}
            </span>
          )}
        </div>
      </header>
      <Tabs value={tab} onValueChange={(v) => setParams(v === 'overview' ? {} : { tab: v }, { replace: true })}>
        <TabsList className="w-full justify-start overflow-x-auto sm:w-fit">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="items">
            <span className="sm:hidden">Items</span>
            <span className="max-sm:hidden">{data.audience === 'client' ? 'Shared items' : 'Your work'}</span>
            <span className="ml-1 text-muted-foreground">{open.length}</span>
          </TabsTrigger>
          <TabsTrigger value="messages">Messages</TabsTrigger>
          <TabsTrigger value="people">People</TabsTrigger>
        </TabsList>
        <TabsContent value="overview" className="mt-4">
          <Overview data={data} onOpen={(t) => setParams({ tab: t }, { replace: true })} />
        </TabsContent>
        <TabsContent value="items" className="mt-4">
          <Items data={data} />
        </TabsContent>
        <TabsContent value="messages" className="mt-4">
          <Messages projectId={project.id} messages={data.messages} />
        </TabsContent>
        <TabsContent value="people" className="mt-4">
          <People data={data} />
        </TabsContent>
      </Tabs>
    </div>
  )
}

function Overview({ data, onOpen }: { data: OutsideProject; onOpen: (t: Tab) => void }) {
  const open = data.items.filter(isOpen)
  const late = open.filter((i) => i.dueDate && daysPast(i.dueDate) > 0)
  const pm = data.team.find((t) => t.pm)
  const latest = data.messages.at(-1)
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="grid content-start gap-4">
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          <Stat label="Open items" value={open.length} />
          <Stat label="Past due" value={late.length} tone={late.length ? 'late' : undefined} />
          <Stat label="Closed" value={data.items.length - open.length} />
        </div>
        <Section
          title={data.audience === 'client' ? 'Shared items' : 'Your work'}
          count={open.length}
          action={
            data.items.length > 0 && (
              <Button variant="ghost" size="sm" onClick={() => onOpen('items')}>
                See all
              </Button>
            )
          }
        >
          {open.length === 0 ? (
            <Empty>{data.audience === 'client' ? 'Nothing open is shared with you right now.' : 'Nothing open is assigned to you right now.'}</Empty>
          ) : (
            <ul className="grid gap-1">
              {open.slice(0, 5).map((i) => (
                <li key={i.id} className="flex items-center gap-2 rounded-lg px-2 py-2 text-sm">
                  <span className="font-mono text-xs text-muted-foreground">{i.number}</span>
                  <span className="min-w-0 flex-1 truncate">{i.title}</span>
                  {isStatus(i.status) && <StatusBadge status={i.status} />}
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section
          title="Latest message"
          action={
            <Button variant="ghost" size="sm" onClick={() => onOpen('messages')}>
              Open messages
            </Button>
          }
        >
          {latest ? (
            <p className="text-sm">
              <span className="font-semibold">{latest.authorName}</span> <span className="text-muted-foreground">{timeAgo(latest.createdAt)}</span>
              <span className="mt-1 line-clamp-3 block whitespace-pre-wrap text-muted-foreground">{latest.body}</span>
            </p>
          ) : (
            <Empty>No messages yet. Ask your team a question here any time.</Empty>
          )}
        </Section>
      </div>
      <Section title="Your Diversified team" className="content-start">
        {data.team.length === 0 ? (
          <Empty>Your team will show here.</Empty>
        ) : (
          <ul className="grid gap-3">
            {(pm ? [pm, ...data.team.filter((t) => t !== pm)] : data.team).map((t) => (
              <li key={t.email} className="flex items-center gap-3">
                <PersonChip name={t.name} color={NAVY} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{t.name}</div>
                  <div className="truncate text-xs text-muted-foreground">{t.pm ? 'Your project manager' : t.title}</div>
                </div>
                <a href={`mailto:${t.email}`} className="text-link inline-flex items-center gap-1 text-xs hover:underline" aria-label={`Email ${t.name}`}>
                  <Mail className="size-3.5" /> Email
                </a>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  )
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: 'late' }) {
  return (
    <div className="rounded-xl border bg-card px-3 py-2.5">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn('font-display text-2xl font-bold', tone === 'late' && 'text-div-red')}>{value}</div>
    </div>
  )
}

function DueText({ item }: { item: OutsideItem }) {
  if (item.closedDate) return <span>Closed {formatDate(item.closedDate, 'MMM d')}</span>
  if (!item.dueDate) return null
  const late = daysPast(item.dueDate)
  return <span className={cn(late > 0 && 'font-semibold text-div-red')}>{late > 0 ? `${late}d past due` : `Due ${formatDate(item.dueDate, 'MMM d')}`}</span>
}

function Items({ data }: { data: OutsideProject }) {
  const [showClosed, setShowClosed] = useState(false)
  const open = data.items.filter(isOpen)
  const closed = data.items.filter((i) => !isOpen(i))
  const list = showClosed ? data.items : open
  return (
    <Section
      title={data.audience === 'client' ? 'Items shared with you' : 'Work assigned to you'}
      count={list.length}
      action={
        closed.length > 0 && (
          <div className="rounded-lg border p-0.5 text-xs" role="group" aria-label="Which items">
            <button type="button" className={cn('rounded-md px-2.5 py-1', !showClosed && 'bg-muted font-semibold')} onClick={() => setShowClosed(false)}>
              Open
            </button>
            <button type="button" className={cn('rounded-md px-2.5 py-1', showClosed && 'bg-muted font-semibold')} onClick={() => setShowClosed(true)}>
              All
            </button>
          </div>
        )
      }
    >
      {list.length === 0 ? (
        <Empty>{data.audience === 'client' ? 'Nothing is shared with you yet.' : 'Nothing is assigned to you yet.'}</Empty>
      ) : (
        <ul className="grid divide-y">
          {list.map((i) => (
            <ItemRow key={i.id} item={i} />
          ))}
        </ul>
      )}
    </Section>
  )
}

function ItemRow({ item }: { item: OutsideItem }) {
  const [open, setOpen] = useState(false)
  return (
    <li className="py-1">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-start gap-3 rounded-lg px-2 py-2.5 text-left hover:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-mono text-xs text-muted-foreground">{item.number}</span>
            {isStatus(item.status) && <StatusBadge status={item.status} />}
            {isPriority(item.priority) && (item.priority === 'Critical' || item.priority === 'High') && <PriorityBadge priority={item.priority} />}
          </div>
          <div className="mt-1 font-medium">{item.title}</div>
          <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
            {item.location && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="size-3" /> {item.location}
              </span>
            )}
            <DueText item={item} />
            {item.updates.length > 0 && (
              <span>
                {item.updates.length} {item.updates.length === 1 ? 'update' : 'updates'}
              </span>
            )}
          </div>
        </div>
        <ChevronDown className={cn('mt-1 size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="grid gap-3 px-2 pb-3">
          {item.description && <p className="text-sm whitespace-pre-wrap text-muted-foreground">{item.description}</p>}
          {item.updates.length === 0 ? (
            <p className="text-xs text-muted-foreground">No updates shared yet.</p>
          ) : (
            <ol className="grid gap-2" aria-label="Updates">
              {item.updates.map((u) => (
                <li key={u.id} className="rounded-lg bg-muted/60 px-3 py-2">
                  <div className="text-xs text-muted-foreground">
                    <span className="font-semibold text-foreground">{u.authorName}</span> {timeAgo(u.createdAt)}
                  </div>
                  <p className="mt-0.5 text-sm whitespace-pre-wrap">{u.body}</p>
                </li>
              ))}
            </ol>
          )}
          <p className="text-xs text-muted-foreground">Questions about this item? Mention {item.number} in Messages.</p>
        </div>
      )}
    </li>
  )
}

function Messages({ projectId, messages }: { projectId: string; messages: OutsideMessage[] }) {
  const send = useSendOutsideMessage(projectId)
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
      <Section title="Messages with your team">
        <MessageThreadView
          messages={threadView(messages)}
          placeholder="Ask a question or let the team know something"
          onSend={(t) => send.mutateAsync(t)}
          sending={send.isPending}
        />
      </Section>
      <p className="px-1 text-xs text-muted-foreground lg:pt-2">
        Your Diversified project team sees every message here. Everyone invited to this project can read this conversation.
      </p>
    </div>
  )
}

function People({ data }: { data: OutsideProject }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Section title="Diversified" count={data.team.length}>
        {data.team.length === 0 ? (
          <Empty>Your team will show here.</Empty>
        ) : (
          <ul className="grid gap-3">
            {data.team.map((t) => (
              <li key={t.email} className="flex items-center gap-3">
                <PersonChip name={t.name} color={NAVY} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{t.name}</div>
                  <div className="truncate text-xs text-muted-foreground">{t.title || t.role}</div>
                </div>
                <a href={`mailto:${t.email}`} className="text-link truncate text-xs hover:underline">
                  {t.email}
                </a>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title={data.audience === 'client' ? 'Invited to this project' : 'Your company on this project'} count={data.people.length}>
        <ul className="grid gap-3">
          {data.people.map((p, i) => (
            <li key={`${p.name}-${i}`} className="flex items-center gap-3">
              <PersonChip name={p.name} color={OUTSIDE} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">
                  {p.name}
                  {p.me && <span className="ml-1.5 text-xs font-normal text-muted-foreground">(you)</span>}
                </div>
                <div className="truncate text-xs text-muted-foreground">
                  {p.company}
                  {data.audience === 'client' && ` · ${p.audience === 'client' ? 'Client' : 'Contractor'}`}
                </div>
              </div>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">Need someone else added? Ask your project manager in Messages.</p>
      </Section>
    </div>
  )
}
