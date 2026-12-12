import { format, parseISO } from 'date-fns'
import { ArrowDown, ArrowLeft, Ban, Check, CircleAlert, ExternalLink, MessageSquarePlus, PenLine, Plus, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'
import { StatusBadge } from '@/components/StatusBadge'
import { UserAvatar } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { checklistProgress, SIGNOFF_LABEL, SIGNOFF_ROLES, type ChecklistDetail } from '@/data/api'
import type { ChecklistItem, ChecklistResult, ChecklistSignoffRole } from '@/data/types'
import { cn } from '@/lib/utils'
import { PhotoInput } from '../issue-photos/PhotoInput'
import { useChecklist, useLogIssue, useSignOff, useUpdateLine } from './hooks'
import { CATEGORY_ICON, ChecklistStatusBadge, ProgressBar, progressNote } from './parts'

const RESULTS: { value: ChecklistResult; label: string; icon: typeof Check; on: string }[] = [
  { value: 'pass', label: 'Pass', icon: Check, on: 'border-div-capri bg-div-capri text-div-navy' },
  { value: 'fail', label: 'Fail', icon: X, on: 'border-div-red bg-div-red text-white' },
  { value: 'na', label: 'N/A', icon: Ban, on: 'border-foreground/60 bg-foreground/75 text-background' },
]

const when = (iso: string) => format(parseISO(iso), 'MMM d, h:mm a')

function scrollToLine(id: string) {
  const el = document.getElementById(`line-${id}`)
  el?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
  el?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true })
}

export function ChecklistPage() {
  const { projectId, checklistId = '' } = useParams()
  const { data, isLoading } = useChecklist(checklistId)
  const { hash } = useLocation()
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
  // Recompute from the cache so an optimistic tap moves the bar at once
  const progress = checklistProgress(c.items)
  const sections = [...new Set(c.items.map((i) => i.sectionId))].map((id) => {
    const items = c.items.filter((i) => i.sectionId === id)
    return { id, title: items[0].sectionTitle, items }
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
              {place || 'No room'}
              {data.location?.building && ` · ${data.location.building}`}
            </div>
          </div>
          <ChecklistStatusBadge status={data.status} className="shrink-0" />
        </div>
        {data.template && (
          <a
            href={`https://diversified.sharepoint.example/sites/${data.template.sharePointPath}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 self-start text-xs text-muted-foreground hover:text-link hover:underline"
          >
            Template from {data.template.sharePointPath.replace(/\.xlsx$/, '')} <ExternalLink className="size-3" aria-hidden />
          </a>
        )}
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
            <Button variant="secondary" size="sm" onClick={() => scrollToLine(nextOpen.id)}>
              <ArrowDown /> Next open
            </Button>
          ) : (
            <Button variant="secondary" size="sm" onClick={() => document.getElementById('signoff')?.scrollIntoView?.({ behavior: 'smooth' })}>
              <PenLine /> Sign off
            </Button>
          )}
        </div>
      </div>

      {sections.map((s) => {
        const sp = checklistProgress(s.items)
        return (
          <Card key={s.id} className="gap-0 rounded-3xl px-4 py-4 sm:px-6" aria-labelledby={`sec-${s.id}`}>
            <div className="flex items-baseline justify-between gap-2 pb-1">
              <h3 id={`sec-${s.id}`} className="font-display text-base font-bold">
                {s.title}
              </h3>
              <span className="text-xs text-muted-foreground">
                {sp.checked} of {sp.total}
              </span>
            </div>
            <ol className="divide-y">
              {s.items.map((item) => (
                <LineRow key={item.id} item={item} number={c.items.indexOf(item) + 1} data={data} />
              ))}
            </ol>
          </Card>
        )
      })}

      <Signoffs data={data} />
    </div>
  )
}

function LineRow({ item, number, data }: { item: ChecklistItem; number: number; data: ChecklistDetail }) {
  const c = data.checklist
  const update = useUpdateLine(c.id)
  const logIssue = useLogIssue(c.id)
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
    toast.success(`Issue logged: ${created.title}`, {
      action: { label: 'Open', onClick: () => navigate(`/projects/${c.projectId}/issues/${created.id}`) },
    })
  }

  return (
    <li id={`line-${item.id}`} className="scroll-mt-24 py-4">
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
          <p className={cn('text-sm font-medium', item.result === 'na' && 'text-muted-foreground')}>{item.text}</p>
          {item.hint && <p className="mt-0.5 text-xs text-muted-foreground">{item.hint}</p>}
        </div>
      </div>

      <div role="group" aria-label={`Result for line ${number}`} className="mt-3 grid grid-cols-3 gap-2 sm:pl-9">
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
              <r.icon className="size-4" aria-hidden /> {r.label}
            </button>
          )
        })}
      </div>

      <div className="mt-2 sm:pl-9">
        {showDetails ? (
          <div className="mt-1 space-y-3">
            <Textarea
              aria-label={`Note for line ${number}`}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              onBlur={saveNote}
              placeholder={item.result === 'fail' ? 'What failed and where. This goes on the issue.' : 'Readings, serials or anything worth keeping'}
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
        ) : (
          <Button variant="ghost" size="xs" className="text-muted-foreground" onClick={() => setExpanded(true)}>
            <MessageSquarePlus /> Note or photo
          </Button>
        )}

        {item.result === 'fail' &&
          (issue ? (
            <Link
              to={`/projects/${c.projectId}/issues/${issue.id}`}
              className="mt-3 flex items-center gap-2 rounded-2xl border border-div-red/30 bg-div-red/5 px-3 py-2.5 text-sm hover:bg-div-red/10"
            >
              <CircleAlert className="size-4 shrink-0 text-div-red" aria-hidden />
              <span className="font-mono text-xs font-semibold text-muted-foreground">{issue.number}</span>
              <span className="min-w-0 flex-1 truncate font-medium">{issue.title}</span>
              <StatusBadge status={issue.status} />
            </Link>
          ) : (
            <Button
              variant="outline"
              className="mt-3 h-11 w-full border-div-red/40 text-div-red hover:bg-div-red/10 hover:text-div-red sm:w-auto"
              onClick={() => void onLogIssue()}
              disabled={logIssue.isPending}
            >
              <Plus /> Log issue from this line
            </Button>
          ))}

        {by && item.updatedAt && item.result && <p className="mt-2 text-[11px] text-muted-foreground">{`${by.name}, ${when(item.updatedAt)}`}</p>}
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
        <p className="text-xs text-muted-foreground">Install lead, then DE, then PM. Changing any result clears the signatures.</p>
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
