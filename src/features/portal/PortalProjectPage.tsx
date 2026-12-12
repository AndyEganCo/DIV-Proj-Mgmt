import { ArrowLeft, CalendarCheck, FileText, Mail, MapPin, Wrench } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { DocumentPreviewSheet, DocumentThumbnail } from '@/components/document-preview'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { isClosed, type PortalDocument, type PortalItem, type PortalProject } from '@/data/api'
import { formatDate } from '@/lib/dates'
import { PortalChangeOrdersCard } from '@/features/change-orders/PortalChangeOrderPage'
import { STAGE_LABEL } from '@/features/projects/stage'
import { ApprovalBadge, ItemRow, PersonChip, StageTrack } from './components'
import { usePortalDocumentFile, usePortalDocuments, usePortalItems, usePortalProject, usePortalProjects } from './hooks'

export function PortalNotFound({ what, backTo }: { what: string; backTo: string }) {
  return (
    <Card className="rounded-3xl border-dashed">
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
        <h1 className="mt-1 font-display text-2xl font-bold md:text-3xl">{project.name}</h1>
        <p className="mt-1 inline-flex items-center gap-1 text-sm text-white/70">
          <MapPin className="size-3.5" /> {project.siteAddress}
        </p>
        <div className="mt-6">
          <div className="mb-2 text-sm">
            Now in <span className="font-semibold text-div-blue">{STAGE_LABEL[project.stage]}</span>
          </div>
          <StageTrack stage={project.stage} />
        </div>
        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-white/10 bg-white/[0.04] p-3">
            <div className="text-xs text-white/60">Install start</div>
            <div className="font-display font-bold">{formatDate(project.installDate)}</div>
          </div>
          <div className="rounded-lg border border-white/10 bg-white/[0.04] p-3">
            <div className="text-xs text-white/60">Substantial completion</div>
            <div className="font-display font-bold">{formatDate(project.substantialCompletion)}</div>
            <div className="text-xs text-white/60">{days > 0 ? `${days} days to go` : days === 0 ? 'Today' : `${-days} days ago`}</div>
          </div>
          {project.pm && (
            <div className="flex items-center gap-3 rounded-lg border border-white/10 bg-white/[0.04] p-3">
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
      <Card className="rounded-3xl">
        <CardContent className="flex items-center gap-3 py-2 text-sm text-muted-foreground">
          <CalendarCheck className="size-5 text-div-capri" /> Nothing is waiting on you right now.
        </CardContent>
      </Card>
    )
  return (
    <Card className="gap-3 rounded-3xl border-div-orange/40">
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
                <Link to={`/portal/projects/${i.projectId}/items/${i.id}`}>Review</Link>
              </Button>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}

function ItemsCard({ items }: { items: PortalItem[] }) {
  const open = items.filter((i) => !isClosed(i.status) && i.approval?.status !== 'requested')
  const punch = items.filter((i) => i.isPunch)
  const closed = items.filter((i) => isClosed(i.status) && i.approval?.status !== 'requested')
  const tabs = [
    { value: 'open', label: 'Open', list: open, empty: 'No open items.' },
    { value: 'punch', label: 'Punch list', list: punch, empty: 'No punch items shared yet.' },
    { value: 'closed', label: 'Closed', list: closed, empty: 'Nothing closed yet.' },
  ]
  return (
    <Card className="gap-3 rounded-3xl">
      <Tabs defaultValue="open">
        <CardHeader className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="font-display">Items we are tracking</CardTitle>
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

function DocumentsCard({ projectId }: { projectId: string }) {
  const { data: docs = [] } = usePortalDocuments(projectId)
  return (
    <Card className="gap-3 rounded-3xl">
      <CardHeader>
        <CardTitle className="font-display">Documents</CardTitle>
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

/** /portal/projects/:projectId */
export function PortalProjectPage() {
  const { projectId = '' } = useParams()
  const project = usePortalProject(projectId)
  const items = usePortalItems(projectId)
  const { data: all = [] } = usePortalProjects()

  if (project.isLoading)
    return (
      <div className="grid gap-6">
        <Skeleton className="h-64 rounded-3xl" />
        <Skeleton className="h-48 rounded-3xl" />
      </div>
    )
  if (!project.data) return <PortalNotFound what="Project" backTo="/portal" />

  const list = items.data ?? []
  const waiting = list.filter((i) => i.approval?.status === 'requested')

  return (
    <div className="grid gap-6">
      {all.length > 1 && (
        <Link to="/portal" className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-link hover:underline">
          <ArrowLeft className="size-4" /> All projects
        </Link>
      )}
      <Hero project={project.data} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid min-w-0 content-start gap-6">
          {items.isLoading ? <Skeleton className="h-40 rounded-3xl" /> : <SignOffList items={waiting} />}
          <ItemsCard items={list} />
        </div>
        <div className="grid min-w-0 content-start gap-6">
          <PortalChangeOrdersCard projectId={projectId} />
          <DocumentsCard projectId={projectId} />
          <Card className="gap-2 rounded-3xl">
            <CardContent className="flex items-start gap-3 text-sm">
              <Wrench className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <p className="text-muted-foreground">
                Something not working in the building? Reply on any item, or email your project manager. We log it and keep you posted here.
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
