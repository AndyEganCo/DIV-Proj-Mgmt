import { featureOn } from '@/app/features'
import { Bell, BellOff, Check, CheckCircle2, ClipboardList, Pencil, RotateCcw, Trash2, X } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { TRACKER_BASE, useInTracker } from '@/features/tracker/base'
import { useState } from 'react'
import { PastDueBadge } from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { assigneeOptions } from '../assigneeOptions'
import { issuePeopleChoices } from '../people'
import { canCloseIssue, canDeleteIssue, canReopenIssue, getCurrentUser, isClosed, setWatching, updateIssue } from '@/data/api'
import { DeleteIssuesDialog } from '../DeleteIssuesDialog'
import { useDeleteRights } from '../hooks'
import { ISSUE_PRIORITIES, ISSUE_STATUSES, type IssuePriority, type IssueStatus, type User } from '@/data/types'
import { daysPast, formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { CloseIssueDialog, ReopenIssueDialog } from './CloseIssueDialog'
import { useAction, type IssueDetailData } from './hooks'
import { FieldLabel } from './parts'
import { projectRefOf } from '@/lib/projectRef'

const STATUS_DOT: Record<IssueStatus, string> = {
  'Not Started': 'bg-muted-foreground/50',
  'In Progress': 'bg-div-blue',
  'Waiting on Info': 'bg-div-orange',
  'On Hold': 'bg-div-plum',
  Complete: 'bg-div-capri',
  Cancelled: 'bg-muted-foreground/50',
}

const PRIORITY_DOT: Record<IssuePriority, string> = {
  Critical: 'bg-div-red',
  High: 'bg-div-orange',
  Medium: 'bg-div-blue',
  Low: 'bg-muted-foreground/50',
}

function InlineTitle({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const start = () => {
    setDraft(value)
    setEditing(true)
  }
  const save = () => {
    const v = draft.trim()
    if (v && v !== value) onSave(v)
    setEditing(false)
  }
  if (editing)
    return (
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <Input
          autoFocus
          aria-label="Issue title"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && setEditing(false)}
          className="h-10 font-display text-lg font-bold md:text-xl"
        />
        <Button type="submit" size="icon-sm" variant="secondary" aria-label="Save title">
          <Check />
        </Button>
        <Button type="button" size="icon-sm" variant="ghost" aria-label="Cancel" onClick={() => setEditing(false)}>
          <X />
        </Button>
      </form>
    )
  return (
    <h2 className="group flex items-start gap-2 font-display text-xl leading-snug font-bold text-div-navy md:text-2xl dark:text-white">
      <button type="button" onClick={start} className="text-left hover:text-div-blue-deep dark:hover:text-div-blue">
        {value}
      </button>
      <Button size="icon-xs" variant="ghost" aria-label="Edit title" onClick={start} className="mt-1 opacity-60 group-hover:opacity-100">
        <Pencil />
      </Button>
    </h2>
  )
}

export function IssueHeader({ detail, label, team, users = [] }: { detail: IssueDetailData; label: string; team: User[]; users?: User[] }) {
  const { issue, people } = detail
  const me = getCurrentUser()!
  const inTracker = useInTracker()
  const checklistLink = !inTracker && featureOn('checklists')
  const update = useAction(updateIssue)
  const watch = useAction(setWatching)
  const [closing, setClosing] = useState<'Complete' | 'Cancelled' | null>(null)
  const [reopening, setReopening] = useState<IssueStatus | null>(null)
  const [deleting, setDeleting] = useState(false)
  const { data: rights } = useDeleteRights()
  const canDelete = !!rights && canDeleteIssue(rights, issue)
  const navigate = useNavigate()
  const listPath = inTracker ? `${TRACKER_BASE}?project=${issue.projectId}` : `/projects/${projectRefOf(issue.projectId)}/issues`

  const closed = isClosed(issue.status)
  const canComplete = canCloseIssue(me, issue, 'Complete', people)
  const canCancel = canCloseIssue(me, issue, 'Cancelled', people)
  const canReopen = canReopenIssue(me, issue)
  const watching = people.some((p) => p.personId === me.id && p.role === 'watcher')
  const pastDue = !closed && issue.dueDate ? daysPast(issue.dueDate) : 0
  const blocking = issue.tags.some((t) => t.toLowerCase().startsWith('blocking'))
  const patch = (p: Parameters<typeof updateIssue>[1]) => update.mutate([issue.id, p])

  const onStatus = (next: IssueStatus) => {
    if (next === issue.status) return
    if (closed) return setReopening(next)
    if (next === 'Complete' || next === 'Cancelled') return setClosing(next)
    patch({ status: next })
  }

  const choices = issuePeopleChoices(team, users)
  // Someone assigned who is no longer anywhere in the lists still shows by name
  const known = [...choices.team, ...choices.others].some((u) => u.id === issue.assigneeId)
  const current = !issue.assigneeId || known ? null : (users.find((u) => u.id === issue.assigneeId) ?? ({ id: issue.assigneeId, name: 'Former team member' } as User))

  return (
    <section aria-label="Issue summary" className="rounded-3xl border bg-card p-5 shadow-sm md:p-6 [&_[data-slot=search-select]]:w-full">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-xs font-semibold text-muted-foreground">{label}</span>
        {pastDue > 0 && <PastDueBadge days={pastDue} />}
        {blocking && <span className="rounded-full bg-div-red/15 px-2.5 py-0.5 text-xs font-semibold text-div-red">Blocking commissioning</span>}
        {issue.clientVisible && <span className="rounded-full bg-div-plum/15 px-2.5 py-0.5 text-xs font-semibold text-div-plum">Client visible</span>}
        {issue.checklistSource && !checklistLink && (
          <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">
            <ClipboardList className="size-3" aria-hidden /> From checklist
          </span>
        )}
        {issue.checklistSource && checklistLink && (
          <Link
            to={`/projects/${projectRefOf(issue.projectId)}/checklists/${issue.checklistSource.checklistId}#line-${issue.checklistSource.itemId}`}
            className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-0.5 text-xs font-semibold text-link hover:underline"
          >
            <ClipboardList className="size-3" aria-hidden /> From checklist
          </Link>
        )}
        {issue.closedDate && <span className="text-xs text-muted-foreground">Closed {formatDate(issue.closedDate)}</span>}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => watch.mutate([issue.id, !watching])} aria-pressed={watching}>
            {watching ? <BellOff /> : <Bell />}
            {watching ? 'Unwatch' : 'Watch'}
          </Button>
          {!closed && canComplete && (
            <Button size="sm" onClick={() => setClosing('Complete')}>
              <CheckCircle2 /> Mark complete
            </Button>
          )}
          {canDelete && (
            <Button variant="ghost" size="sm" onClick={() => setDeleting(true)}>
              <Trash2 /> Delete
            </Button>
          )}
          {closed && canReopen && (
            <Button size="sm" onClick={() => setReopening('In Progress')}>
              <RotateCcw /> Reopen
            </Button>
          )}
        </div>
      </div>

      <div className="mt-3">
        <InlineTitle value={issue.title} onSave={(title) => patch({ title })} />
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <div>
          <FieldLabel htmlFor="issue-status">Status</FieldLabel>
          <div className="relative">
            <span className={cn('pointer-events-none absolute top-1/2 left-3 z-10 size-2 -translate-y-1/2 rounded-full', STATUS_DOT[issue.status])} />
            <SearchSelect
              id="issue-status"
              value={issue.status}
              disabled={closed && !canReopen}
              onChange={(e) => onStatus(e.target.value as IssueStatus)}
              className="w-full pl-7 font-medium"
            >
              {ISSUE_STATUSES.map((s) => (
                <SearchSelectOption key={s} value={s} disabled={(s === 'Complete' && !canComplete && !closed) || (s === 'Cancelled' && !canCancel && !closed)}>
                  {s}
                </SearchSelectOption>
              ))}
            </SearchSelect>
          </div>
        </div>
        <div>
          <FieldLabel htmlFor="issue-priority">Priority</FieldLabel>
          <div className="relative">
            <span className={cn('pointer-events-none absolute top-1/2 left-3 z-10 size-2 -translate-y-1/2 rounded-full', PRIORITY_DOT[issue.priority])} />
            <SearchSelect id="issue-priority" value={issue.priority} onChange={(e) => patch({ priority: e.target.value as IssuePriority })} className="w-full pl-7 font-medium">
              {ISSUE_PRIORITIES.map((p) => (
                <SearchSelectOption key={p} value={p}>
                  {p}
                </SearchSelectOption>
              ))}
            </SearchSelect>
          </div>
        </div>
        <div>
          <FieldLabel htmlFor="issue-due">Due date</FieldLabel>
          <Input
            id="issue-due"
            type="date"
            value={issue.dueDate ?? ''}
            onChange={(e) => patch({ dueDate: e.target.value || null })}
            className={cn('h-9', pastDue > 0 && 'border-div-red/60 text-div-red')}
          />
        </div>
        <div>
          <FieldLabel htmlFor="issue-assignee">Assignee</FieldLabel>
          <SearchSelect id="issue-assignee" value={issue.assigneeId ?? ''} onChange={(e) => patch({ assigneeId: e.target.value || null })} className="w-full">
            <SearchSelectOption value="">Unassigned</SearchSelectOption>
            {current && <SearchSelectOption value={current.id}>{current.name}</SearchSelectOption>}
            {assigneeOptions(choices.team, choices.others)}
          </SearchSelect>
        </div>
      </div>

      {closed && !canReopen && <p className="mt-3 text-xs text-muted-foreground">Only the owner PM or an admin can reopen this issue.</p>}

      <CloseIssueDialog issueId={issue.id} label={label} status={closing} onOpenChange={(o) => !o && setClosing(null)} />
      <ReopenIssueDialog issueId={issue.id} label={label} open={!!reopening} initialStatus={reopening ?? 'In Progress'} onOpenChange={(o) => !o && setReopening(null)} />
      {canDelete && (
        <DeleteIssuesDialog
          issues={[{ id: issue.id, label, title: issue.title }]}
          open={deleting}
          onOpenChange={setDeleting}
          onDeleted={() => navigate(listPath)}
        />
      )}
    </section>
  )
}
