import { ArrowLeft } from 'lucide-react'
import { useState } from 'react'
import { Link, useOutletContext, useParams } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { getCurrentUserId, type ProjectSummary, type SubmittalDetail } from '@/data/api'
import { SUBMITTAL_ACTIONS, type SubmittalAction, type WorkflowMessage } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { LinkedDocumentPreview } from '@/features/documents/LinkedDocumentPreview'
import { useAddSubmittalNote, useReturnSubmittal, useSubmitSubmittal, useSubmittal, useUpdateSubmittal, useWorkflowFormOptions } from './hooks'
import { ActionBadge, AttachmentPicker, BallInCourt, DueText, Field, HistoryList, MessageThread, OrderRiskBadge, parseRefKey, PartySelect, refKey, SubmittalStatusBadge } from './parts'
import { useProjectId } from '@/features/projects/ProjectRefRoute'
import { projectRefOf } from '@/lib/projectRef'
import { joinParts } from '@/lib/utils'

type Mode = 'submit' | 'review' | 'note'

function Composer({ detail, mode, onDone, sharePointBase }: { detail: SubmittalDetail; mode: Mode; onDone: () => void; sharePointBase: string }) {
  const { submittal: s } = detail
  const { data: options } = useWorkflowFormOptions(s.projectId)
  const [from, setFrom] = useState(refKey(s.reviewer))
  const [action, setAction] = useState<SubmittalAction>('Approved as noted')
  const [body, setBody] = useState('')
  const [files, setFiles] = useState<WorkflowMessage['attachments']>([])
  const submit = useSubmitSubmittal()
  const review = useReturnSubmittal()
  const note = useAddSubmittalNote()
  const resubmit = s.status === 'Returned'
  const title = mode === 'submit' ? (resubmit ? `Resubmit as Rev ${s.revision + 1}` : 'Submit for review') : mode === 'review' ? 'Log the review' : 'Add a note'
  const done = (msg: string) => () => {
    toast.success(msg)
    onDone()
  }
  const save = () => {
    if (mode === 'submit') {
      if (!files.length) return toast.error('Attach the package before you submit it.')
      submit.mutate([s.id, { note: body, attachments: files }], { onSuccess: done(resubmit ? `Resubmitted as Rev ${s.revision + 1}` : 'Submitted for review') })
    } else if (mode === 'review') review.mutate([s.id, { action, body, author: parseRefKey(from) ?? undefined, attachments: files }], { onSuccess: done(`Logged: ${action}`) })
    else note.mutate([s.id, body, files], { onSuccess: done('Note added') })
  }
  return (
    <form
      className="grid gap-3 rounded-lg border bg-muted/30 p-3"
      aria-label={title}
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
    >
      <p className="text-sm font-semibold">{title}</p>
      {mode === 'review' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="sub-from">Reviewed by</Label>
            <PartySelect id="sub-from" value={from} onChange={setFrom} parties={options?.parties ?? []} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="sub-action">Action</Label>
            <SearchSelect id="sub-action" className="h-9 w-full text-sm" value={action} onChange={(e) => setAction(e.target.value as SubmittalAction)}>
              {SUBMITTAL_ACTIONS.map((a) => (
                <SearchSelectOption key={a} value={a}>
                  {a}
                </SearchSelectOption>
              ))}
            </SearchSelect>
          </div>
        </div>
      )}
      <Textarea
        aria-label={title}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        className="min-h-20 bg-background"
        placeholder={mode === 'review' ? 'Reviewer comments' : mode === 'submit' ? 'Transmittal note, for example which comments this revision answers' : 'Note'}
        required={mode === 'note'}
      />
      <AttachmentPicker value={files} onChange={setFiles} sharePointBase={`${sharePointBase}/Submittals`} />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" variant="solid" disabled={submit.isPending || review.isPending || note.isPending}>
          {mode === 'submit' ? (resubmit ? 'Resubmit' : 'Submit') : mode === 'review' ? 'Save review' : 'Add note'}
        </Button>
      </div>
    </form>
  )
}

function Details({ detail }: { detail: SubmittalDetail }) {
  const { submittal: s, row } = detail
  const update = useUpdateSubmittal()
  const open = s.status !== 'Closed'
  return (
    <Card className="gap-2 rounded-xl">
      <CardHeader>
        <CardTitle className="text-sm">Details</CardTitle>
      </CardHeader>
      <CardContent>
        <dl className="divide-y">
          <Field label="Type">{s.type}</Field>
          <Field label="Spec section">{s.specSection || <span className="text-muted-foreground">None</span>}</Field>
          <Field label="Reviewer">
            {row.reviewer?.name}
            <span className="block text-xs text-muted-foreground">
              {joinParts([row.reviewer?.role, row.reviewer?.company])}
            </span>
          </Field>
          <Field label="Prepared by">{detail.preparedBy?.name}</Field>
          <Field label="Copied">{detail.distribution.length ? detail.distribution.map((p) => p.name).join(', ') : <span className="text-muted-foreground">No one</span>}</Field>
          <Field label="Review due">
            {open ? (
              <Input aria-label="Review due" type="date" className="h-8 w-40" value={s.dueDate ?? ''} onChange={(e) => update.mutate([s.id, { dueDate: e.target.value || null }])} />
            ) : (
              <DueText date={s.dueDate} daysPastDue={0} />
            )}
          </Field>
          <Field label="Required on site">
            <Input aria-label="Required on site" type="date" className="h-8 w-40" value={s.requiredOnSite ?? ''} onChange={(e) => update.mutate([s.id, { requiredOnSite: e.target.value || null }])} />
          </Field>
          <Field label="Lead time">
            <span className="inline-flex items-center gap-2">
              <Input
                aria-label="Lead time in days"
                type="number"
                min={0}
                className="h-8 w-20"
                defaultValue={s.leadTimeDays ?? ''}
                onBlur={(e) => {
                  const v = e.target.value === '' ? null : Number(e.target.value)
                  if (v !== s.leadTimeDays) update.mutate([s.id, { leadTimeDays: v }])
                }}
              />
              <span className="text-xs text-muted-foreground">days</span>
            </span>
          </Field>
          <Field label="Order by">
            <span className="tabular-nums">{row.orderBy ? formatDate(row.orderBy) : <span className="text-muted-foreground">Set required on site and lead time</span>}</span>
            <span className="mt-1 block">
              <OrderRiskBadge risk={row.orderRisk} />
            </span>
          </Field>
          {detail.document && (
            <Field label="Document">
              <Link to={detail.document.link} className="text-link hover:underline">
                {detail.document.number}
              </Link>
              {detail.document.revisions.length > 0 && (
                <span className="mt-0.5 flex flex-wrap gap-x-2 text-xs">
                  {detail.document.revisions.map((r) => (
                    <Link key={r.id} to={r.link} className={r.status === 'current' ? 'text-link hover:underline' : 'text-muted-foreground hover:underline'}>
                      {r.label}
                    </Link>
                  ))}
                </span>
              )}
            </Field>
          )}
        </dl>
      </CardContent>
    </Card>
  )
}

/** /projects/:projectId/submittals/:submittalId */
export function SubmittalDetailPage() {
  const { submittalId } = useParams()
  const projectId = useProjectId()
  const ctx = useOutletContext<{ project?: ProjectSummary } | undefined>()
  const { data: detail, isLoading } = useSubmittal(submittalId)
  const [mode, setMode] = useState<Mode | null>(null)
  const me = getCurrentUserId()

  if (isLoading)
    return (
      <div className="grid gap-4" aria-busy>
        <Skeleton className="h-32 rounded-xl" />
        <Skeleton className="h-64 rounded-xl" />
      </div>
    )
  if (!detail || detail.submittal.projectId !== projectId)
    return (
      <div className="rounded-xl border border-dashed px-6 py-12 text-center">
        <p className="font-display font-bold">Submittal not found</p>
        <Button variant="outline" className="mt-3" asChild>
          <Link to={`/projects/${projectRefOf(projectId)}/submittals`}>Back to the submittal log</Link>
        </Button>
      </div>
    )

  const { submittal: s, row } = detail
  const sharePointBase = ctx?.project?.sharePointUrl ?? ''

  return (
    <div className="grid gap-5">
      <Link to={`/projects/${projectRefOf(projectId)}/submittals`} className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-link hover:underline">
        <ArrowLeft className="size-4" /> Submittal log
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-muted-foreground">
              {detail.project.code} {row.number} Rev {s.revision}
            </span>
            <SubmittalStatusBadge status={s.status} />
            {s.action && <ActionBadge action={s.action} />}
          </div>
          <h2 className="mt-1 font-display text-lg font-bold md:text-xl">{s.title}</h2>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <span className="inline-flex items-center gap-1.5">
              <span className="text-xs text-muted-foreground">Ball in court</span>
              <BallInCourt party={row.ballInCourt} currentUserId={me} />
            </span>
            {s.status === 'Submitted' && (
              <span className="inline-flex items-center gap-1.5">
                <span className="text-xs text-muted-foreground">Review due</span>
                <DueText date={s.dueDate} daysPastDue={row.daysPastDue} />
              </span>
            )}
            {s.status === 'Closed' && s.action && <span className="text-xs text-muted-foreground">Released for order {s.returnedAt ? formatDate(s.returnedAt.slice(0, 10)) : ''}</span>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={() => setMode('note')}>
            Add note
          </Button>
          {s.status === 'Submitted' && <Button onClick={() => setMode('review')}>Log review</Button>}
          {(s.status === 'Draft' || s.status === 'Returned') && <Button onClick={() => setMode('submit')}>{s.status === 'Draft' ? 'Submit for review' : `Resubmit as Rev ${s.revision + 1}`}</Button>}
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="grid min-w-0 content-start gap-5">
          <LinkedDocumentPreview documentId={s.documentId} revisionId={s.revisionId} title={`Package, Rev ${s.revision}`} />

          <Card className="gap-3 rounded-xl">
            <CardHeader>
              <CardTitle className="text-sm">Submissions and reviews</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4">
              {mode && <Composer key={mode} detail={detail} mode={mode} onDone={() => setMode(null)} sharePointBase={sharePointBase} />}
              <MessageThread messages={[...detail.messages].reverse()} empty="Not submitted yet. Attach the package and submit it for review." />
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
          <Details detail={detail} />
        </div>
      </div>
    </div>
  )
}
