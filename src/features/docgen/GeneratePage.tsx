import { ClipboardList, FileSpreadsheet, FileText, FolderOpen, Send } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Skeleton } from '@/components/ui/skeleton'
import { DOC_KINDS, docKindMeta, type DocKindMeta } from '@/data/api'
import type { GeneratedDocKind, GeneratedDocument } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { dpcPath } from '@/lib/dpcFolders'
import { DOC_GUIDES } from './guides'
import { useCreateGeneratedDocument, useDocgenSources, useGeneratedDocuments } from './hooks'
import { useProjectId } from '@/features/projects/ProjectRefRoute'
import { projectRefOf } from '@/lib/projectRef'

const ICON: Record<GeneratedDocKind, typeof FileText> = {
  changeOrder: FileSpreadsheet,
  rfi: FileText,
  transmittal: Send,
  kickoff: ClipboardList,
}

/**
 * /projects/:projectId/generate. Div templates the app fills from project
 * data, and the documents already made from them.
 */
export function GeneratePage() {
  const projectId = useProjectId() ?? ''
  const { data: docs, isLoading } = useGeneratedDocuments(projectId)
  const [starting, setStarting] = useState<DocKindMeta | null>(null)

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-display text-lg font-bold">Generate documents</h2>
        <p className="text-sm text-muted-foreground">Div templates filled from this project's data. Review, export, and file to SharePoint in the right folder.</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {DOC_KINDS.map((k) => {
          const Icon = ICON[k.kind]
          return (
            <Card key={k.kind} className="gap-3 p-4">
              <div className="flex items-start gap-3">
                <span className="rounded-lg bg-div-blue/10 p-2 text-div-blue-deep">
                  <Icon className="size-4" aria-hidden />
                </span>
                <div className="min-w-0">
                  <h3 className="font-display text-sm font-semibold">{k.label}</h3>
                  <p className="text-xs text-muted-foreground">{k.blurb}</p>
                </div>
              </div>
              <div className="mt-auto space-y-2">
                <p className="truncate text-xs text-muted-foreground" title={dpcPath(k.folder)}>
                  <FolderOpen className="mr-1 inline size-3" aria-hidden />
                  {dpcPath(k.folder).split('/').pop()}
                  <span className="mx-1">·</span>
                  {k.formats.map((f) => f.toUpperCase()).join(' and ')}
                </p>
                <Button variant="outline" size="sm" className="w-full" onClick={() => setStarting(k)}>
                  Generate {k.label.toLowerCase().replace('rfi', 'RFI')}
                </Button>
              </div>
            </Card>
          )
        })}
      </div>

      <Card className="gap-0 p-0">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <h3 className="text-sm font-semibold">Generated on this project</h3>
          <Link to={`/projects/${projectRefOf(projectId)}/status`} className="text-xs text-div-blue-deep hover:underline">
            Status reports are on their own tab
          </Link>
        </div>
        {isLoading ? (
          <div className="space-y-2 p-4">
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
          </div>
        ) : !docs?.length ? (
          <p className="p-4 text-sm text-muted-foreground">Nothing generated yet. Pick a template above.</p>
        ) : (
          <ul className="divide-y" aria-label="Generated documents">
            {docs.map((d) => (
              <DocRow key={d.id} projectId={projectId} doc={d} />
            ))}
          </ul>
        )}
      </Card>

      <StartDialog projectId={projectId} kind={starting} onClose={() => setStarting(null)} />
    </div>
  )
}

function DocRow({ projectId, doc }: { projectId: string; doc: GeneratedDocument }) {
  const meta = docKindMeta(doc.kind)
  return (
    <li>
      <Link to={`/projects/${projectRefOf(projectId)}/generate/${doc.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 hover:bg-muted/60">
        <span className="w-16 shrink-0 font-mono text-sm font-semibold">{doc.number}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{doc.title}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {meta.label}
            {doc.status === 'filed' && doc.folderPath ? `, filed in ${doc.folderPath.split('/').slice(-1)[0]}` : ''}
          </span>
        </span>
        <span className="text-xs text-muted-foreground">{formatDate(doc.updatedAt.slice(0, 10), 'MMM d')}</span>
        {doc.status === 'filed' ? (
          <span className="rounded-md bg-div-capri/15 px-2 py-0.5 text-xs font-semibold text-[#00776f] dark:text-div-capri">Filed v{doc.version}</span>
        ) : (
          <span className="rounded-md bg-secondary px-2 py-0.5 text-xs font-semibold text-secondary-foreground">Draft</span>
        )}
      </Link>
    </li>
  )
}

function StartDialog({ projectId, kind, onClose }: { projectId: string; kind: DocKindMeta | null; onClose: () => void }) {
  const navigate = useNavigate()
  const { data: sources } = useDocgenSources(kind ? projectId : undefined)
  const create = useCreateGeneratedDocument()
  const [sourceKey, setSourceKey] = useState('')
  const options = kind && sources ? sources[kind.kind] : []
  const guide = kind ? DOC_GUIDES[kind.kind] : null
  const pickedKind = sourceKey.split(':')[0]
  const addsToLog =
    kind?.kind === 'rfi' && pickedKind !== 'rfi'
      ? 'This adds a draft RFI to the RFI log. It stays a draft until you send it from the RFI page.'
      : kind?.kind === 'changeOrder' && pickedKind !== 'changeOrder' && pickedKind !== 'document'
        ? 'This adds a change order to the CO log for pricing. Edits here update it until it goes to review.'
        : null

  const start = async () => {
    if (!kind) return
    const picked = options.find((o) => `${o.source.kind}:${o.source.id}` === sourceKey)?.source ?? null
    try {
      const doc = await create.mutateAsync({ projectId, kind: kind.kind, source: picked })
      setSourceKey('')
      onClose()
      navigate(`/projects/${projectRefOf(projectId)}/generate/${doc.id}`)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <Dialog open={!!kind} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Generate {kind?.label.toLowerCase().replace('rfi', 'RFI')}</DialogTitle>
          <DialogDescription>{guide?.when}</DialogDescription>
        </DialogHeader>
        {kind && (
          <div className="space-y-3">
            {options.length > 0 && (
              <div className="grid gap-1">
                <Label htmlFor="docgen-source">Start from</Label>
                <SearchSelect id="docgen-source" value={sourceKey} onChange={(e) => setSourceKey(e.target.value)} className="w-full">
                  <SearchSelectOption value="">Project data only</SearchSelectOption>
                  {options.map((o) => (
                    <SearchSelectOption key={`${o.source.kind}:${o.source.id}`} value={`${o.source.kind}:${o.source.id}`}>
                      {o.source.label}
                    </SearchSelectOption>
                  ))}
                </SearchSelect>
              </div>
            )}
            <div>
              <p className="text-xs font-semibold text-muted-foreground">Fills in for you</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm">
                {guide?.filledFrom.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </div>
            {addsToLog && <p className="text-sm">{addsToLog}</p>}
            <p className="text-xs text-muted-foreground">Template: {kind.template}</p>
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={start} disabled={create.isPending}>
            Generate draft
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
