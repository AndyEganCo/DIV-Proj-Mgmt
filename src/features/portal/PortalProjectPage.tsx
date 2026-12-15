import { ArrowLeft, CalendarCheck, FileText, Mail, MapPin, Wrench } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { DocumentPreviewSheet, DocumentThumbnail } from '@/components/document-preview'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { isClosed, type PortalDocument, type PortalItem, type PortalProject } from '@/data/api'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { STAGE_LABEL } from '@/features/projects/stage'
import { ApprovalBadge, ItemRow, PersonChip, StageTrack } from './components'
import { usePortalDocumentFile, usePortalDocuments, usePortalItems, usePortalOverview, usePortalProject, usePortalProjects } from './hooks'
import { CloseoutTab } from './hub/CloseoutTab'
import { DecisionsTab } from './hub/DecisionsTab'
import { MessagesTab } from './hub/MessagesTab'
import { OverviewTab } from './hub/OverviewTab'
import { PeopleTab } from './hub/PeopleTab'
import { ScheduleTab, SiteTab } from './hub/ScheduleTab'
import { ServiceTab } from './hub/ServiceTab'
import { TrainingTab } from './hub/TrainingTab'
import { useProjectId } from '@/features/projects/ProjectRefRoute'
import { projectRefOf } from '@/lib/projectRef'

export function PortalNotFound({ what, backTo }: { what: string; backTo: string }) {
  return (
    <Card className="rounded-xl border-dashed">
      <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
        <h2 className="font-display text-lg font-bold">{what} not found</h2>
        <p className="max-w-sm text-sm text-muted-foreground">
          It may not be shared with you, or the link is wrong. Ask your project manager if you expected to see it.
        </p>
        <Button variant="outline" asChild>
          <Link to={backTo}>Back to your projects</Link>
        </Button>
      </CardContent>
    </Card>
  )
}

function Hero({ project }: { project: PortalProject }) {
  const days = project.daysToCompletion
  return (
    <section className="relative overflow-hidden rounded-xl bg-div-navy p-5 text-white md:p-6 dark:border dark:bg-card">
      <div className="relative">
        <div className="text-xs font-semibold tracking-wider text-white/60 uppercase">{project.clientName}</div>
        <h1 className="mt-1 font-display text-xl font-bold md:text-2xl">{project.name}</h1>
        <p className="mt-1 inline-flex items-center gap-1 text-sm text-white/70">
          <MapPin className="size-3.5" /> {project.siteAddress}
        </p>
        <div className="mt-6">
          <div className="mb-2 text-sm">
            Now in <span className="font-semibold text-div-blue">{STAGE_LABEL[project.stage]}</span>
          </div>
          <StageTrack stage={project.stage} />
        </div>
        <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
          <div className="rounded-lg border border-white/10 bg-white/[0.04] p-3">
            <div className="text-xs text-white/60">Install start</div>
            <div className="font-display font-bold">{formatDate(project.installDate)}</div>
          </div>
          <div className="rounded-lg border border-white/10 bg-white/[0.04] p-3">
            <div className="text-xs text-white/60">Completion</div>
            <div className="font-display font-bold">{formatDate(project.substantialCompletion)}</div>
            <div className="text-xs text-white/60">{days > 0 ? `${days} days to go` : days === 0 ? 'Today' : `${-days} days ago`}</div>
          </div>
          {project.pm && (
            <div className="col-span-2 flex items-center gap-3 rounded-lg border border-white/10 bg-white/[0.04] p-3 sm:col-span-1">
              <PersonChip name={project.pm.name} color="#0762C8" className="size-9" />
              <div className="min-w-0">
                <div className="text-xs text-white/60">Your project manager</div>
                <div className="truncate font-semibold">{project.pm.name}</div>
                <a href={`mailto:${project.pm.email}`} className="inline-flex items-center gap-1 text-xs text-div-blue hover:underline">
                  <Mail className="size-3" /> Email
                </a>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}

function SignOffList({ items }: { items: PortalItem[] }) {
  if (!items.length)
    return (
      <Card className="rounded-xl">
        <CardContent className="flex items-center gap-3 py-2 text-sm text-muted-foreground">
          <CalendarCheck className="size-5 text-div-capri" /> Nothing is waiting on you right now.
        </CardContent>
      </Card>
    )
  return (
    <Card className="gap-3 rounded-xl border-div-orange/40">
      <CardHeader>
        <CardTitle className="font-display">
          Needs your sign off <span className="ml-1 text-muted-foreground">{items.length}</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="px-3 sm:px-4">
        <ul className="grid gap-2">
          {items.map((i) => (
            <li key={i.id} className="flex flex-col gap-3 rounded-2xl bg-muted/60 p-4 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs text-muted-foreground">{i.number}</span>
                  <ApprovalBadge approval={i.approval} />
                </div>
                <div className="mt-1 font-medium">{i.title}</div>
                <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">{i.approval?.requestNote}</p>
              </div>
              <Button asChild size="sm" variant={items.indexOf(i) === 0 ? 'default' : 'outline'} className="shrink-0">
                <Link to={`/portal/projects/${projectRefOf(i.projectId)}/items/${i.id}`}>Review</Link>
              </Button>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}

function ItemsCard({ items, contractor }: { items: PortalItem[]; contractor?: boolean }) {
  const open = items.filter((i) => !isClosed(i.status) && i.approval?.status !== 'requested')
  const punch = items.filter((i) => i.isPunch)
  const closed = items.filter((i) => isClosed(i.status) && i.approval?.status !== 'requested')
  const tabs = [
    { value: 'open', label: 'Open', list: open, empty: 'No open items.' },
    ...(contractor ? [] : [{ value: 'punch', label: 'Punch list', list: punch, empty: 'No punch items shared yet.' }]),
    { value: 'closed', label: 'Closed', list: closed, empty: 'Nothing closed yet.' },
  ]
  return (
    <Card className="gap-3 rounded-xl">
      <Tabs defaultValue="open">
        <CardHeader className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="font-display">{contractor ? 'Assigned to you' : 'Items we are tracking'}</CardTitle>
          <TabsList>
            {tabs.map((t) => (
              <TabsTrigger key={t.value} value={t.value}>
                {t.label} <span className="text-xs text-muted-foreground">{t.list.length}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </CardHeader>
        <CardContent className="px-2 pt-2 sm:px-3">
          {tabs.map((t) => (
            <TabsContent key={t.value} value={t.value}>
              {t.list.length ? (
                <ul className="grid divide-y">
                  {t.list.map((i) => (
                    <ItemRow key={i.id} item={i} />
                  ))}
                </ul>
              ) : (
                <p className="py-8 text-center text-sm text-muted-foreground">{t.empty}</p>
              )}
            </TabsContent>
          ))}
        </CardContent>
      </Tabs>
    </Card>
  )
}

function PortalDocumentRow({ doc: d }: { doc: PortalDocument }) {
  const file = usePortalDocumentFile(d.id)
  const [open, setOpen] = useState(false)
  return (
    <li className="flex items-start gap-3 rounded-2xl bg-muted/60 p-3">
      {file.data?.previewable ? (
        <DocumentThumbnail file={file.data} onOpen={() => setOpen(true)} label={`Preview ${d.title}`} className="h-12 w-9" />
      ) : (
        <FileText className="mt-0.5 size-4 shrink-0 text-div-blue-deep dark:text-div-blue" />
      )}
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">{d.title}</div>
        <div className="text-xs text-muted-foreground">
          {d.number} · {d.revisionLabel}
          {d.purpose ? `, ${d.purpose}` : ''}
          {d.issuedAt ? ` · ${formatDate(d.issuedAt.slice(0, 10), 'MMM d')}` : ''}
        </div>
      </div>
      <DocumentPreviewSheet file={file.data} open={open} onOpenChange={setOpen} title={d.title} description={`${d.number} · ${d.revisionLabel}`} />
    </li>
  )
}

function DocumentsCard({ projectId, contractor }: { projectId: string; contractor?: boolean }) {
  const { data: docs = [] } = usePortalDocuments(projectId)
  return (
    <Card className="gap-3 rounded-xl">
      <CardHeader>
        <CardTitle className="font-display">{contractor ? 'Drawings' : 'Documents'}</CardTitle>
      </CardHeader>
      <CardContent>
        {docs.length === 0 ? (
          <p className="text-sm text-muted-foreground">No documents shared yet.</p>
        ) : (
          <ul className="grid gap-2">
            {docs.map((d) => (
              <PortalDocumentRow key={d.id} doc={d} />
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-muted-foreground">Shared from the project SharePoint site. Your team sends a link with each new revision.</p>
      </CardContent>
    </Card>
  )
}

const TABS: { key: string; label: string; client?: boolean; contractorLabel?: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'decisions', label: 'Decisions', client: true },
  { key: 'schedule', label: 'Schedule' },
  { key: 'site', label: 'Site updates' },
  { key: 'items', label: 'Punch list', contractorLabel: 'Your items' },
  { key: 'closeout', label: 'Closeout', client: true },
  { key: 'training', label: 'Training', client: true },
  { key: 'service', label: 'Service', client: true },
  { key: 'documents', label: 'Documents', contractorLabel: 'Drawings' },
  { key: 'messages', label: 'Messages' },
  { key: 'people', label: 'People' },
]

function ItemsTab({ projectId, items, loading, client }: { projectId: string; items: PortalItem[]; loading: boolean; client: boolean }) {
  const waiting = items.filter((i) => i.approval?.status === 'requested')
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="grid min-w-0 content-start gap-4">
        {client && (loading ? <Skeleton className="h-40 rounded-xl" /> : <SignOffList items={waiting} />)}
        <ItemsCard items={items} contractor={!client} />
      </div>
      <div className="grid min-w-0 content-start gap-4">
        <Card className="gap-2 rounded-xl">
          <CardContent className="flex items-start gap-3 text-sm">
            <Wrench className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <p className="text-muted-foreground">
              {client
                ? 'See something in the building that is not right? Reply on any item, or report it under Service. We log it and keep you posted here.'
                : 'Update the team on any item by replying on it. Your Diversified site lead sees every reply.'}
            </p>
          </CardContent>
        </Card>
        <p className="px-1 text-xs text-muted-foreground" data-project={projectId}>
          {client ? 'Items your team shares with you. Internal notes and costs stay with the team.' : 'Items assigned to your company on this project.'}
        </p>
      </div>
    </div>
  )
}

/** /portal/projects/:projectId, the client's project hub. Sections live in ?tab= so links can point at them. */
export function PortalProjectPage() {
  const projectId = useProjectId() ?? ''
  const [params, setParams] = useSearchParams()
  const project = usePortalProject(projectId)
  const items = usePortalItems(projectId)
  const overview = usePortalOverview(projectId)
  const { data: all = [] } = usePortalProjects()

  if (project.isLoading)
    return (
      <div className="grid gap-6">
        <Skeleton className="h-64 rounded-xl" />
        <Skeleton className="h-48 rounded-xl" />
      </div>
    )
  if (!project.data) return <PortalNotFound what="Project" backTo="/portal" />

  const client = project.data.audience === 'client'
  const tabs = TABS.filter((t) => client || !t.client)
  const tab = tabs.some((t) => t.key === params.get('tab')) ? params.get('tab')! : 'overview'
  const list = items.data ?? []
  const badge: Record<string, number> = {
    decisions: overview.data?.waiting.length ?? 0,
  }

  return (
    <div className="grid gap-5">
      {all.length > 1 && (
        <Link to="/portal" className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-link hover:underline">
          <ArrowLeft className="size-4" /> All projects
        </Link>
      )}
      <Hero project={project.data} />
      <nav aria-label="Project sections" className="-mx-4 flex gap-1 overflow-x-auto border-b px-4 md:mx-0 md:px-0">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setParams(t.key === 'overview' ? {} : { tab: t.key })}
            aria-current={tab === t.key ? 'page' : undefined}
            className={cn(
              '-mb-px inline-flex items-center gap-1.5 border-b-2 border-transparent px-3 py-2 text-sm font-medium whitespace-nowrap text-muted-foreground hover:text-foreground',
              tab === t.key && 'border-div-blue text-foreground',
            )}
          >
            {(!client && t.contractorLabel) || t.label}
            {badge[t.key] > 0 && <span className="rounded-md bg-div-orange/15 px-1.5 text-xs font-semibold text-[#a35a00] dark:text-div-orange">{badge[t.key]}</span>}
          </button>
        ))}
      </nav>
      {tab === 'overview' && <OverviewTab projectId={projectId} />}
      {tab === 'decisions' && <DecisionsTab projectId={projectId} />}
      {tab === 'schedule' && <ScheduleTab projectId={projectId} />}
      {tab === 'site' && <SiteTab projectId={projectId} />}
      {tab === 'items' && <ItemsTab projectId={projectId} items={list} loading={items.isLoading} client={client} />}
      {tab === 'closeout' && <CloseoutTab projectId={projectId} />}
      {tab === 'training' && <TrainingTab projectId={projectId} />}
      {tab === 'service' && <ServiceTab projectId={projectId} />}
      {tab === 'documents' && (
        <div className="max-w-2xl">
          <DocumentsCard projectId={projectId} contractor={!client} />
        </div>
      )}
      {tab === 'messages' && <MessagesTab projectId={projectId} />}
      {tab === 'people' && <PeopleTab projectId={projectId} />}
    </div>
  )
}
