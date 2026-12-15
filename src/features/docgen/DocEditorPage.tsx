import { ArrowLeft, Download, FolderUp, Printer, Save, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { coApprovalFlags, type DocKindMeta } from '@/data/api'
import type { GeneratedDocument, GeneratedForm } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { FormEditor } from './Editors'
import { nativeFile, saveBlob } from './export/download'
import { DOC_GUIDES } from './guides'
import { useDeleteGeneratedDocument, useFileGeneratedDocument, useGeneratedDocument, useUpdateGeneratedDocument } from './hooks'
import { FormPaper } from './Papers'
import { projectRefOf } from '@/lib/projectRef'

/** /projects/:projectId/generate/:docId: edit on the left, the Div formatted page on the right. */
export function DocEditorPage() {
  const { docId = '' } = useParams()
  const { data, isLoading } = useGeneratedDocument(docId)
  if (isLoading) return <Skeleton className="h-[70vh] rounded-xl" />
  if (!data) return <p className="text-sm text-muted-foreground">Document not found.</p>
  return <Editor key={data.doc.id + data.doc.updatedAt} view={data} />
}

interface View {
  doc: GeneratedDocument
  meta: DocKindMeta
  target: { folder: string; base: string }
  createdByName: string
  filedByName: string
}

function Editor({ view }: { view: View }) {
  const { doc, meta, target } = view
  const navigate = useNavigate()
  const [form, setForm] = useState<GeneratedForm>(doc.form)
  const [pane, setPane] = useState<'edit' | 'preview'>('edit')
  const dirty = JSON.stringify(form) !== JSON.stringify(doc.form)
  const update = useUpdateGeneratedDocument()
  const file = useFileGeneratedDocument()
  const remove = useDeleteGeneratedDocument()
  const guide = DOC_GUIDES[doc.kind]
  const flags = form.kind === 'changeOrder' ? coApprovalFlags(form) : []
  const base = `/projects/${projectRefOf(doc.projectId)}/generate`
  const sourceLink =
    doc.source?.kind === 'rfi'
      ? `/projects/${projectRefOf(doc.projectId)}/rfis/${doc.source.id}`
      : doc.source?.kind === 'submittal'
        ? `/projects/${projectRefOf(doc.projectId)}/submittals/${doc.source.id}`
        : doc.source?.kind === 'issue'
          ? `/projects/${projectRefOf(doc.projectId)}/issues/${doc.source.id}`
          : null

  const save = async () => {
    if (!dirty) return true
    try {
      await update.mutateAsync({ id: doc.id, form })
      return true
    } catch (e) {
      toast.error((e as Error).message)
      return false
    }
  }

  const download = async () => {
    if (!(await save())) return
    const blob = await nativeFile(form)
    saveBlob(blob, `${target.base}.${meta.formats[0]}`)
  }

  const fileIt = async () => {
    if (!(await save())) return
    try {
      const filed = await file.mutateAsync(doc.id)
      toast.success(`Filed to ${filed.folderPath?.split('/').pop()}`, { description: filed.fileNames.join(', ') })
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const print = async () => {
    if (await save()) navigate(`${base}/${doc.id}/print`)
  }

  const del = async () => {
    try {
      await remove.mutateAsync(doc.id)
      navigate(base)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link to={base} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-3" aria-hidden /> Generate documents
          </Link>
          <h2 className="font-display text-lg font-bold">
            {form.number.startsWith('RFI') ? form.number : `${meta.label} ${form.number}`}
          </h2>
          <p className="text-sm text-muted-foreground">
            {doc.status === 'filed'
              ? `Filed v${doc.version} on ${formatDate(doc.filedAt?.slice(0, 10))} by ${view.filedByName}.`
              : `Draft started by ${view.createdByName}.`}{' '}
            {sourceLink && (
              <>
                From{' '}
                <Link to={sourceLink} className="text-div-blue-deep hover:underline dark:text-div-blue">
                  {doc.source?.label}
                </Link>
                .{' '}
              </>
            )}
            {dirty && <span className="font-medium text-foreground">Unsaved changes.</span>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {doc.status === 'draft' && (
            <Button variant="ghost" size="sm" onClick={del} aria-label="Delete draft">
              <Trash2 />
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={save} disabled={!dirty || update.isPending}>
            <Save /> Save
          </Button>
          <Button variant="outline" size="sm" onClick={download}>
            <Download /> {meta.formats[0].toUpperCase()}
          </Button>
          <Button variant="outline" size="sm" onClick={print}>
            <Printer /> PDF
          </Button>
          <Button size="sm" onClick={fileIt} disabled={file.isPending}>
            <FolderUp /> {doc.status === 'filed' ? 'File new version' : 'File to SharePoint'}
          </Button>
        </div>
      </div>

      {flags.length > 0 && (
        <div role="alert" className="rounded-lg border border-div-orange/40 bg-div-orange/10 px-3 py-2 text-sm">
          {flags.map((f) => (
            <p key={f}>{f}</p>
          ))}
        </div>
      )}

      <div className="inline-flex rounded-lg border p-0.5 lg:hidden" role="tablist" aria-label="Editor view">
        {(['edit', 'preview'] as const).map((p) => (
          <button
            key={p}
            role="tab"
            aria-selected={pane === p}
            onClick={() => setPane(p)}
            className={cn('rounded-md px-3 py-1 text-sm', pane === p ? 'bg-div-blue/10 font-semibold text-div-blue-deep' : 'text-muted-foreground')}
          >
            {p === 'edit' ? 'Edit' : 'Preview'}
          </button>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,30rem)_minmax(0,1fr)]">
        <div className={cn('space-y-4', pane === 'preview' && 'hidden lg:block')}>
          <Card className="@container p-4">
            <FormEditor form={form} onChange={setForm} />
          </Card>
          <Card className="gap-2 p-4">
            <h3 className="font-display text-sm font-semibold">How we do it</h3>
            <p className="text-sm text-muted-foreground">{guide.when}</p>
            <ol className="list-decimal space-y-1 pl-5 text-sm">
              {guide.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
            <p className="text-sm">
              <span className="font-semibold">File as: </span>
              {guide.fileAs}
            </p>
          </Card>
        </div>
        <div className={cn('min-w-0 space-y-3', pane === 'edit' && 'hidden lg:block')}>
          <Card className="gap-1 p-3 text-xs">
            <div>
              <span className="text-muted-foreground">SharePoint folder </span>
              <span className="font-mono break-all">{doc.folderPath ?? target.folder}</span>
            </div>
            <div className="text-muted-foreground">
              {doc.fileNames.length ? doc.fileNames.join(', ') : meta.formats.map((f) => `${target.base}.${f}`).join(', ')}
            </div>
            {doc.sharePointUrl && (
              <a href={doc.sharePointUrl} target="_blank" rel="noreferrer" className="text-div-blue-deep hover:underline">
                Open folder in SharePoint
              </a>
            )}
          </Card>
          <div className="overflow-x-auto rounded-xl bg-muted/50 p-2 sm:p-4">
            <FormPaper form={form} internal />
          </div>
        </div>
      </div>
    </div>
  )
}
