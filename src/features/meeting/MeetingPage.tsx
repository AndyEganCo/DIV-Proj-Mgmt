import { CalendarDays, Check, ChevronDown, FileSpreadsheet, Mail, MoreHorizontal, Printer } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { PastDueBadge, PriorityBadge, StatusBadge } from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import type { MeetingAgenda, MeetingGroup, MeetingItem } from '@/data/api'
import { daysPast, formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { DigestSheet } from './DigestSheet'
import { useExportTracker, useMeetingAgenda, useSetOnAgenda, useUpdateNextStep } from './hooks'
import { PrintAgenda } from './PrintAgenda'
import { MeetingViewSwitch } from '@/features/minutes/MeetingViewSwitch'
import { useCanEditProject } from '@/features/issue-form/hooks'
import { ViewOnlyNote } from '@/features/issues/ViewOnlyNote'
import { featureOn } from '@/app/features'
import { useProjectId } from '@/features/projects/ProjectRefRoute'

/** /projects/:projectId/meeting: one click prep for the weekly project call. */
export function MeetingPage() {
  const projectId = useProjectId() ?? ''
  const { data: agenda, isLoading } = useMeetingAgenda(projectId)
  const exporter = useExportTracker(projectId)
  const [digestOpen, setDigestOpen] = useState(false)
  // Staff off the team see the agenda; only the team and leads change next steps or flags
  const { data: canEdit = true } = useCanEditProject(projectId)
  const digest = featureOn('meetingDigest')

  if (isLoading) return <MeetingSkeleton />
  if (!agenda) return <p className="text-sm text-muted-foreground">Project not found.</p>

  const exportXlsx = async (scope: 'agenda' | 'all') => {
    try {
      const file = await exporter.mutateAsync(scope)
      toast.success(`Downloaded ${file.fileName}`, { description: `${file.rows.length} rows in the tracker layout` })
    } catch {
      toast.error('Could not build the Excel file. Try again.')
    }
  }

  return (
    <>
      <div className="space-y-6 print:hidden">
        <MeetingViewSwitch />
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <h2 className="font-display text-xl font-bold text-div-navy dark:text-white">
              Weekly meeting agenda
            </h2>
            <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
              <CalendarDays className="size-4" /> Prepared {formatDate(agenda.date, 'EEEE, MMM d')}. Past due comes first, then flagged items by
              activity area.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {digest && (
              <Button variant="outline" onClick={() => setDigestOpen(true)}>
                <Mail /> Team digest
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" disabled={exporter.isPending}>
                  {exporter.isPending ? <Spinner /> : <FileSpreadsheet />} Excel <ChevronDown className="opacity-60" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Same columns as the Excel tracker</DropdownMenuLabel>
                <DropdownMenuItem onClick={() => exportXlsx('agenda')}>
                  <FileSpreadsheet /> Agenda items ({agenda.stats.total})
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => exportXlsx('all')}>
                  <FileSpreadsheet /> Whole issue tracker
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button onClick={() => window.print()}>
              <Printer /> Print or save PDF
            </Button>
          </div>
        </div>

        {!canEdit && <ViewOnlyNote />}

        <Stats agenda={agenda} />

        {agenda.groups.length === 0 ? (
          <Empty className="rounded-3xl border border-dashed">
            <EmptyHeader>
              <EmptyTitle>Nothing to cover this week</EmptyTitle>
              <EmptyDescription>
                No open issues are past due or flagged for the agenda. Flag an issue from its page to bring it up here.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          agenda.groups.map((g) => <GroupCard key={g.area} group={g} canEdit={canEdit} />)
        )}
      </div>

      <PrintAgenda agenda={agenda} />
      {digest && <DigestSheet projectId={projectId} open={digestOpen} onOpenChange={setDigestOpen} />}
    </>
  )
}

function Stats({ agenda }: { agenda: MeetingAgenda }) {
  const { stats } = agenda
  const tiles: { label: string; value: number; note: string; tone?: 'red' | 'orange' }[] = [
    { label: 'To cover', value: stats.total, note: `${agenda.groups.length} activity ${agenda.groups.length === 1 ? 'area' : 'areas'}` },
    {
      label: 'Past due',
      value: stats.pastDue,
      note: stats.pastDue ? 'First on the agenda' : 'Nothing past due',
      tone: stats.pastDue ? 'red' : undefined,
    },
    { label: 'Due this week', value: stats.dueThisWeek, note: 'Next 7 days', tone: stats.dueThisWeek ? 'orange' : undefined },
    { label: 'High or critical', value: stats.highPriority, note: `${stats.onAgenda} flagged for the agenda` },
  ]
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
      {tiles.map((t) => (
        <Card key={t.label} className="gap-1 px-4 py-4 sm:px-6 sm:py-5">
          <div className="text-xs font-semibold text-muted-foreground sm:text-sm">{t.label}</div>
          <div
            className={cn(
              'font-display text-3xl font-bold tabular-nums text-div-navy sm:text-3xl dark:text-white',
              t.tone === 'red' && 'text-div-red dark:text-div-red',
              t.tone === 'orange' && 'text-[#a35a00] dark:text-div-orange',
            )}
          >
            {t.value}
          </div>
          <div className="text-xs text-muted-foreground">{t.note}</div>
        </Card>
      ))}
    </div>
  )
}

function GroupCard({ group, canEdit }: { group: MeetingGroup; canEdit: boolean }) {
  return (
    <Card className="gap-0 overflow-hidden py-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/40 px-4 py-3 sm:px-6">
        <h3 className="font-display text-base font-semibold">{group.area}</h3>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          {group.pastDue > 0 && <span className="font-semibold text-div-red">{group.pastDue} past due</span>}
          <span>
            {group.items.length} {group.items.length === 1 ? 'item' : 'items'}
          </span>
        </div>
      </div>
      <ul className="divide-y">
        {group.items.map((item) => (
          <ItemRow key={item.id} item={item} canEdit={canEdit} />
        ))}
      </ul>
    </Card>
  )
}

function dueLabel(item: MeetingItem) {
  if (!item.dueDate) return 'No due date'
  const d = daysPast(item.dueDate)
  if (d === 0) return 'Due today'
  return `Due ${formatDate(item.dueDate, 'MMM d')}`
}

function ItemRow({ item, canEdit }: { item: MeetingItem; canEdit: boolean }) {
  const late = (item.pastDueDays ?? 0) > 0
  const soon = !late && item.dueDate !== null && daysPast(item.dueDate) >= -7
  const setOnAgenda = useSetOnAgenda()
  return (
    <li
      className={cn(
        'relative grid gap-x-6 gap-y-3 px-4 py-4 sm:px-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]',
        late && 'shadow-[inset_3px_0_0_var(--div-red)]',
      )}
    >
      <div className="min-w-0 space-y-2">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <span className="mr-2 text-xs text-muted-foreground tabular-nums">{item.number}</span>
            <Link to={item.link} className="font-medium hover:text-link hover:underline">
              {item.title}
            </Link>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="-mt-1 -mr-2 size-8 shrink-0" aria-label={`More for ${item.number}`}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem asChild>
                <Link to={item.link}>Open issue</Link>
              </DropdownMenuItem>
              {canEdit && <DropdownMenuSeparator />}
              {canEdit && (
                <DropdownMenuItem
                onClick={async () => {
                  await setOnAgenda.mutateAsync({ id: item.id, onAgenda: !item.onAgenda })
                  toast.success(item.onAgenda ? `${item.number} taken off the agenda` : `${item.number} added to the agenda`, {
                    description: item.onAgenda && late ? 'It stays here while it is past due.' : undefined,
                  })
                }}
              >
                {item.onAgenda ? 'Take off the agenda' : 'Add to the agenda'}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {late && <PastDueBadge days={item.pastDueDays!} />}
          <PriorityBadge priority={item.priority} />
          <StatusBadge status={item.status} />
          <span className={cn('ml-1 tabular-nums text-muted-foreground', soon && 'font-semibold text-[#a35a00] dark:text-div-orange')}>
            {dueLabel(item)}
          </span>
          <span className="text-muted-foreground" aria-hidden>
            ·
          </span>
          <span className={cn('text-muted-foreground', !item.assigneeName && 'italic')}>{item.assigneeName || 'Unassigned'}</span>
          {item.system && (
            <>
              <span className="text-muted-foreground" aria-hidden>
                ·
              </span>
              <span className="text-muted-foreground">{item.system}</span>
            </>
          )}
        </div>
      </div>
      {canEdit ? (
        <NextStepEditor item={item} />
      ) : (
        <div className="min-w-0">
          <div className="mb-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Next step</div>
          <p className={cn('text-sm whitespace-pre-wrap', !item.nextStep && 'text-muted-foreground italic')}>{item.nextStep || 'No next step yet'}</p>
        </div>
      )}
    </li>
  )
}

/** Click to edit during the call. Enter saves, Shift+Enter adds a line, Escape cancels. */
function NextStepEditor({ item }: { item: MeetingItem }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(item.nextStep)
  const [justSaved, setJustSaved] = useState(false)
  const save = useUpdateNextStep()
  const ref = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (!justSaved) return
    const t = setTimeout(() => setJustSaved(false), 2000)
    return () => clearTimeout(t)
  }, [justSaved])

  const commit = async () => {
    const next = draft.trim()
    if (next === item.nextStep.trim()) return setEditing(false)
    try {
      await save.mutateAsync({ id: item.id, nextStep: next })
      setEditing(false)
      setJustSaved(true)
    } catch {
      toast.error(`Could not save the next step for ${item.number}`)
    }
  }

  if (!editing)
    return (
      <div className="min-w-0">
        <div className="mb-1 flex items-center gap-2 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
          Next step
          {justSaved && (
            <span className="inline-flex items-center gap-0.5 font-semibold tracking-normal text-[#00776f] normal-case dark:text-div-capri">
              <Check className="size-3" /> Saved
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => {
            setDraft(item.nextStep)
            setEditing(true)
            requestAnimationFrame(() => ref.current?.focus())
          }}
          aria-label={`Edit next step for ${item.number}`}
          className="w-full rounded-xl border border-transparent px-3 py-2 text-left text-sm whitespace-pre-wrap transition-colors -mx-3 -my-2 hover:border-border hover:bg-muted/50 focus-visible:border-ring focus-visible:outline-none"
        >
          {item.nextStep || <span className="text-muted-foreground italic">Add a next step</span>}
        </button>
      </div>
    )

  return (
    <div className="min-w-0 space-y-2">
      <div className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Next step</div>
      <Textarea
        ref={ref}
        value={draft}
        rows={2}
        autoFocus
        aria-label={`Next step for ${item.number}`}
        placeholder="What happens next, and who does it"
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            void commit()
          }
          if (e.key === 'Escape') {
            setDraft(item.nextStep)
            setEditing(false)
          }
        }}
        className="min-h-16 rounded-xl text-sm"
      />
      <div className="flex items-center justify-end gap-2">
        <span className="mr-auto hidden text-xs text-muted-foreground sm:inline">Enter to save, Esc to cancel</span>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setDraft(item.nextStep)
            setEditing(false)
          }}
        >
          Cancel
        </Button>
        <Button size="sm" variant="secondary" onClick={commit} disabled={save.isPending}>
          {save.isPending && <Spinner />} Save
        </Button>
      </div>
    </div>
  )
}

function MeetingSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-12 w-2/3 rounded-xl" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-28" />
        ))}
      </div>
      <Skeleton className="h-64" />
    </div>
  )
}
