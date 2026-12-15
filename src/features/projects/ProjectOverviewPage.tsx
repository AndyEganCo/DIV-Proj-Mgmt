import { formatDistanceStrict, parseISO } from 'date-fns'
import {
  ArrowRight,
  Check,
  CircleDot,
  FileText,
  Folder,
  FolderOpen,
  Mail,
  MessageSquare,
  Package,
  PencilLine,
  Phone,
  Plus,
  RefreshCw,
} from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { PastDueBadge, PriorityBadge } from '@/components/StatusBadge'
import { initials, UserAvatar } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { PERSON_ROLE_LABEL, type ActivityItem, type KeyDate, type ProjectOverview } from '@/data/api'
import type { IssueStatus } from '@/data/types'
import { formatDate, now } from '@/lib/dates'
import { cn, joinParts } from '@/lib/utils'
import { AssistantCard } from '../assistant/AssistantCard'
import { ChecklistProgressCard } from '../checklists/ChecklistProgressCard'
import { DrawingProgressCard } from '../drawings/DrawingProgressCard'
import { D365ProjectCard } from '../equipment/D365ProjectCard'
import { ClientActionItemsCard, FinancialsCard, ProjectStatusStrip, ScheduleCard } from '../status-report/OverviewCards'
import { useMyProjectFocus, useProjectOverview } from './hooks'
import { STAGE_LABEL, STAGES } from './stage'
import { useProjectId } from '@/features/projects/ProjectRefRoute'
import { projectRefOf } from '@/lib/projectRef'

/** Bar segment colors. Status colors only, matching StatusBadge. */
const STATUS_BAR: Record<IssueStatus, string> = {
  'Not Started': 'bg-muted-foreground/40',
  'In Progress': 'bg-div-blue',
  'Waiting on Info': 'bg-div-orange',
  'On Hold': 'bg-div-plum',
  Complete: 'bg-div-capri',
  Cancelled: 'bg-muted-foreground/15',
}

const ago = (iso: string) => formatDistanceStrict(parseISO(iso), now(), { addSuffix: true })

export function ProjectOverviewPage() {
  const projectId = useProjectId()
  const { data, isLoading } = useProjectOverview(projectId)
  const { data: focus = 'general' } = useMyProjectFocus(projectId)
  if (isLoading) return <OverviewSkeleton />
  if (!data) return <p className="text-sm text-muted-foreground">Project not found.</p>
  const base = `/projects/${projectRefOf(data.project.id)}`

  // Not everyone needs every card. Money and D365 detail are for PMs and leadership,
  // the field sees its checklists and drawings first.
  const showMoney = focus === 'pm' || focus === 'leadership'
  const fieldFirst = focus === 'field' || focus === 'engineering'
  return (
    <div className="space-y-6">
      <Hero data={data} />
      <Stats data={data} base={base} />
      <ProjectStatusStrip projectId={data.project.id} />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="min-w-0 space-y-6 lg:col-span-2">
          <IssuesByStatus data={data} base={base} />
          <PastDueList data={data} base={base} />
          {fieldFirst && <ChecklistProgressCard projectId={data.project.id} />}
          <ScheduleCard projectId={data.project.id} />
          {focus !== 'field' && <ClientActionItemsCard projectId={data.project.id} />}
          {showMoney && <FinancialsCard projectId={data.project.id} />}
          <RecentActivity items={data.recentActivity} base={base} />
          <SlotCards data={data} base={base} />
        </div>
        <div className="min-w-0 space-y-6">
          <DrawingProgressCard projectId={data.project.id} />
          <AssistantCard projectId={data.project.id} />
          {focus !== 'field' && <D365ProjectCard projectId={data.project.id} />}
          {!fieldFirst && <ChecklistProgressCard projectId={data.project.id} />}
          <People data={data} />
          <SharePointCard data={data} />
        </div>
      </div>
    </div>
  )
}

// ---------- Hero: D365 record, stage tracker, key dates ----------

function Hero({ data }: { data: ProjectOverview }) {
  const { d365, stageIndex } = data
  return (
    <section className="rounded-xl border bg-card p-5 sm:p-6" aria-label="Project status">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Current stage</div>
          <div className="font-display text-xl font-bold sm:text-2xl">
            <span className="text-div-navy dark:text-white">{STAGE_LABEL[data.project.stage]}</span>
            <span className="ml-2 text-sm font-medium text-muted-foreground">
              Stage {stageIndex + 1} of {STAGES.length}
            </span>
          </div>
        </div>
        <D365Badge d365={d365} />
      </div>

      <StageTracker stageIndex={stageIndex} />

      <dl className="mt-5 grid gap-2 sm:mt-6 sm:grid-cols-3 sm:gap-3">
        {data.keyDates.map((d) => (
          <KeyDateTile key={d.key} d={d} />
        ))}
      </dl>
    </section>
  )
}

function D365Badge({ d365 }: { d365: ProjectOverview['d365'] }) {
  return (
    <div className="max-w-full rounded-lg border bg-muted/50 px-3.5 py-2.5 text-xs">
      <div className="flex items-center gap-1.5 font-semibold">
        <RefreshCw className="size-3.5 text-muted-foreground" aria-hidden />
        Synced from D365
        <span className="font-normal text-muted-foreground">· {ago(d365.lastSyncedAt)}</span>
      </div>
      <div className="mt-1 truncate text-muted-foreground">
        <span className="font-semibold text-foreground">{d365.projectNumber}</span> · {d365.client}
      </div>
      <div className="truncate text-muted-foreground">{d365.site}</div>
    </div>
  )
}

function StageTracker({ stageIndex }: { stageIndex: number }) {
  return (
    <ol className="mt-6 grid grid-cols-6 gap-1.5 sm:gap-2" aria-label="Stage tracker">
      {STAGES.map((s, i) => {
        const done = i < stageIndex
        const current = i === stageIndex
        return (
          <li key={s} className="min-w-0" aria-current={current ? 'step' : undefined}>
            <div
              className={cn(
                'h-1.5 rounded-full',
                done && 'bg-div-blue-deep dark:bg-div-blue',
                current && 'bg-div-blue',
                !done && !current && 'bg-muted',
              )}
            />
            <div
              className={cn(
                'mt-2 hidden items-center gap-1 truncate text-xs sm:flex',
                current ? 'font-semibold text-foreground' : 'text-muted-foreground',
              )}
            >
              {done && <Check className="size-3 shrink-0 text-div-blue-deep dark:text-div-blue" aria-hidden />}
              {current && <CircleDot className="size-3 shrink-0 text-div-blue" aria-hidden />}
              <span className="truncate">{STAGE_LABEL[s]}</span>
            </div>
            <span className="sr-only">
              {STAGE_LABEL[s]}, {done ? 'done' : current ? 'current' : 'upcoming'}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

function KeyDateTile({ d }: { d: KeyDate }) {
  const rel = d.daysToGo === 0 ? 'Today' : d.daysToGo > 0 ? `${d.daysToGo} days to go` : `${-d.daysToGo} days ago`
  return (
    <div className="flex min-w-0 items-center justify-between gap-2 rounded-lg border px-3 py-2 sm:block sm:px-4 sm:py-3">
      <dt className="min-w-0 text-xs font-medium text-muted-foreground">{d.label}</dt>
      <dd className="flex shrink-0 flex-wrap items-baseline justify-end gap-x-2 sm:mt-0.5 sm:justify-between">
        <span className="text-sm font-semibold sm:text-base">{formatDate(d.date)}</span>
        <span className="text-xs text-muted-foreground">{rel}</span>
      </dd>
    </div>
  )
}

// ---------- Big numbers ----------

export function Stats({ data, base }: { data: ProjectOverview; base: string }) {
  const { stats } = data
  const tiles: { label: string; value: number; note: string; tone?: 'red' | 'capri' }[] = [
    { label: 'Open issues', value: stats.open, note: `${stats.total} logged in total` },
    { label: 'Past due', value: stats.pastDue, note: stats.pastDue ? 'Need a new date or an owner' : 'Nothing past due', tone: stats.pastDue ? 'red' : undefined },
    { label: 'Critical', value: stats.critical, note: stats.critical ? 'Open at critical priority' : 'No open critical items', tone: stats.critical ? 'red' : undefined },
    { label: 'Closed this week', value: stats.closedThisWeek, note: 'Last 7 days', tone: stats.closedThisWeek ? 'capri' : undefined },
  ]
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
      {tiles.map((t) => (
        <Link key={t.label} to={`${base}/issues`} className="group rounded-xl focus-visible:outline-2">
          <Card className="h-full gap-1 px-4 py-4 transition-colors group-hover:border-div-blue sm:px-5">
            <div className="text-xs font-medium text-muted-foreground">{t.label}</div>
            <div
              className={cn(
                'font-display text-2xl font-bold tabular-nums text-div-navy sm:text-3xl dark:text-white',
                t.tone === 'red' && 'text-div-red dark:text-div-red',
                t.tone === 'capri' && 'text-[#00776f] dark:text-div-capri',
              )}
            >
              {t.value}
            </div>
            <div className="text-xs text-muted-foreground">{t.note}</div>
          </Card>
        </Link>
      ))}
    </div>
  )
}

// ---------- Issues ----------

export function SectionCard({ title, action, children, className }: { title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Card className={cn('gap-4', className)}>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="font-display text-base">{title}</CardTitle>
        {action}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  )
}

function ViewLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="flex shrink-0 items-center gap-1 text-xs font-semibold text-link hover:underline">
      {children} <ArrowRight className="size-3" aria-hidden />
    </Link>
  )
}

export function IssuesByStatus({ data, base }: { data: ProjectOverview; base: string }) {
  const total = data.stats.total
  const counts = data.statusCounts.filter((s) => s.count > 0)
  return (
    <SectionCard title="Issues by status" action={<ViewLink to={`${base}/issues`}>All issues</ViewLink>}>
      {total === 0 ? (
        <p className="text-sm text-muted-foreground">No issues logged yet.</p>
      ) : (
        <>
          <div className="flex h-4 overflow-hidden rounded-full bg-muted" role="img" aria-label={counts.map((s) => `${s.status} ${s.count}`).join(', ')}>
            {counts.map((s) => (
              <div key={s.status} className={cn('h-full', STATUS_BAR[s.status])} style={{ width: `${(s.count / total) * 100}%` }} title={`${s.status}: ${s.count}`} />
            ))}
          </div>
          <ul className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
            {data.statusCounts.map((s) => (
              <li key={s.status} className="flex items-center gap-2 text-sm">
                <span className={cn('size-2.5 shrink-0 rounded-full', STATUS_BAR[s.status])} aria-hidden />
                <span className="min-w-0 flex-1 truncate text-muted-foreground">{s.status}</span>
                <span className="font-semibold tabular-nums">{s.count}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </SectionCard>
  )
}

export function PastDueList({ data, base }: { data: ProjectOverview; base: string }) {
  const items = data.topPastDue
  return (
    <SectionCard
      title="Most past due"
      action={data.stats.pastDue > items.length ? <ViewLink to={`${base}/issues`}>{data.stats.pastDue} past due</ViewLink> : undefined}
    >
      {items.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Check className="size-4 text-div-capri" aria-hidden /> Every open issue is on schedule.
        </p>
      ) : (
        <ul className="-my-2 divide-y">
          {items.map((i) => (
            <li key={i.id}>
              <Link to={`${base}/issues/${i.id}`} className="-mx-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl px-2 py-2.5 hover:bg-muted/60">
                <span className="w-14 shrink-0 font-mono text-xs text-muted-foreground">{i.number}</span>
                <span className="min-w-0 flex-1 basis-40 truncate text-sm font-medium">{i.title}</span>
                <span className="flex items-center gap-2">
                  <PastDueBadge days={i.daysPastDue} />
                  <PriorityBadge priority={i.priority} />
                  <UserAvatar user={i.assignee} className="size-6 text-[10px]" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  )
}

const ACTIVITY_ICON: Record<ActivityItem['kind'], typeof Plus> = {
  created: Plus,
  status: Check,
  updated: PencilLine,
  commented: MessageSquare,
}

export function RecentActivity({ items, base }: { items: ActivityItem[]; base: string }) {
  return (
    <SectionCard title="Recent activity">
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">No activity yet.</p>
      ) : (
        <ol className="space-y-4">
          {items.map((a) => {
            const Icon = ACTIVITY_ICON[a.kind]
            return (
              <li key={a.id} className="flex gap-3">
                <div className="relative">
                  <UserAvatar user={a.actor} className="size-8" />
                  <span className="absolute -right-1 -bottom-1 flex size-4 items-center justify-center rounded-full bg-card ring-1 ring-border">
                    <Icon className="size-2.5 text-div-blue-deep dark:text-div-blue" aria-hidden />
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm">
                    <span className="font-semibold">{a.actor?.name ?? 'Someone'}</span> {a.summary}
                  </div>
                  {a.issueId && (
                    <Link to={`${base}/issues/${a.issueId}`} className="block truncate text-sm text-muted-foreground hover:text-link hover:underline">
                      {a.issueTitle}
                    </Link>
                  )}
                  <time dateTime={a.at} className="text-xs text-muted-foreground sm:hidden">
                    {ago(a.at)}
                  </time>
                </div>
                <time dateTime={a.at} className="hidden shrink-0 text-xs whitespace-nowrap text-muted-foreground sm:block">
                  {ago(a.at)}
                </time>
              </li>
            )
          })}
        </ol>
      )}
    </SectionCard>
  )
}

// ---------- People ----------

/** People shown before "Show all". The PM and leads come first in the data. */
const TEAM_PREVIEW = 6

function People({ data }: { data: ProjectOverview }) {
  const { team, clientContacts } = data.people
  const [showAll, setShowAll] = useState(false)
  const shown = showAll ? team : team.slice(0, TEAM_PREVIEW)
  return (
    <SectionCard title="Team and key people" action={<ViewLink to="/schedule">Team schedule</ViewLink>}>
      <ul className="space-y-3" aria-label="Team and key people">
        {shown.map((p) => (
          <li key={p.user.id} className="flex items-center gap-3">
            <UserAvatar user={p.user} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{p.user.name}</div>
              <div className="mt-0.5 flex flex-wrap gap-1">
                {p.roles.map((r) => (
                  <span
                    key={r}
                    className={cn(
                      'rounded-md px-1.5 py-0.5 text-[11px] font-semibold',
                      r === 'pm' ? 'bg-div-navy text-white dark:bg-div-blue dark:text-div-midnight' : 'bg-secondary text-secondary-foreground',
                    )}
                  >
                    {PERSON_ROLE_LABEL[r]}
                  </span>
                ))}
              </div>
            </div>
            <ContactLinks name={p.user.name} email={p.user.email} phone={p.user.phone} />
          </li>
        ))}
      </ul>
      {team.length > TEAM_PREVIEW && (
        <Button variant="ghost" size="sm" className="mt-2 -ml-3" onClick={() => setShowAll((v) => !v)} aria-expanded={showAll}>
          {showAll ? 'Show fewer' : `Show all ${team.length} people`}
        </Button>
      )}
      <div className="mt-5 border-t pt-4">
        <div className="mb-3 text-xs font-semibold tracking-wider text-muted-foreground uppercase">Client contacts</div>
        {clientContacts.length === 0 ? (
          <p className="text-sm text-muted-foreground">No client contacts yet.</p>
        ) : (
          <ul className="space-y-3" aria-label="Client contacts">
            {clientContacts.map((c) => (
              <li key={c.id} className="flex items-center gap-3">
                <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-div-lavender text-xs font-semibold text-div-navy">
                  {initials(c.name)}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">
                    {c.name}
                    {c.portal && <span className="ml-1.5 rounded-md bg-div-plum/10 px-1.5 py-0.5 text-[11px] font-semibold text-div-plum">Portal</span>}
                  </div>
                  <div className="truncate text-xs text-muted-foreground">
                    {joinParts([c.role, c.company])}
                  </div>
                </div>
                <ContactLinks name={c.name} email={c.email} phone={c.phone ?? undefined} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </SectionCard>
  )
}

function ContactLinks({ name, email, phone }: { name: string; email: string; phone?: string }) {
  const btn = 'rounded-full p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground'
  return (
    <div className="flex shrink-0 items-center">
      <a href={`mailto:${email}`} className={btn} aria-label={`Email ${name}`} title={email}>
        <Mail className="size-4" />
      </a>
      {phone ? (
        <a href={`tel:${phone.replace(/[^0-9+]/g, '')}`} className={btn} aria-label={`Call ${name}, ${phone}`} title={phone}>
          <Phone className="size-4" />
        </a>
      ) : (
        <span className="size-7" aria-hidden />
      )}
    </div>
  )
}

// ---------- SharePoint and future slots ----------

function SharePointCard({ data }: { data: ProjectOverview }) {
  const { sharePoint } = data
  return (
    <SectionCard
      title="Files in SharePoint"
      action={
        <a href={sharePoint.url} target="_blank" rel="noreferrer" className="flex shrink-0 items-center gap-1 text-xs font-semibold text-link hover:underline">
          Open <ArrowRight className="size-3" aria-hidden />
        </a>
      }
    >
      <div className="space-y-4">
        {sharePoint.folders.map((f) => (
          <div key={f.name}>
            <div className="flex items-center gap-2 text-sm font-semibold">
              {f.files.length ? <FolderOpen className="size-4 shrink-0 text-div-blue-deep dark:text-div-blue" aria-hidden /> : <Folder className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
              <a href={f.url} target="_blank" rel="noreferrer" title={f.path} className="min-w-0 flex-1 truncate hover:text-link hover:underline">
                {f.label} <span className="font-mono text-xs font-normal text-muted-foreground">{f.name}</span>
              </a>
              <span className="shrink-0 text-xs font-normal text-muted-foreground">
                {f.files.length} {f.files.length === 1 ? 'file' : 'files'}
              </span>
            </div>
            {f.files.length === 0 ? (
              <p className="mt-1 pl-6 text-xs text-muted-foreground">Empty for now</p>
            ) : (
              <ul className="mt-1.5 space-y-1 pl-6">
                {f.files.slice(0, 3).map((file) => (
                  <li key={file.name} className="flex items-center gap-2 text-xs">
                    <FileText className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="min-w-0 flex-1 truncate">{file.name}</span>
                    <span className="shrink-0 text-muted-foreground">{formatDate(file.modifiedAt.slice(0, 10), 'MMM d')}</span>
                  </li>
                ))}
                {f.files.length > 3 && <li className="text-xs text-muted-foreground">{f.files.length - 3} more</li>}
              </ul>
            )}
          </div>
        ))}
      </div>
    </SectionCard>
  )
}

function SlotCards({ data, base }: { data: ProjectOverview; base: string }) {
  const { shipping, documents } = data
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4">
      <Link to={`${base}/shipping`} className="group rounded-3xl">
        <Card className="h-full gap-1 rounded-3xl px-4 py-4 transition-colors group-hover:border-div-blue sm:px-5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            <Package className="size-3.5" aria-hidden /> Shipments
          </div>
          {shipping.purchaseOrders === 0 ? (
            <>
              <div className="font-display text-3xl font-bold text-muted-foreground">0</div>
              <p className="text-xs text-muted-foreground">No POs yet. They sync from D365 at procurement.</p>
            </>
          ) : (
            <>
              <div className="font-display text-3xl font-bold tabular-nums">{shipping.open}</div>
              <div className="text-xs text-muted-foreground">not yet delivered</div>
              {shipping.delayed > 0 && <div className="text-xs font-semibold text-div-red">{shipping.delayed} delayed</div>}
              {shipping.nextEta && <div className="text-xs text-muted-foreground">Next ETA {formatDate(shipping.nextEta, 'MMM d')}</div>}
            </>
          )}
        </Card>
      </Link>
      <Link to={`${base}/documents`} className="group rounded-3xl">
        <Card className="h-full gap-1 rounded-3xl px-4 py-4 transition-colors group-hover:border-div-blue sm:px-5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            <FileText className="size-3.5" aria-hidden /> Documents
          </div>
          <div className="font-display text-3xl font-bold tabular-nums">{documents.current}</div>
          <div className="text-xs text-muted-foreground">current revisions</div>
          {documents.unsignedChangeOrders > 0 && (
            <div className="text-xs font-semibold text-[#a35a00] dark:text-div-orange">
              {documents.unsignedChangeOrders} {documents.unsignedChangeOrders === 1 ? 'CO' : 'COs'} awaiting signature
            </div>
          )}
        </Card>
      </Link>
    </div>
  )
}

export function OverviewSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true">
      <Skeleton className="h-64 rounded-3xl" />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-28 rounded-3xl" />
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <Skeleton className="h-80 rounded-3xl lg:col-span-2" />
        <Skeleton className="h-80 rounded-3xl" />
      </div>
    </div>
  )
}
