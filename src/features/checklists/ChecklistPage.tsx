import { format, parseISO } from 'date-fns'
import { ArrowDown, ArrowLeft, Ban, Check, CircleAlert, ExternalLink, FolderOpen, MessageSquarePlus, PenLine, Plus, Trash2, TriangleAlert } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'
import { StatusBadge } from '@/components/StatusBadge'
import { UserAvatar } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOptGroup, NativeSelectOption } from '@/components/ui/native-select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import {
  checklistProgress,
  COMMISSIONING_RULES,
  getCurrentUserId,
  OTHER_SECTION,
  RESULT_LABEL,
  SIGNOFF_LABEL,
  SIGNOFF_ROLES,
  WHOLE_SITE,
  type AssigneeOption,
  type ChecklistDetail,
} from '@/data/api'
import type { ChecklistItem, ChecklistResult, ChecklistSignoffRole } from '@/data/types'
import { dpcFolderUrl } from '@/lib/dpcFolders'
import { cn } from '@/lib/utils'
import { PhotoInput } from '../issue-photos/PhotoInput'
import { useAddLine, useAssignees, useChecklist, useLogIssue, useRemoveLine, useSignOff, useUpdateLine } from './hooks'
import { CATEGORY_ICON, ChecklistStatusBadge, ProgressBar, progressNote } from './parts'

const RESULTS: { value: ChecklistResult; icon: typeof Check; on: string }[] = [
  { value: 'pass', icon: Check, on: 'border-div-capri bg-div-capri text-div-navy' },
  { value: 'fail', icon: TriangleAlert, on: 'border-div-red bg-div-red text-white' },
  { value: 'na', icon: Ban, on: 'border-foreground/60 bg-foreground/75 text-background' },
]

type View = 'all' | 'open' | 'mine'

const when = (iso: string) => format(parseISO(iso), 'MMM d, h:mm a')

function scrollToLine(id: string) {
  const el = document.getElementById(`line-${id}`)
  el?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
  el?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true })
}

export function ChecklistPage() {
  const { projectId = '', checklistId = '' } = useParams()
  const { data, isLoading } = useChecklist(checklistId)
  const { data: assignees = [] } = useAssignees(projectId)
  const { hash } = useLocation()
  const [view, setView] = useState<View>('all')
  const ready = !!data

  useEffect(() => {
    if (ready && hash.startsWith('#line-')) scrollToLine(hash.slice(6))
  }, [ready, hash])

  if (isLoading)
    return (
      <div className="space-y-4" aria-busy="true">
        <Skeleton className="h-40 rounded-3xl" />
        <Skeleton className="h-96 rounded-3xl" />
      </div>
    )
  if (!data) return <p className="text-sm text-muted-foreground">Checklist not found.</p>

  const c = data.checklist
  const me = getCurrentUserId()
  // Recompute from the cache so an optimistic tap moves the bar at once
  const progress = checklistProgress(c.items)
  const mineCount = c.items.filter((i) => i.assignee?.userId === me).length
  const visible = (i: ChecklistItem) => view === 'all' || (view === 'open' ? !i.result : i.assignee?.userId === me)
  const sectionIds = [...new Set(c.items.map((i) => i.sectionId))].filter((id) => id !== OTHER_SECTION.id)
  const sections = [...sectionIds, OTHER_SECTION.id].map((id) => {
    const all = c.items.filter((i) => i.sectionId === id)
    return { id, title: all[0]?.sectionTitle ?? OTHER_SECTION.title, all, items: all.filter(visible) }
  })
  const nextOpen = c.items.find((i) => !i.result)
  const Icon = CATEGORY_ICON[c.category]
  const place = [data.location?.room, c.scope].filter(Boolean).join(', ')

  return (
    <div className="mx-auto max-w-3xl space-y-4 pb-10">
      <Link to={`/projects/${projectId}/checklists`} className="inline-flex items-center gap-1 text-sm font-semibold text-link hover:underline">
        <ArrowLeft className="size-4" aria-hidden /> All checklists
      </Link>

      <Card className="gap-4 rounded-3xl px-5 py-5 sm:px-6">
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-div-blue/10 text-div-blue-deep dark:text-div-blue">
            <Icon className="size-5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-xl leading-tight font-bold text-div-navy dark:text-white">{c.name}</h2>
            <div className="text-sm text-muted-foreground">
              {place || WHOLE_SITE}
              {data.location?.building && ` · ${data.location.building}`}
            </div>
          </div>
          <ChecklistStatusBadge status={data.status} className="shrink-0" />
        </div>
        {data.template && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <a
              href={dpcFolderUrl(data.project.sharePointUrl, data.template.dpcFolder)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 hover:text-link hover:underline"
            >
              <FolderOpen className="size-3.5" aria-hidden /> Config files go in DPC folder {data.template.dpcFolder}
            </a>
            <a
              href={`https://diversified.sharepoint.example/sites/${data.template.sharePointPath}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 hover:text-link hover:underline"
            >
              From the DPC commissioning template <ExternalLink className="size-3" aria-hidden />
            </a>
          </div>
        )}
        <details className="group rounded-2xl bg-muted/50 px-4 py-2.5 text-sm">
          <summary className="cursor-pointer text-sm font-semibold marker:text-muted-foreground">Commissioning rules</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
            {COMMISSIONING_RULES.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </details>
      </Card>

      {/* Sticky so the bar and the jump button stay under the thumb while scrolling */}
      <div className="sticky top-0 z-10 -mx-4 border-b bg-background/90 px-4 py-2.5 sm:mx-0 sm:rounded-2xl sm:border sm:px-4">
        <div className="flex items-center gap-3">
          <span className="w-12 font-display text-xl font-bold tabular-nums text-div-navy dark:text-white" data-testid="checklist-percent">
            {progress.percent}%
          </span>
          <div className="min-w-0 flex-1">
            <ProgressBar progress={progress} />
            <div className="mt-1 truncate text-xs text-muted-foreground">{progressNote(progress)}</div>
          </div>
          {nextOpen ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                if (!visible(nextOpen)) setView('all')
                requestAnimationFrame(() => scrollToLine(nextOpen.id))
              }}
            >
              <ArrowDown /> Next open
            </Button>
          ) : (
            <Button variant="secondary" size="sm" onClick={() => document.getElementById('signoff')?.scrollIntoView?.({ behavior: 'smooth' })}>
              <PenLine /> Sign off
            </Button>
          )}
        </div>
        <div role="radiogroup" aria-label="Show tasks" className="mt-2 flex gap-1.5">
          {(
            [
              ['all', `All ${c.items.length}`],
              ['open', `Open ${progress.open}`],
              ['mine', `Assigned to me ${mineCount}`],
            ] as [View, string][]
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={view === v}
              onClick={() => setView(v)}
              className={cn(
                'rounded-full px-3 py-1 text-xs font-semibold transition',
                view === v ? 'bg-div-navy text-white dark:bg-white dark:text-div-navy' : 'bg-muted text-muted-foreground hover:text-foreground',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {sections.map((s) => {
        const sp = checklistProgress(s.all)
        if (view !== 'all' && s.items.length === 0) return null
        return (
          <Card key={s.id} className="gap-0 rounded-3xl px-4 py-4 sm:px-6" aria-labelledby={`sec-${s.id}`}>
            <div className="flex items-baseline justify-between gap-2 pb-1">
              <h3 id={`sec-${s.id}`} className="font-display text-base font-bold">
                {s.title}
              </h3>
              {s.all.length > 0 && (
                <span className="text-xs text-muted-foreground">
                  {sp.checked} of {sp.total}
                </span>
              )}
            </div>
            {s.id === OTHER_SECTION.id && s.all.length === 0 && <p className="py-2 text-sm text-muted-foreground">Tasks added on site go here, like extra rows in the workbook.</p>}
            <ol className="divide-y">
              {s.items.map((item) => (
                <LineRow key={item.id} item={item} number={c.items.indexOf(item) + 1} data={data} assignees={assignees} />
              ))}
            </ol>
            {view === 'all' && <AddTask checklistId={c.id} sectionId={s.id} />}
          </Card>
        )
      })}

      <Signoffs data={data} />
    </div>
  )
}

function AddTask({ checklistId, sectionId }: { checklistId: string; sectionId: string }) {
  const add = useAddLine(checklistId)
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  if (!open)
    return (
      <Button variant="ghost" size="sm" className="mt-1 self-start text-muted-foreground" onClick={() => setOpen(true)}>
        <Plus /> Add a task
      </Button>
    )
  return (
    <form
      className="mt-2 flex gap-2"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!text.trim()) return
        await add.mutateAsync({ text, sectionId })
        setText('')
        setOpen(false)
      }}
    >
      <Input autoFocus aria-label="New task" value={text} onChange={(e) => setText(e.target.value)} placeholder="Describe the task" className="h-10 text-base md:text-sm" />
      <Button type="submit" variant="secondary" className="h-10" disabled={!text.trim() || add.isPending}>
        Add
      </Button>
      <Button type="button" variant="ghost" className="h-10" onClick={() => setOpen(false)}>
        Cancel
      </Button>
    </form>
  )
}

function AssigneeSelect({ item, number, assignees, onChange }: { item: ChecklistItem; number: number; assignees: AssigneeOption[]; onChange: (a: AssigneeOption | null) => void }) {
  const team = assignees.filter((a) => a.userId)
  const outside = assignees.filter((a) => !a.userId)
  const current = item.assignee?.name ?? ''
  // Keep a name that is no longer on the list, so it is never silently dropped
  const missing = current && !assignees.some((a) => a.name === current)
  return (
    <NativeSelect
      size="sm"
      aria-label={`Assigned to, task ${number}`}
      value={current}
      onChange={(e) => onChange(assignees.find((a) => a.name === e.target.value) ?? null)}
      className="h-8 max-w-52 rounded-full text-xs"
    >
      <NativeSelectOption value="">Not assigned</NativeSelectOption>
      {missing && <NativeSelectOption value={current}>{current}</NativeSelectOption>}
      <NativeSelectOptGroup label="Project team">
        {team.map((a) => (
          <NativeSelectOption key={a.name} value={a.name}>
            {a.name}, {a.detail}
          </NativeSelectOption>
        ))}
      </NativeSelectOptGroup>
      <NativeSelectOptGroup label="Client and partners">
        {outside.map((a) => (
          <NativeSelectOption key={a.name} value={a.name}>
            {a.name}
          </NativeSelectOption>
        ))}
      </NativeSelectOptGroup>
    </NativeSelect>
  )
}

function LineRow({ item, number, data, assignees }: { item: ChecklistItem; number: number; data: ChecklistDetail; assignees: AssigneeOption[] }) {
  const c = data.checklist
  const update = useUpdateLine(c.id)
  const logIssue = useLogIssue(c.id)
  const remove = useRemoveLine(c.id)
  const navigate = useNavigate()
  const [expanded, setExpanded] = useState(false)
  const [note, setNote] = useState(item.note)
  // Pick up a note saved elsewhere (another tab or persona) without an effect
  const [seenNote, setSeenNote] = useState(item.note)
  if (seenNote !== item.note) {
    setSeenNote(item.note)
    setNote(item.note)
  }

  const issue = item.issueId ? data.issues[item.issueId] : null
  const showDetails = expanded || item.result === 'fail' || !!item.note || !!item.photo
  const by = item.updatedById ? data.users[item.updatedById] : null

  const setResult = (r: ChecklistResult) => update.mutate({ itemId: item.id, patch: { result: item.result === r ? null : r } })
  const saveNote = () => {
    if (note.trim() !== item.note) update.mutate({ itemId: item.id, patch: { note: note.trim() } })
  }

  async function onLogIssue() {
    if (note.trim() !== item.note) await update.mutateAsync({ itemId: item.id, patch: { note: note.trim() } })
    const created = await logIssue.mutateAsync(item.id)
    toast.success(`Added to the punch list: ${created.title}`, {
      action: { label: 'Open', onClick: () => navigate(`/projects/${c.projectId}/issues/${created.id}`) },
    })
  }

  return (
    <li id={`line-${item.id}`} className="scroll-mt-32 py-4">
      <div className="flex gap-3">
        <span
          className={cn(
            'mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums',
            item.result === 'pass' && 'bg-div-capri/15 text-[#00776f] dark:text-div-capri',
            item.result === 'fail' && 'bg-div-red/15 text-div-red',
            item.result === 'na' && 'bg-muted text-muted-foreground',
            !item.result && 'border text-muted-foreground',
          )}
          aria-hidden
        >
          {number}
        </span>
        <div className="min-w-0 flex-1">
          <p className={cn('text-sm font-medium', item.result === 'na' && 'text-muted-foreground')}>
            {item.text}
            {item.custom && <span className="ml-2 rounded-full bg-muted px-2 py-0.5 align-middle text-[10px] font-semibold text-muted-foreground">Added on site</span>}
          </p>
          {item.hint && <p className="mt-0.5 text-xs text-muted-foreground">{item.hint}</p>}
        </div>
        {item.custom && !item.issueId && (
          <Button variant="ghost" size="icon-sm" aria-label={`Remove task ${number}`} className="-mt-1 shrink-0 text-muted-foreground" onClick={() => remove.mutate(item.id)}>
            <Trash2 />
          </Button>
        )}
      </div>

      <div role="group" aria-label={`Result for task ${number}`} className="mt-3 grid grid-cols-3 gap-2 sm:pl-9">
        {RESULTS.map((r) => {
          const on = item.result === r.value
          return (
            <button
              key={r.value}
              type="button"
              aria-pressed={on}
              onClick={() => setResult(r.value)}
              className={cn(
                'flex h-11 items-center justify-center gap-1.5 rounded-full border text-sm font-semibold transition active:scale-[0.97]',
                'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                on ? r.on : 'bg-background text-foreground hover:bg-muted dark:bg-input/30',
              )}
            >
              <r.icon className="size-4" aria-hidden /> {RESULT_LABEL[r.value]}
            </button>
          )
        })}
      </div>

      <div className="mt-2 space-y-2 sm:pl-9">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <AssigneeSelect item={item} number={number} assignees={assignees} onChange={(a) => update.mutate({ itemId: item.id, patch: { assignee: a ? { userId: a.userId, name: a.name } : null } })} />
          {!showDetails && (
            <Button variant="ghost" size="xs" className="text-muted-foreground" onClick={() => setExpanded(true)}>
              <MessageSquarePlus /> Note or photo
            </Button>
          )}
          {by && item.updatedAt && item.result && <span className="text-[11px] text-muted-foreground">{`${by.name}, ${when(item.updatedAt)}`}</span>}
        </div>

        {showDetails && (
          <div className="space-y-3">
            <Textarea
              aria-label={`Note for task ${number}`}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              onBlur={saveNote}
              placeholder={item.result === 'fail' ? 'What is wrong and where. This goes on the punch list item.' : 'Versions, readings, serials or anything worth keeping'}
              rows={2}
              className="min-h-16 text-base md:text-sm"
            />
            {item.photo ? (
              <div className="flex items-center gap-3">
                <a href={item.photo.url} target="_blank" rel="noreferrer" className="block shrink-0">
                  <img src={item.photo.url} alt={item.photo.name} className="size-16 rounded-xl object-cover ring-1 ring-border" />
                </a>
                <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{item.photo.name}</span>
                <Button variant="ghost" size="sm" onClick={() => update.mutate({ itemId: item.id, patch: { photo: null } })} aria-label="Remove photo">
                  <Trash2 /> Remove
                </Button>
              </div>
            ) : (
              <PhotoInput size="sm" onPhotos={(photos) => update.mutate({ itemId: item.id, patch: { photo: { name: photos[0].name, url: photos[0].url } } })} />
            )}
          </div>
        )}

        {item.result === 'fail' &&
          (issue ? (
            <Link
              to={`/projects/${c.projectId}/issues/${issue.id}`}
              className="flex items-center gap-2 rounded-2xl border border-div-red/30 bg-div-red/5 px-3 py-2.5 text-sm hover:bg-div-red/10"
            >
              <CircleAlert className="size-4 shrink-0 text-div-red" aria-hidden />
              <span className="font-mono text-xs font-semibold text-muted-foreground">{issue.number}</span>
              <span className="min-w-0 flex-1 truncate font-medium">{issue.title}</span>
              <StatusBadge status={issue.status} />
            </Link>
          ) : (
            <Button
              variant="outline"
              className="h-11 w-full border-div-red/40 text-div-red hover:bg-div-red/10 hover:text-div-red sm:w-auto"
              onClick={() => void onLogIssue()}
              disabled={logIssue.isPending}
            >
              <Plus /> Add to punch list
            </Button>
          ))}
      </div>
    </li>
  )
}

function Signoffs({ data }: { data: ChecklistDetail }) {
  const sign = useSignOff(data.checklist.id)
  const signed = (r: ChecklistSignoffRole) => data.checklist.signoffs.find((s) => s.role === r)
  return (
    <Card id="signoff" className="scroll-mt-20 gap-4 rounded-3xl px-5 py-5 sm:px-6" aria-labelledby="signoff-title">
      <div>
        <h3 id="signoff-title" className="font-display text-base font-bold">
          Sign off
        </h3>
        <p className="text-xs text-muted-foreground">Install lead, then DE, then PM. Changing a result or adding a task clears the signatures.</p>
      </div>
      <ol className="grid gap-3 sm:grid-cols-3">
        {SIGNOFF_ROLES.map((role) => {
          const s = signed(role)
          const user = s ? data.users[s.userId] : null
          const rule = data.signoffRules[role]
          return (
            <li
              key={role}
              className={cn('flex flex-col gap-2 rounded-2xl border p-3.5', s ? 'border-div-capri/40 bg-div-capri/5' : 'border-dashed')}
              aria-label={SIGNOFF_LABEL[role]}
            >
              <div className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">{SIGNOFF_LABEL[role]}</div>
              {s ? (
                <div className="flex items-center gap-2.5">
                  <UserAvatar user={user} className="size-8" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1 truncate text-sm font-semibold">
                      <Check className="size-3.5 shrink-0 text-div-capri" aria-hidden /> {user?.name ?? 'Someone'}
                    </div>
                    <div className="text-xs text-muted-foreground">{when(s.at)}</div>
                  </div>
                </div>
              ) : rule.ok ? (
                <Button className="h-11 w-full" onClick={() => sign.mutate(role, { onSuccess: () => toast.success(`Signed as ${SIGNOFF_LABEL[role].toLowerCase()}`) })} disabled={sign.isPending}>
                  <PenLine /> Sign as {SIGNOFF_LABEL[role].toLowerCase()}
                </Button>
              ) : (
                <p className="text-sm text-muted-foreground">{rule.reason}</p>
              )}
            </li>
          )
        })}
      </ol>
    </Card>
  )
}
