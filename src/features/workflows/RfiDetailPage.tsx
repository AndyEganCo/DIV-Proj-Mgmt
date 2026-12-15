import { ArrowLeft, Download, ExternalLink } from 'lucide-react'
import { useState } from 'react'
import { Link, useOutletContext, useParams } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { featureOn } from '@/app/features'
import { RfiChangeOrdersCard } from '@/features/change-orders/RfiChangeOrdersCard'
import { nativeFile, saveBlob } from '@/features/docgen/export/download'
import { useCanEditProject } from '@/features/issue-form/hooks'
import { ViewOnlyNote } from '@/features/issues/ViewOnlyNote'
import { getCurrentUserId, type ProjectSummary, type RfiDetail } from '@/data/api'
import type { RfiImpact, WorkflowMessage } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { LinkedDocumentPreview } from '@/features/documents/LinkedDocumentPreview'
import { AddContactInline } from './AddContactInline'
import { useCloseRfi, useFollowUpRfi, useRespondToRfi, useRfi, useRfiForm, useSendRfi, useUpdateRfi, useVoidRfi, useWorkflowFormOptions } from './hooks'
import { AttachmentPicker, BallInCourt, DueText, Field, HistoryList, MessageThread, parseRefKey, PartySelect, refKey, RfiStatusBadge } from './parts'
import { useProjectId } from '@/features/projects/ProjectRefRoute'
import { projectRefOf } from '@/lib/projectRef'
import { joinParts } from '@/lib/utils'

type Mode = 'answer' | 'response' | 'followUp' | 'close' | 'void'

const MODE_COPY: Record<Mode, { title: string; button: string; placeholder: string }> = {
  answer: { title: 'Log the official answer', button: 'Save answer', placeholder: 'Paste the answer from their email or response form' },
  response: { title: 'Add a response', button: 'Add response', placeholder: 'A reminder, a partial answer or a clarification' },
  followUp: { title: 'Ask a follow up', button: 'Send follow up', placeholder: 'What is still unclear' },
  close: { title: 'Close the RFI', button: 'Close RFI', placeholder: 'Optional note, for example where the answer goes in the drawings' },
  void: { title: 'Void the RFI', button: 'Void RFI', placeholder: 'Why this RFI is no longer needed' },
}

function Composer({ detail, mode, onDone, sharePointBase }: { detail: RfiDetail; mode: Mode; onDone: () => void; sharePointBase: string }) {
  const { rfi } = detail
  const me = getCurrentUserId()
  const { data: options } = useWorkflowFormOptions(rfi.projectId)
  const [from, setFrom] = useState(mode === 'answer' ? refKey(rfi.assignedTo) : me ? `user:${me}` : '')
  const [body, setBody] = useState('')
  const [files, setFiles] = useState<WorkflowMessage['attachments']>([])
  const respond = useRespondToRfi()
  const followUp = useFollowUpRfi()
  const close = useCloseRfi()
  const voidIt = useVoidRfi()
  const pending = respond.isPending || followUp.isPending || close.isPending || voidIt.isPending
  const copy = MODE_COPY[mode]
  const done = (msg: string) => () => {
    toast.success(msg)
    onDone()
  }

  const save = () => {
    if (mode === 'answer' || mode === 'response')
      respond.mutate([rfi.id, { body, author: parseRefKey(from) ?? undefined, official: mode === 'answer', attachments: files }], { onSuccess: done(mode === 'answer' ? 'Answer logged. The ball is back with Diversified.' : 'Response added') })
    else if (mode === 'followUp') followUp.mutate([rfi.id, body, files], { onSuccess: done('Follow up sent') })
    else if (mode === 'close') close.mutate([rfi.id, body], { onSuccess: done('RFI closed') })
    else voidIt.mutate([rfi.id, body], { onSuccess: done('RFI void') })
  }

  return (
    <form
      className="grid gap-3 rounded-lg border bg-muted/30 p-3"
      aria-label={copy.title}
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
    >
      <p className="text-sm font-semibold">{copy.title}</p>
      {(mode === 'answer' || mode === 'response') && (
        <div className="grid gap-1.5 sm:max-w-sm">
          <Label htmlFor="rfi-from">From</Label>
          <PartySelect id="rfi-from" value={from} onChange={setFrom} parties={options?.parties ?? []} />
          <AddContactInline projectId={rfi.projectId} onAdded={(c) => setFrom(`contact:${c.id}`)} />
        </div>
      )}
      <Textarea aria-label={copy.title} value={body} onChange={(e) => setBody(e.target.value)} placeholder={copy.placeholder} className="min-h-24 bg-background" required={mode !== 'close'} />
      {mode !== 'close' && mode !== 'void' && featureOn('rfiFiles') && <AttachmentPicker value={files} onChange={setFiles} sharePointBase={`${sharePointBase}/RFIs`} />}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" variant={mode === 'void' ? 'destructive' : 'solid'} disabled={pending}>
          {copy.button}
        </Button>
      </div>
    </form>
  )
}

function Actions({ detail, setMode }: { detail: RfiDetail; setMode: (m: Mode) => void }) {
  const send = useSendRfi()
  const { status } = detail.rfi
  if (status === 'Draft')
    return (
      <>
        <Button variant="ghost" onClick={() => setMode('void')}>
          Void
        </Button>
        <Button disabled={send.isPending} onClick={() => send.mutate([detail.rfi.id], { onSuccess: () => toast.success(`${detail.row.number} sent to ${detail.row.assignedTo?.name}`) })}>
          Send RFI
        </Button>
      </>
    )
  if (status === 'Open')
    return (
      <>
        <Button variant="ghost" onClick={() => setMode('void')}>
          Void
        </Button>
        <Button variant="outline" onClick={() => setMode('response')}>
          Add response
        </Button>
        <Button onClick={() => setMode('answer')}>Log answer</Button>
      </>
    )
  if (status === 'Answered')
    return (
      <>
        <Button variant="outline" onClick={() => setMode('followUp')}>
          Ask a follow up
        </Button>
        <Button onClick={() => setMode('close')}>Close RFI</Button>
      </>
    )
  return null
}

/** Div's RFI form (Word), filled from the RFI and its answer, named the way Div files it. */
function DownloadFormButton({ rfiId }: { rfiId: string }) {
  const get = useRfiForm()
  return (
    <Button
      variant="outline"
      disabled={get.isPending}
      onClick={() =>
        get.mutate([rfiId], {
          onSuccess: async ({ form, fileName }) => {
            saveBlob(await nativeFile(form), fileName)
            toast.success(`Downloaded ${fileName}`)
          },
        })
      }
    >
      <Download /> RFI form
    </Button>
  )
}

function ImpactSelect({ id, value, onChange }: { id: string; value: RfiImpact; onChange: (v: RfiImpact) => void }) {
  return (
    <SearchSelect id={id} className="h-9 w-32 text-sm" value={value} onChange={(e) => onChange(e.target.value as RfiImpact)}>
      {(['None', 'TBD', 'Yes'] as const).map((i) => (
        <SearchSelectOption key={i} value={i}>
          {i}
        </SearchSelectOption>
      ))}
    </SearchSelect>
  )
}

function Details({ detail, canEdit }: { detail: RfiDetail; canEdit: boolean }) {
  const { rfi, row } = detail
  const update = useUpdateRfi()
  const editable = canEdit && rfi.status !== 'Closed' && rfi.status !== 'Void'
  const patch = (p: Parameters<typeof update.mutate>[0][1]) => update.mutate([rfi.id, p])
  return (
    <Card className="gap-2 rounded-xl">
      <CardHeader>
        <CardTitle className="text-sm">Details</CardTitle>
      </CardHeader>
      <CardContent>
        <dl className="divide-y">
          <Field label="To">
            {row.assignedTo?.name}
            <span className="block text-xs text-muted-foreground">
              {joinParts([row.assignedTo?.role, row.assignedTo?.company])}
            </span>
          </Field>
          <Field label="From">{detail.author?.name}</Field>
          <Field label="Copied">{detail.distribution.length ? detail.distribution.map((p) => p.name).join(', ') : <span className="text-muted-foreground">No one</span>}</Field>
          <Field label="Spec section">{rfi.specSection || <span className="text-muted-foreground">None</span>}</Field>
          <Field label="Drawing">
            {rfi.drawingRef || (!detail.revision && <span className="text-muted-foreground">None</span>)}
            {detail.revision && (
              <Link to={detail.revision.link} className="block text-link hover:underline">
                {detail.revision.documentNumber} {detail.revision.label}
                {!detail.revision.current && <span className="ml-1 text-xs text-muted-foreground">(superseded)</span>}
              </Link>
            )}
          </Field>
          {detail.issue && (
            <Field label="From issue">
              <Link to={detail.issue.link} className="text-link hover:underline">
                {detail.issue.number}
              </Link>
              <span className="block truncate text-xs text-muted-foreground">{detail.issue.title}</span>
            </Field>
          )}
          <Field label="Answer due">
            {editable ? (
              <Input aria-label="Answer due" type="date" className="h-8 w-40" value={rfi.dueDate ?? ''} onChange={(e) => patch({ dueDate: e.target.value || null })} />
            ) : (
              <DueText date={rfi.dueDate} daysPastDue={0} />
            )}
          </Field>
          <Field label="Cost impact">{editable ? <ImpactSelect id="rfi-cost-edit" value={rfi.costImpact} onChange={(v) => patch({ costImpact: v })} /> : rfi.costImpact}</Field>
          <Field label="Schedule impact">{editable ? <ImpactSelect id="rfi-schedule-edit" value={rfi.scheduleImpact} onChange={(v) => patch({ scheduleImpact: v })} /> : rfi.scheduleImpact}</Field>
          {(featureOn('statusReports') || featureOn('portal')) && (
            <Field label="Client report">
              <label className="flex items-center gap-2">
                <Switch checked={rfi.clientVisible} disabled={!canEdit} onCheckedChange={(v) => patch({ clientVisible: v })} aria-label="Show on the client status report" />
                <span className="text-xs text-muted-foreground">{rfi.clientVisible ? 'On the RFI log' : 'Internal'}</span>
              </label>
            </Field>
          )}
        </dl>
      </CardContent>
    </Card>
  )
}

/** /projects/:projectId/rfis/:rfiId */
export function RfiDetailPage() {
  const { rfiId } = useParams()
  const projectId = useProjectId()
  const ctx = useOutletContext<{ project?: ProjectSummary } | undefined>()
  const { data: detail, isLoading } = useRfi(rfiId)
  const [mode, setMode] = useState<Mode | null>(null)
  const me = getCurrentUserId()
  const { data: canEdit = true } = useCanEditProject(projectId)

  if (isLoading)
    return (
      <div className="grid gap-4" aria-busy>
        <Skeleton className="h-32 rounded-xl" />
        <Skeleton className="h-64 rounded-xl" />
      </div>
    )
  if (!detail || detail.rfi.projectId !== projectId)
    return (
      <div className="rounded-xl border border-dashed px-6 py-12 text-center">
        <p className="font-display font-bold">RFI not found</p>
        <Button variant="outline" className="mt-3" asChild>
          <Link to={`/projects/${projectRefOf(projectId)}/rfis`}>Back to the RFI log</Link>
        </Button>
      </div>
    )

  const { rfi, row } = detail
  const sharePointBase = ctx?.project?.sharePointUrl ?? ''

  return (
    <div className="grid gap-5">
      <Link to={`/projects/${projectRefOf(projectId)}/rfis`} className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-link hover:underline">
        <ArrowLeft className="size-4" /> RFI log
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-muted-foreground">
              {detail.project.code} {row.number}
            </span>
            <RfiStatusBadge status={rfi.status} />
          </div>
          <h2 className="mt-1 font-display text-lg font-bold md:text-xl">{rfi.subject}</h2>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <span className="inline-flex items-center gap-1.5">
              <span className="text-xs text-muted-foreground">Ball in court</span>
              <BallInCourt party={row.ballInCourt} currentUserId={me} />
            </span>
            {rfi.status === 'Open' && (
              <span className="inline-flex items-center gap-1.5">
                <span className="text-xs text-muted-foreground">Due</span>
                <DueText date={rfi.dueDate} daysPastDue={row.daysPastDue} />
              </span>
            )}
            {rfi.sentAt && <span className="text-xs text-muted-foreground">Sent {formatDate(rfi.sentAt.slice(0, 10))}</span>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <DownloadFormButton rfiId={rfi.id} />
          {canEdit && <Actions detail={detail} setMode={setMode} />}
        </div>
      </div>

      {!canEdit && <ViewOnlyNote />}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="grid min-w-0 content-start gap-5">
          <Card className="gap-3 rounded-xl">
            <CardHeader>
              <CardTitle className="text-sm">Question</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3">
              <p className="text-sm leading-relaxed whitespace-pre-wrap">{rfi.question}</p>
              {rfi.proposal && (
                <div className="rounded-lg border-l-2 border-div-blue bg-muted/40 px-3 py-2">
                  <p className="text-xs font-semibold text-muted-foreground">Proposed answer</p>
                  <p className="text-sm whitespace-pre-wrap">{rfi.proposal}</p>
                </div>
              )}
            </CardContent>
          </Card>

          {featureOn('documents') && <LinkedDocumentPreview documentId={rfi.documentId} revisionId={rfi.revisionId} title={rfi.drawingRef ? `Drawing, ${rfi.drawingRef}` : 'Drawing'} />}

          <Card className="gap-3 rounded-xl">
            <CardHeader>
              <CardTitle className="text-sm">Responses</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4">
              <MessageThread messages={detail.messages} empty="Not sent yet. Send the RFI to start the thread." />
              {mode && canEdit && <Composer key={mode} detail={detail} mode={mode} onDone={() => setMode(null)} sharePointBase={sharePointBase} />}
            </CardContent>
          </Card>

          <Card className="gap-3 rounded-xl">
            <CardHeader>
              <CardTitle className="text-sm">History</CardTitle>
            </CardHeader>
            <CardContent>
              <HistoryList entries={detail.activity} />
            </CardContent>
          </Card>
        </div>
        <div className="grid min-w-0 content-start gap-5">
          <Details detail={detail} canEdit={canEdit} />
          {featureOn('changeOrders') && <RfiChangeOrdersCard rfi={rfi} />}
          {sharePointBase && featureOn('documents') && (
            <Button variant="outline" asChild className="w-fit">
              <a href={`${sharePointBase}/RFIs`} target="_blank" rel="noreferrer">
                RFI folder in SharePoint <ExternalLink />
              </a>
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
