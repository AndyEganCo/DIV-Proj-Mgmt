import { ArrowLeft, ExternalLink, FilePlus2, FileText, Send, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { DocumentPreviewPanel } from '@/components/document-preview'
import { StatusBadge } from '@/components/StatusBadge'
import { UserAvatar } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { issueNumber, type DocumentDetail } from '@/data/api'
import type { DocumentRevision, User } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { D365Badge, formatUsd, PurposeBadge, RevisionPill, SupersededBadge } from './badges'
import { BomCompare } from './BomCompare'
import { DOCUMENT_ICON } from './DocumentsTab'
import { useDocument, useDocumentFile, useRevisionDraftContext, useUserMap } from './hooks'
import { IssueRevisionDialog } from './IssueRevisionDialog'
import { projectRefOf } from '@/lib/projectRef'

const dateTime = (iso: string) => formatDate(iso, 'MMM d, yyyy h:mm a')

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">{label}</dt>
      <dd className="mt-0.5 text-sm">{children}</dd>
    </div>
  )
}

function RevisionDetail({ revision, users, sharePointUrl }: { revision: DocumentRevision; users: Map<string, User>; sharePointUrl: string }) {
  const issuer = users.get(revision.issuedById)
  return (
    <Card className="gap-4 rounded-2xl py-5">
      <CardHeader className="px-5">
        <CardTitle className="flex flex-wrap items-center gap-2 font-display">
          {revision.label}
          {revision.purpose !== revision.label && <PurposeBadge purpose={revision.purpose} />}
          {revision.status === 'superseded' && <SupersededBadge />}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-5 px-5">
        <p className="text-sm">{revision.changeSummary}</p>
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Field label="Issued">{formatDate(revision.issuedAt)}</Field>
          <Field label="Issued by">
            <span className="inline-flex items-center gap-1.5">
              {issuer && <UserAvatar user={issuer} className="size-5 text-[9px]" />}
              {issuer?.name ?? 'Unknown'}
            </span>
          </Field>
          <Field label="SharePoint version">
            <a href={sharePointUrl.replace(/\?version=.*$/, `?version=${revision.sharePointVersionId}`)} target="_blank" rel="noreferrer" className="font-mono text-link hover:underline">
              v{revision.sharePointVersionId}
            </a>
          </Field>
          {revision.value !== undefined && <Field label="Value">{formatUsd(revision.value)}</Field>}
          {revision.bomLines && <Field label="Lines">{revision.bomLines.length}</Field>}
          {revision.fileName && (
            <Field label="File">
              <span className="inline-flex max-w-full items-center gap-1.5">
                <FileText className="size-3.5 shrink-0 text-div-blue" />
                <span className="truncate">{revision.fileName}</span>
              </span>
            </Field>
          )}
        </dl>
        {revision.bomLines && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Part</TableHead>
                <TableHead className="hidden sm:table-cell">Description</TableHead>
                <TableHead>Room</TableHead>
                <TableHead className="text-right">Qty</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {revision.bomLines.map((l) => (
                <TableRow key={`${l.partNumber}-${l.room}`}>
                  <TableCell>
                    <div className="font-mono text-xs">{l.partNumber}</div>
                    <div className="text-xs text-muted-foreground">{l.manufacturer}</div>
                  </TableCell>
                  <TableCell className="hidden max-w-72 truncate sm:table-cell">{l.description}</TableCell>
                  <TableCell className="text-xs">{l.room}</TableCell>
                  <TableCell className="text-right tabular-nums">{l.qty}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  )
}

function Timeline({ revisions, selectedId, users, onSelect }: { revisions: DocumentRevision[]; selectedId: string; users: Map<string, User>; onSelect: (id: string) => void }) {
  return (
    <Card className="gap-3 rounded-2xl py-5">
      <CardHeader className="px-5">
        <CardTitle className="font-display">Revision history</CardTitle>
      </CardHeader>
      <CardContent className="px-5">
        <ol className="relative space-y-1 border-l border-border pl-0">
          {revisions.map((r) => {
            const selected = r.id === selectedId
            return (
              <li key={r.id} className="relative">
                <span
                  className={cn(
                    'absolute top-4 -left-[5px] size-2.5 rounded-full border-2 border-card',
                    r.status === 'current' ? 'bg-div-blue' : 'bg-muted-foreground/40',
                  )}
                />
                <button
                  type="button"
                  onClick={() => onSelect(r.id)}
                  aria-current={selected ? 'true' : undefined}
                  className={cn('ml-3 w-[calc(100%-0.75rem)] rounded-xl px-3 py-2 text-left transition-colors hover:bg-muted', selected && 'bg-muted')}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <RevisionPill revision={r} />
                    {r.purpose !== r.label && <PurposeBadge purpose={r.purpose} />}
                    {r.value !== undefined && <span className="ml-auto text-xs font-semibold tabular-nums">{formatUsd(r.value)}</span>}
                  </div>
                  <div className="mt-1 line-clamp-2 text-xs text-muted-foreground">{r.changeSummary}</div>
                  <div className="mt-0.5 text-xs text-muted-foreground">
                    {formatDate(r.issuedAt)} by {users.get(r.issuedById)?.name ?? 'Unknown'}
                  </div>
                </button>
              </li>
            )
          })}
        </ol>
      </CardContent>
    </Card>
  )
}

function Transmittals({ detail, users }: { detail: DocumentDetail; users: Map<string, User> }) {
  const label = (id: string) => detail.revisions.find((r) => r.id === id)
  return (
    <Card className="gap-3 rounded-2xl py-5">
      <CardHeader className="px-5">
        <CardTitle className="font-display">Transmittal log</CardTitle>
      </CardHeader>
      <CardContent className="divide-y px-5">
        {detail.transmittals.length === 0 && <p className="text-sm text-muted-foreground">Not sent to anyone yet.</p>}
        {detail.transmittals.map((t) => {
          const rev = label(t.revisionId)
          return (
            <div key={t.id} className="flex gap-3 py-3">
              <Send className="mt-0.5 size-4 shrink-0 text-div-blue" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  {rev && <RevisionPill revision={rev} />}
                  <span className="text-sm font-medium">{t.sentTo.join(', ')}</span>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">{t.note}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {dateTime(t.sentAt)} by {users.get(t.sentById)?.name ?? 'Unknown'}
                </p>
              </div>
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}

function LinkedIssues({ detail }: { detail: DocumentDetail }) {
  return (
    <Card className="gap-3 rounded-2xl py-5">
      <CardHeader className="px-5">
        <CardTitle className="font-display">Issues found on this document</CardTitle>
      </CardHeader>
      <CardContent className="divide-y px-5">
        {detail.issues.length === 0 && <p className="text-sm text-muted-foreground">No issues logged against any revision.</p>}
        {detail.issues.map(({ issue, revisionLabel, revisionStatus }) => (
          <Link key={issue.id} to={`/projects/${projectRefOf(issue.projectId)}/issues/${issue.id}`} className="-mx-2 flex flex-wrap items-center gap-2 rounded-lg px-2 py-2.5 hover:bg-muted/60">
            <span className="font-mono text-xs text-muted-foreground">{issueNumber(issue.seq)}</span>
            <span className="min-w-0 flex-1 basis-40 truncate text-sm font-medium">{issue.title}</span>
            {revisionStatus !== 'current' && issue.status !== 'Complete' && issue.status !== 'Cancelled' && <span className="text-xs text-[#a35a00] dark:text-div-orange">Found on superseded rev</span>}
            <RevisionPill revision={{ label: revisionLabel, status: revisionStatus }} />
            <StatusBadge status={issue.status} />
          </Link>
        ))}
      </CardContent>
    </Card>
  )
}

function ChangeOrderCard({ detail }: { detail: DocumentDetail }) {
  const { document: doc, revisions } = detail
  if (!doc.d365) return null
  const draft = [...revisions].reverse().find((r) => r.purpose === 'Draft')
  const signed = revisions.find((r) => r.purpose === 'Signed')
  return (
    <Card className="gap-3 rounded-2xl py-5">
      <CardHeader className="px-5">
        <CardTitle className="flex flex-wrap items-center gap-2 font-display">
          Change order value
          <D365Badge />
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 px-5">
        <div className="font-display text-3xl font-bold text-div-navy dark:text-white">{formatUsd(doc.current?.value ?? 0)}</div>
        <dl className="grid grid-cols-2 gap-4">
          <Field label="Drafted">{draft ? formatDate(draft.issuedAt) : 'Not drafted'}</Field>
          <Field label="Signed">{signed ? formatDate(signed.issuedAt) : 'Waiting on owner'}</Field>
          <Field label="D365 record">
            <span className="font-mono text-xs">{doc.d365.d365Number}</span>
          </Field>
          <Field label="D365 status">{doc.d365.status}</Field>
        </dl>
      </CardContent>
    </Card>
  )
}

export function DocumentPage() {
  const { documentId } = useParams()
  const [params, setParams] = useSearchParams()
  const { data: detail, isLoading } = useDocument(documentId)
  const { data: draft } = useRevisionDraftContext(documentId)
  const [issuing, setIssuing] = useState(false)
  const users = useUserMap()
  const revId = params.get('rev')
  const file = useDocumentFile(documentId, revId)

  if (isLoading) return <Skeleton className="h-64 rounded-2xl" />
  if (!detail)
    return (
      <div className="space-y-3">
        <p className="text-sm">Document not found.</p>
        <Button variant="outline" asChild>
          <Link to=".." relative="path">Back to documents</Link>
        </Button>
      </div>
    )

  const { document: doc, revisions } = detail
  const current = doc.current ?? revisions[0]
  const selected = revisions.find((r) => r.id === params.get('rev')) ?? current
  const select = (id: string) => setParams(id === current?.id ? {} : { rev: id }, { replace: true })
  const Icon = DOCUMENT_ICON[doc.type]
  const isBom = doc.type === 'BOM' && revisions.filter((r) => r.bomLines).length > 1

  return (
    <div className="space-y-6">
      <div>
        <Link to=".." relative="path" className="inline-flex items-center gap-1 text-sm text-link hover:underline">
          <ArrowLeft className="size-4" />
          All documents
        </Link>
      </div>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-div-blue/10 text-div-blue-deep dark:text-div-blue">
            <Icon className="size-5" />
          </span>
          <div className="min-w-0">
            <div className="font-mono text-xs text-muted-foreground">
              {doc.number} · {doc.type}
            </div>
            <h2 className="font-display text-xl font-bold text-div-navy md:text-2xl dark:text-white">{doc.title}</h2>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {current && <RevisionPill revision={current} />}
              {current && current.purpose !== current.label && <PurposeBadge purpose={current.purpose} />}
              {doc.d365 && <D365Badge />}
              <span className="text-xs text-muted-foreground">
                {doc.revisionCount} {doc.revisionCount === 1 ? 'revision' : 'revisions'}
              </span>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {isBom && (
            <Button variant="outline" asChild>
              <a href="#bom-compare">Compare revisions</a>
            </Button>
          )}
          <Button variant={draft?.canIssue ? 'outline' : 'default'} asChild>
            <a href={doc.sharePointUrl} target="_blank" rel="noreferrer">
              Open in SharePoint <ExternalLink />
            </a>
          </Button>
          {draft?.canIssue && (
            <Button onClick={() => setIssuing(true)}>
              <FilePlus2 /> Issue new revision
            </Button>
          )}
        </div>
      </div>
      <IssueRevisionDialog doc={doc} open={issuing} onOpenChange={setIssuing} onIssued={() => setParams({}, { replace: true })} />

      {selected && selected.status !== 'current' && current && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border border-div-red/40 bg-div-red/10 px-4 py-3 text-div-red">
          <TriangleAlert className="size-5 shrink-0" />
          <div className="min-w-0 flex-1 basis-48">
            <div className="text-sm font-bold">Superseded, see {current.label}</div>
            <div className="text-xs">
              You are looking at {selected.label}. Do not build or order from it.
            </div>
          </div>
          <Button size="sm" variant="outline" className="border-div-red/40 bg-transparent text-div-red hover:bg-div-red/10 hover:text-div-red" onClick={() => select(current.id)}>
            Open {current.label}
          </Button>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="min-w-0 space-y-6 lg:col-span-2">
          <DocumentPreviewPanel file={file.data} isLoading={file.isLoading} title={selected ? `${selected.label} preview` : 'Preview'} />
          {selected && <RevisionDetail revision={selected} users={users} sharePointUrl={doc.sharePointUrl} />}
          {isBom && <BomCompare key={current?.id} revisions={revisions} currentId={current?.id} />}
          <LinkedIssues detail={detail} />
        </div>
        <div className="min-w-0 space-y-6">
          <ChangeOrderCard detail={detail} />
          {selected && <Timeline revisions={revisions} selectedId={selected.id} users={users} onSelect={select} />}
          <Transmittals detail={detail} users={users} />
        </div>
      </div>
    </div>
  )
}
