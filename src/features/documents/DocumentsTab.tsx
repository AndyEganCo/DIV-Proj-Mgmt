import { CircleAlert, ExternalLink, FileSpreadsheet, FileStack, FileText, PenLine } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { DocumentPreviewSheet, DocumentThumbnail } from '@/components/document-preview'
import { UserAvatar } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { DOCUMENT_TYPE_LABEL, DOCUMENT_TYPE_ORDER, type DocumentSummary } from '@/data/api'
import type { DocumentType, User } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { D365Badge, formatUsd, PurposeBadge, RevisionPill } from './badges'
import { useDocumentFile, useDocuments, useUserMap } from './hooks'
import { useProjectId } from '@/features/projects/ProjectRefRoute'

export const DOCUMENT_ICON: Record<DocumentType, LucideIcon> = {
  'Drawing Set': FileStack,
  BOM: FileSpreadsheet,
  'Change Order': PenLine,
  Submittal: FileText,
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <Card className="gap-1 rounded-2xl px-5 py-4">
      <div className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">{label}</div>
      <div className="font-display text-2xl font-bold text-div-navy dark:text-white">{value}</div>
      {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
    </Card>
  )
}

function DocumentRow({ doc, users }: { doc: DocumentSummary; users: Map<string, User> }) {
  const issuer = doc.current ? users.get(doc.current.issuedById) : undefined
  const file = useDocumentFile(doc.id)
  const [previewing, setPreviewing] = useState(false)
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
      <DocumentThumbnail file={file.data} loading={file.isLoading} onOpen={() => setPreviewing(true)} label={`Preview ${doc.number} ${doc.current?.label ?? ''}`.trim()} />
      <DocumentPreviewSheet file={file.data} open={previewing} onOpenChange={setPreviewing} title={`${doc.number} ${doc.title}`} description={file.data ? `${doc.current?.label ?? ''} · ${file.data.path}` : undefined} />
      <div className="min-w-0 flex-1 basis-48">
        <Link to={doc.id} className="group block">
          <span className="font-mono text-xs text-muted-foreground">{doc.number}</span>
          <span className="block truncate text-sm font-semibold group-hover:text-link group-hover:underline">{doc.title}</span>
        </Link>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {doc.current && <RevisionPill revision={doc.current} />}
        {doc.current && doc.current.purpose !== doc.current.label && <PurposeBadge purpose={doc.current.purpose} />}
        {doc.d365 && <D365Badge />}
        {doc.openIssueCount > 0 && (
          <span className="inline-flex items-center gap-1 rounded-full bg-div-orange/15 px-2.5 py-0.5 text-xs font-semibold text-[#a35a00] dark:text-div-orange">
            <CircleAlert className="size-3" />
            {doc.openIssueCount} open {doc.openIssueCount === 1 ? 'issue' : 'issues'}
          </span>
        )}
      </div>
      {doc.current?.value !== undefined && <div className="font-display text-sm font-semibold tabular-nums">{formatUsd(doc.current.value)}</div>}
      <div className="flex w-full items-center gap-2 sm:w-auto">
        <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground sm:w-56">
          {issuer && <UserAvatar user={issuer} className="size-6 text-[10px]" />}
          <span className="truncate">
            {doc.current ? formatDate(doc.current.issuedAt) : 'Not issued'}
            {issuer && ` by ${issuer.name}`}
          </span>
        </div>
        <Button variant="ghost" size="sm" asChild className="-mr-2 ml-auto">
          <a href={doc.sharePointUrl} target="_blank" rel="noreferrer" aria-label={`Open ${doc.number} in SharePoint`}>
            <span className="hidden md:inline">Open in SharePoint</span>
            <ExternalLink />
          </a>
        </Button>
      </div>
    </div>
  )
}

export function DocumentsTab() {
  const projectId = useProjectId()
  const { data: docs, isLoading } = useDocuments(projectId)
  const users = useUserMap()

  if (isLoading || !docs)
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 rounded-2xl" />
        <Skeleton className="h-48 rounded-2xl" />
      </div>
    )

  const drawings = docs.find((d) => d.type === 'Drawing Set')
  const bom = docs.find((d) => d.type === 'BOM')
  const cos = docs.filter((d) => d.type === 'Change Order')
  const signed = cos.filter((c) => c.current?.purpose === 'Signed')
  const pending = cos.filter((c) => c.current?.purpose !== 'Signed')
  const sum = (list: DocumentSummary[]) => list.reduce((s, c) => s + (c.current?.value ?? 0), 0)
  const openIssues = docs.reduce((s, d) => s + d.openIssueCount, 0)

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Drawings" value={drawings?.current?.label ?? 'None'} sub={drawings?.current ? `Issued ${formatDate(drawings.current.issuedAt)}` : undefined} />
        <Stat label="BOM" value={bom?.current?.label ?? 'None'} sub={bom?.current ? `${bom.current.bomLines?.length ?? 0} lines` : undefined} />
        <Stat label="Signed COs" value={formatUsd(sum(signed))} sub={pending.length ? `${formatUsd(sum(pending))} pending in ${pending.length} ${pending.length === 1 ? 'draft' : 'drafts'}` : 'Nothing pending'} />
        <Stat label="Issues on documents" value={String(openIssues)} sub="Open, found on a revision" />
      </div>

      {DOCUMENT_TYPE_ORDER.map((type) => {
        const list = docs.filter((d) => d.type === type)
        const Icon = DOCUMENT_ICON[type]
        return (
          <Card key={type} className="gap-2 rounded-2xl py-5">
            <CardHeader className="px-5">
              <CardTitle className="flex items-center gap-2 font-display">
                <Icon className="size-4 text-div-blue" />
                {DOCUMENT_TYPE_LABEL[type]}
                <span className="text-sm font-medium text-muted-foreground">{list.length}</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="divide-y px-5">
              {list.length === 0 && <p className="py-3 text-sm text-muted-foreground">No {DOCUMENT_TYPE_LABEL[type].toLowerCase()} yet.</p>}
              {list.map((d) => (
                <DocumentRow key={d.id} doc={d} users={users} />
              ))}
            </CardContent>
          </Card>
        )
      })}
    </div>
  )
}
