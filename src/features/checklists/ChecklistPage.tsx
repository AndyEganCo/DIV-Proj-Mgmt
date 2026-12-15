import { format, parseISO } from 'date-fns'
import {
  closestCenter,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  pointerWithin,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
} from '@dnd-kit/core'
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRightLeft,
  Ban,
  Camera,
  Check,
  ChevronRight,
  CircleAlert,
  ExternalLink,
  FolderOpen,
  GripVertical,
  ListChecks,
  Minus,
  MoreVertical,
  MoveDown,
  MoveUp,
  PenLine,
  Plus,
  StickyNote,
  Trash2,
  TriangleAlert,
  UserRound,
  X,
} from 'lucide-react'
import { useEffect, useState, type KeyboardEvent } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'
import { StatusBadge } from '@/components/StatusBadge'
import { initials, UserAvatar } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { SearchSelect, SearchSelectGroup, SearchSelectOption } from '@/components/SearchSelect'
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
import { featureOn } from '@/app/features'
import { dpcFolderUrl } from '@/lib/dpcFolders'
import { cn, joinParts } from '@/lib/utils'
import { PhotoInput } from '../issue-photos/PhotoInput'
import { ViewOnlyNote } from '../issues/ViewOnlyNote'
import { useAddLine, useAssignees, useChecklist, useDeleteChecklist, useLogIssue, useMarkSectionDone, useMoveLine, useRemoveLine, useSignOff, useUpdateLine } from './hooks'
import { AssigneeChip, CATEGORY_ICON, ChecklistStatusBadge, ProgressBar, progressNote } from './parts'
import { useProjectId } from '@/features/projects/ProjectRefRoute'
import { projectRefOf } from '@/lib/projectRef'

const RESULTS: { value: ChecklistResult; icon: typeof Check; on: string }[] = [
  { value: 'pass', icon: Check, on: 'bg-div-capri text-div-navy' },
  { value: 'fail', icon: TriangleAlert, on: 'bg-div-red text-white' },
  { value: 'na', icon: Ban, on: 'bg-foreground/75 text-background' },
]

type View = 'all' | 'open' | 'mine'

interface Section {
  id: string
  title: string
  all: ChecklistItem[]
  items: ChecklistItem[]
}

/** A group a task can move to */
interface Group {
  id: string
  title: string
}

const SECTION_DROP = 'sec:'

/** Over a task first, so a drop lands between tasks; else over a group, so it lands at its end. */
const collision: CollisionDetection = (args) => {
  const hits = pointerWithin(args)
  const onTask = hits.find((h) => !String(h.id).startsWith(SECTION_DROP))
  if (onTask) return [onTask]
  if (hits.length) return hits
  return closestCenter(args)
}


const when = (iso: string) => format(parseISO(iso), 'MMM d, h:mm a')
const shortDate = (iso: string) => format(parseISO(iso), 'MMM d')

function toggleFor(id: string) {
  return document.querySelector<HTMLButtonElement>(`[data-toggle="${id}"]`)
}

function focusLine(id: string, scroll: 'nearest' | 'center' | false = 'nearest') {
  const el = toggleFor(id)
  el?.focus({ preventScroll: true })
  if (scroll) el?.closest('li')?.scrollIntoView?.({ behavior: 'smooth', block: scroll })
}

/** Keys only count when nobody is typing in a field. */
function isTyping(t: EventTarget | null) {
  const el = t as HTMLElement | null
  return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))
}

export function ChecklistPage() {
  const { checklistId = '' } = useParams()
  const projectId = useProjectId() ?? ''
  const { data, isLoading } = useChecklist(checklistId)
  const { data: assignees = [] } = useAssignees(projectId)
  const update = useUpdateLine(checklistId)
  const markSection = useMarkSectionDone(checklistId)
  const move = useMoveLine(checklistId)
  const [dragging, setDragging] = useState<string | null>(null)
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const { hash } = useLocation()
  const [view, setView] = useState<View>('all')
  const [expandedId, setExpandedId] = useState<string | null>(null)
  // Sections start collapsed once complete; a tap on the header overrides that
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const ready = !!data

  useEffect(() => {
    if (ready && hash.startsWith('#line-')) focusLine(hash.slice(6), 'center')
  }, [ready, hash])

  useEffect(() => {
    // With nothing focused, j or k lands on the first task; the page handles the rest
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.key === 'j' || e.key === 'k') && (document.activeElement === document.body || !document.activeElement)) {
        e.preventDefault()
        focusLine(document.querySelector<HTMLElement>('[data-toggle]')?.dataset.toggle ?? '')
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  if (isLoading)
    return (
      <div className="space-y-4" aria-busy="true">
        <Skeleton className="h-32 rounded-xl" />
        <Skeleton className="h-96 rounded-xl" />
      </div>
    )
  if (!data) return <p className="text-sm text-muted-foreground">Checklist not found.</p>

  const c = data.checklist
  const me = getCurrentUserId()
  // Recompute from the cache so an optimistic tap moves the bar at once
  const progress = checklistProgress(c.items)
  const mineCount = c.items.filter((i) => i.assignee?.userId === me).length
  // Problems stay in the open view until they are on the punch list
  const visible = (i: ChecklistItem) => {
    if (view === 'open') return !i.result || (i.result === 'fail' && !i.issueId)
    if (view === 'mine') return i.assignee?.userId === me
    return true
  }
  const sectionIds = [...new Set(c.items.map((i) => i.sectionId))].filter((id) => id !== OTHER_SECTION.id)
  const sections: Section[] = [...sectionIds, OTHER_SECTION.id].map((id) => {
    const all = c.items.filter((i) => i.sectionId === id)
    return { id, title: all[0]?.sectionTitle ?? OTHER_SECTION.title, all, items: all.filter(visible) }
  })
  const ordered = sections.flatMap((s) => s.all)
  const number = (item: ChecklistItem) => c.items.indexOf(item) + 1
  const isCollapsed = (s: Section) => collapsed[s.id] ?? (s.all.length > 0 && s.all.every((i) => i.result))
  const nextOpen = ordered.find((i) => !i.result)
  const Icon = CATEGORY_ICON[c.category]
  const place = [data.location?.room, c.scope].filter(Boolean).join(', ')
  const allChecked = progress.total > 0 && progress.open === 0
  const readOnly = !data.canEdit
  const groups: Group[] = sections.map((x) => ({ id: x.id, title: x.title }))
  // Dragging works on the full list, where every task is on screen
  const canDrag = !readOnly && view === 'all'

  function moveTo(item: ChecklistItem, sectionId: string, index: number) {
    if (item.sectionId === sectionId && sections.find((x) => x.id === sectionId)?.all.indexOf(item) === index) return
    move.mutate({ itemId: item.id, to: { sectionId, index } })
    if (item.sectionId !== sectionId) setCollapsed((m) => ({ ...m, [sectionId]: false }))
  }

  function onDragEnd(e: DragEndEvent) {
    setDragging(null)
    const item = c.items.find((i) => i.id === e.active.id)
    const overId = e.over ? String(e.over.id) : null
    if (!item || !overId || overId === item.id) return
    if (overId.startsWith(SECTION_DROP)) {
      const sectionId = overId.slice(SECTION_DROP.length)
      const rest = c.items.filter((i) => i.sectionId === sectionId && i.id !== item.id)
      moveTo(item, sectionId, rest.length)
      return
    }
    const over = c.items.find((i) => i.id === overId)
    if (!over) return
    const target = c.items.filter((i) => i.sectionId === over.sectionId)
    moveTo(item, over.sectionId, target.indexOf(over))
  }
  const draggingItem = dragging ? c.items.find((i) => i.id === dragging) : null

  function reveal(item: ChecklistItem, scroll: 'nearest' | 'center' | false) {
    if (!visible(item)) setView('all')
    setCollapsed((m) => ({ ...m, [item.sectionId]: false }))
    requestAnimationFrame(() => focusLine(item.id, scroll))
  }

  function setResult(item: ChecklistItem, result: ChecklistResult | null, advance: 'nearest' | false | 'none' = false) {
    if (readOnly || item.result === result) return
    update.mutate({ itemId: item.id, patch: { result } })
    if (result === 'fail') {
      setExpandedId(item.id)
      return
    }
    if (!result || item.result) return
    // Finished the last open task in a section: say so, fold it away and move on
    const section = sections.find((s) => s.id === item.sectionId)
    const sectionDone = !!section && section.all.every((i) => i.id === item.id || i.result)
    if (sectionDone && section) {
      setCollapsed((m) => ({ ...m, [section.id]: true }))
      const left = ordered.filter((i) => !i.result && i.id !== item.id).length
      toast.success(`${section.title} complete`, { description: left ? `${left} ${left === 1 ? 'task' : 'tasks'} left in this checklist` : 'Every task is checked' })
    }
    if (expandedId === item.id) setExpandedId(null)
    if (advance === 'none') return
    const from = ordered.indexOf(item)
    const next = [...ordered.slice(from + 1), ...ordered.slice(0, from)].find((i) => !i.result)
    if (next) reveal(next, advance)
  }

  function markRest(s: Section) {
    const open = s.all.filter((i) => !i.result).length
    markSection.mutate(s.id, {
      onSuccess: () => {
        setCollapsed((m) => ({ ...m, [s.id]: true }))
        toast.success(`${s.title} complete`, { description: `Marked ${open} open ${open === 1 ? 'task' : 'tasks'} done` })
      },
    })
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return
    const toggles = [...document.querySelectorAll<HTMLButtonElement>('[data-toggle]')]
    const at = toggles.findIndex((t) => t === document.activeElement)
    const item = at >= 0 ? c.items.find((i) => i.id === toggles[at].dataset.toggle) : undefined
    const move = (to: number) => {
      const t = toggles[Math.max(0, Math.min(toggles.length - 1, to))]
      if (!t) return
      t.focus({ preventScroll: true })
      t.closest('li')?.scrollIntoView?.({ block: 'nearest' })
    }
    switch (e.key) {
      case 'j':
      case 'ArrowDown':
        if (e.key === 'ArrowDown' && at < 0) return
        e.preventDefault()
        move(at < 0 ? 0 : at + 1)
        break
      case 'k':
      case 'ArrowUp':
        if (e.key === 'ArrowUp' && at < 0) return
        e.preventDefault()
        move(at < 0 ? 0 : at - 1)
        break
      case 'x':
        if (item) setResult(item, item.result ? null : 'pass', 'nearest')
        break
      case 'p':
        if (item) setResult(item, item.result === 'fail' ? null : 'fail')
        break
      case 'n':
        if (item) setResult(item, item.result === 'na' ? null : 'na', 'nearest')
        break
      case 'Escape':
        if (expandedId) {
          const id = expandedId
          setExpandedId(null)
          requestAnimationFrame(() => focusLine(id, false))
        }
        break
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-3 pb-10" onKeyDown={onKeyDown}>
      <Link to={`/projects/${projectRefOf(projectId)}/checklists`} className="inline-flex items-center gap-1 text-sm font-semibold text-link hover:underline">
        <ArrowLeft className="size-4" aria-hidden /> All checklists
      </Link>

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
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {data.template && featureOn('documents') && (
          <>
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
          </>
        )}
        <details className="group w-full text-xs">
          <summary className="cursor-pointer font-semibold marker:text-muted-foreground">Commissioning rules</summary>
          <ul className="mt-1.5 list-disc space-y-1 pl-5">
            {COMMISSIONING_RULES.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </details>
      </div>

      {readOnly && <ViewOnlyNote />}

      {/* Sticky so the bar and the jump button stay under the thumb while scrolling */}
      <div className="sticky top-0 z-10 -mx-4 border-b bg-background px-4 py-2 sm:mx-0 sm:rounded-xl sm:border sm:px-3">
        <div className="flex items-center gap-3">
          <span className="w-12 font-display text-lg font-bold tabular-nums text-div-navy dark:text-white" data-testid="checklist-percent">
            {progress.percent}%
          </span>
          <div className="min-w-0 flex-1">
            <ProgressBar progress={progress} />
            <div className="mt-1 truncate text-xs text-muted-foreground">{progressNote(progress)}</div>
          </div>
          {nextOpen ? (
            <Button variant="secondary" size="sm" onClick={() => reveal(nextOpen, 'center')}>
              <ArrowDown /> Next open
            </Button>
          ) : (
            <Button variant="secondary" size="sm" onClick={() => document.getElementById('signoff')?.scrollIntoView?.({ behavior: 'smooth' })}>
              <PenLine /> Sign off
            </Button>
          )}
        </div>
        <div className="mt-2 flex items-center gap-3">
          <div role="radiogroup" aria-label="Show tasks" className="inline-flex rounded-lg border p-0.5">
            {(
              [
                ['all', 'All', c.items.length],
                ['open', 'Open', progress.open + progress.failsWithoutIssue],
                ['mine', 'Mine', mineCount],
              ] as [View, string, number][]
            ).map(([v, label, n]) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={view === v}
                aria-label={`${label} ${n}`}
                onClick={() => setView(v)}
                className={cn(
                  'inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors sm:h-7',
                  view === v ? 'bg-div-navy text-white dark:bg-white dark:text-div-navy' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {label} <span className="tabular-nums opacity-70">{n}</span>
              </button>
            ))}
          </div>
          <p className="ml-auto hidden text-[11px] text-muted-foreground md:block" aria-hidden>
            <Kbd>j</Kbd> <Kbd>k</Kbd> move, <Kbd>x</Kbd> done, <Kbd>p</Kbd> problem, <Kbd>n</Kbd> N/A, <Kbd>Enter</Kbd> details
          </p>
        </div>
      </div>

      {allChecked && data.status !== 'Signed off' && (
        <div className="flex items-center gap-3 rounded-xl border border-div-capri/50 bg-div-capri/10 px-4 py-3" role="status">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-div-capri text-div-navy">
            <Check className="size-4" aria-hidden />
          </span>
          <div className="min-w-0 flex-1 text-sm">
            <div className="font-semibold">All {progress.total} tasks checked</div>
            <div className="text-xs text-muted-foreground">
              {progress.failsWithoutIssue > 0 ? 'Put each problem on the punch list, then sign off.' : 'Ready for sign off.'}
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={() => document.getElementById('signoff')?.scrollIntoView?.({ behavior: 'smooth' })}>
            Sign off
          </Button>
        </div>
      )}

      <DndContext
        sensors={sensors}
        collisionDetection={collision}
        onDragStart={(e) => setDragging(String(e.active.id))}
        onDragCancel={() => setDragging(null)}
        onDragEnd={onDragEnd}
        accessibility={{ screenReaderInstructions: { draggable: 'To move a task, press space, use the arrow keys, then press space again to drop it.' } }}
      >
      {sections.map((s) => {
        if (view !== 'all' && s.items.length === 0) return null
        const sp = checklistProgress(s.all)
        const done = s.all.length > 0 && sp.open === 0
        const folded = view === 'all' && isCollapsed(s)
        return (
          <SectionCard key={s.id} id={s.id} droppable={canDrag}>
            <div className={cn('flex items-center gap-2 pr-3', done && 'bg-div-capri/5')}>
              <button
                type="button"
                aria-expanded={!folded}
                aria-controls={`sec-list-${s.id}`}
                onClick={() => setCollapsed((m) => ({ ...m, [s.id]: !folded }))}
                className="flex min-h-12 min-w-0 flex-1 items-center gap-2 py-2 pl-3 text-left outline-none focus-visible:bg-muted sm:pl-4"
              >
                <ChevronRight className={cn('size-4 shrink-0 text-muted-foreground transition-transform', !folded && 'rotate-90')} aria-hidden />
                {done && <Check className="size-4 shrink-0 text-[#00776f] dark:text-div-capri" aria-label="Complete" />}
                <h3 id={`sec-${s.id}`} className="truncate font-display text-sm font-bold">
                  {s.title}
                </h3>
                {s.all.length > 0 && (
                  <span className="ml-auto flex shrink-0 items-center gap-2 pl-2 text-xs text-muted-foreground tabular-nums">
                    {done ? 'Complete' : `${sp.checked} of ${sp.total}`}
                    <ProgressBar progress={sp} className="hidden h-1.5 w-16 sm:flex" />
                  </span>
                )}
              </button>
              {!readOnly && !done && sp.open > 1 && (
                <Button variant="ghost" size="xs" className="text-muted-foreground" onClick={() => markRest(s)} disabled={markSection.isPending} aria-label={`Mark rest of ${s.title} done`}>
                  <ListChecks /> <span className="hidden sm:inline">Mark rest done</span>
                </Button>
              )}
            </div>
            {!folded && (
              <div id={`sec-list-${s.id}`} className="border-t">
                {s.id === OTHER_SECTION.id && s.all.length === 0 && (
                  <p className="px-4 pt-3 text-sm text-muted-foreground">Tasks added on site go here, like extra rows in the workbook.</p>
                )}
                <SortableContext items={s.items.map((i) => i.id)} strategy={verticalListSortingStrategy} disabled={!canDrag}>
                  <ol className="divide-y">
                    {s.items.map((item) => (
                      <LineRow
                        key={item.id}
                        item={item}
                        number={number(item)}
                        data={data}
                        assignees={assignees}
                        readOnly={readOnly}
                        draggable={canDrag}
                        groups={groups}
                        place={{ index: s.all.indexOf(item), count: s.all.length }}
                        onMove={(sectionId, index) => moveTo(item, sectionId, index)}
                        expanded={expandedId === item.id}
                        onExpand={(open) => setExpandedId(open ? item.id : null)}
                        onResult={(r, advance) => setResult(item, r, advance)}
                      />
                    ))}
                  </ol>
                </SortableContext>
                {view === 'all' && !readOnly && <AddTask checklistId={c.id} sectionId={s.id} title={s.title} />}
              </div>
            )}
          </SectionCard>
        )
      })}
        <DragOverlay>
          {draggingItem && (
            <div className="flex items-center gap-2 rounded-lg border bg-background px-3 py-2 text-sm font-medium shadow-lg">
              <GripVertical className="size-4 text-muted-foreground" aria-hidden /> {draggingItem.text}
            </div>
          )}
        </DragOverlay>
      </DndContext>

      <Signoffs data={data} />
      {data.canDelete && <DeleteChecklist id={c.id} name={c.name} projectId={projectId} />}
    </div>
  )
}

function Kbd({ children }: { children: string }) {
  return <kbd className="rounded border bg-muted px-1 font-sans text-[10px] font-semibold">{children}</kbd>
}

/** A group's card. Dropping a task on it (header included) puts the task at the end of the group. */
function SectionCard({ id, droppable, children }: { id: string; droppable: boolean; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: `${SECTION_DROP}${id}`, disabled: !droppable })
  return (
    <Card ref={setNodeRef} className={cn('gap-0 overflow-hidden rounded-xl py-0', isOver && 'ring-2 ring-div-blue/50')} aria-labelledby={`sec-${id}`}>
      {children}
    </Card>
  )
}

function AddTask({ checklistId, sectionId, title }: { checklistId: string; sectionId: string; title: string }) {
  const add = useAddLine(checklistId)
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  if (!open)
    return (
      <div className="border-t px-2 py-1">
        <Button variant="ghost" size="sm" className="text-link" aria-label={`Add a task to ${title}`} onClick={() => setOpen(true)}>
          <Plus /> Add a task
        </Button>
      </div>
    )
  return (
    <form
      className="flex gap-2 border-t px-3 py-2"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!text.trim()) return
        await add.mutateAsync({ text, sectionId })
        // Stay open so a few tasks can go in one after another
        setText('')
      }}
    >
      <Input
        autoFocus
        aria-label={`New task in ${title}`}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
        placeholder="Describe the task"
        className="h-10 text-base md:text-sm"
      />
      <Button type="submit" variant="secondary" className="h-10" disabled={!text.trim() || add.isPending}>
        Add
      </Button>
      <Button type="button" variant="ghost" className="h-10" onClick={() => setOpen(false)}>
        Done
      </Button>
    </form>
  )
}

function AssigneeSelect({
  item,
  number,
  assignees,
  disabled,
  onChange,
}: {
  item: ChecklistItem
  number: number
  assignees: AssigneeOption[]
  disabled?: boolean
  onChange: (a: AssigneeOption | null) => void
}) {
  const team = assignees.filter((a) => a.userId)
  const outside = assignees.filter((a) => !a.userId)
  const current = item.assignee?.name ?? ''
  // Keep a name that is no longer on the list, so it is never silently dropped
  const missing = current && !assignees.some((a) => a.name === current)
  return (
    <SearchSelect
      size="sm"
      aria-label={`Assigned to, task ${number}`}
      value={current}
      disabled={disabled}
      onChange={(e) => onChange(assignees.find((a) => a.name === e.target.value) ?? null)}
      className="h-9 max-w-52 text-xs sm:h-8"
    >
      <SearchSelectOption value="">Not assigned</SearchSelectOption>
      {missing && <SearchSelectOption value={current}>{current}</SearchSelectOption>}
      <SearchSelectGroup label="Project team">
        {team.map((a) => (
          <SearchSelectOption key={a.name} value={a.name}>
            {joinParts([a.name, a.detail])}
          </SearchSelectOption>
        ))}
      </SearchSelectGroup>
      <SearchSelectGroup label={outside.some((a) => a.detail === 'Partner') ? 'Client and partners' : 'Client'}>
        {outside.map((a) => (
          <SearchSelectOption key={a.name} value={a.name}>
            {a.name}
          </SearchSelectOption>
        ))}
      </SearchSelectGroup>
    </SearchSelect>
  )
}


const ARIA_CHECKED: Record<ChecklistResult, 'true' | 'mixed'> = { pass: 'true', na: 'true', fail: 'mixed' }

function LineRow({
  item,
  number,
  data,
  assignees,
  readOnly = false,
  draggable = false,
  groups = [],
  place = { index: 0, count: 1 },
  onMove = () => {},
  expanded,
  onExpand,
  onResult,
}: {
  item: ChecklistItem
  number: number
  data: ChecklistDetail
  assignees: AssigneeOption[]
  readOnly?: boolean
  draggable?: boolean
  groups?: Group[]
  place?: { index: number; count: number }
  onMove?: (sectionId: string, index: number) => void
  expanded: boolean
  onExpand: (open: boolean) => void
  onResult: (r: ChecklistResult | null, advance?: 'nearest' | false | 'none') => void
}) {
  const c = data.checklist
  const update = useUpdateLine(c.id)
  const logIssue = useLogIssue(c.id)
  const remove = useRemoveLine(c.id)
  const navigate = useNavigate()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: item.id, disabled: !draggable })
  const assign = (a: AssigneeOption | null) => update.mutate({ itemId: item.id, patch: { assignee: a ? { userId: a.userId, name: a.name } : null } })
  const [note, setNote] = useState(item.note)
  // Pick up a note saved elsewhere (another tab or persona) without an effect
  const [seenNote, setSeenNote] = useState(item.note)
  if (seenNote !== item.note) {
    setSeenNote(item.note)
    setNote(item.note)
  }

  const issue = item.issueId ? data.issues[item.issueId] : null
  const by = item.updatedById ? data.users[item.updatedById] : null
  const checked = item.result === 'pass' || item.result === 'na'
  const saveNote = () => {
    if (note.trim() !== item.note) update.mutate({ itemId: item.id, patch: { note: note.trim() } })
  }

  async function onLogIssue() {
    if (note.trim() !== item.note) await update.mutateAsync({ itemId: item.id, patch: { note: note.trim() } })
    const created = await logIssue.mutateAsync(item.id)
    toast.success(`Added to the punch list: ${created.title}`, {
      action: { label: 'Open', onClick: () => navigate(`/projects/${projectRefOf(c.projectId)}/issues/${created.id}`) },
    })
  }

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      id={`line-${item.id}`}
      data-line={item.id}
      className={cn('scroll-mt-32 bg-card', expanded && 'bg-muted/40', isDragging && 'relative z-10 opacity-40')}
    >
      <div className="flex min-h-12 items-center gap-1 pr-2 sm:min-h-10 sm:gap-1.5">
        {draggable && (
          <button
            type="button"
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            aria-label={`Move task ${number}: ${item.text}`}
            className="-mr-1 flex h-11 w-6 shrink-0 cursor-grab touch-none items-center justify-center rounded text-muted-foreground/60 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing sm:h-9"
          >
            <GripVertical className="size-4" aria-hidden />
          </button>
        )}
        <button
          type="button"
          role="checkbox"
          data-toggle={item.id}
          aria-checked={item.result ? ARIA_CHECKED[item.result] : 'false'}
          aria-readonly={readOnly || undefined}
          aria-label={`Task ${number}: ${item.text}`}
          title={item.result ? RESULT_LABEL[item.result] : 'Mark done'}
          onClick={() => onResult(item.result ? null : 'pass', false)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              onExpand(!expanded)
            } else if (e.key === ' ') {
              // Space marks done and moves on, like ticking down the workbook
              e.preventDefault()
              onResult(item.result ? null : 'pass', 'nearest')
            }
          }}
          className="group/toggle flex size-11 shrink-0 items-center justify-center rounded-lg outline-none focus-visible:bg-div-blue/10 focus-visible:ring-2 focus-visible:ring-ring sm:ml-1 sm:size-9"
        >
          <span
            className={cn(
              'flex size-5 items-center justify-center rounded-full border-2 transition-colors',
              !item.result && 'border-muted-foreground/40 group-hover/toggle:border-div-blue',
              item.result === 'pass' && 'border-div-capri bg-div-capri text-div-navy',
              item.result === 'fail' && 'border-div-red bg-div-red text-white',
              item.result === 'na' && 'border-muted-foreground/30 bg-muted text-muted-foreground',
            )}
          >
            {item.result === 'pass' && <Check className="size-3.5" strokeWidth={3} aria-hidden />}
            {item.result === 'fail' && <X className="size-3.5" strokeWidth={3} aria-hidden />}
            {item.result === 'na' && <Minus className="size-3.5" strokeWidth={3} aria-hidden />}
          </span>
        </button>
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={`Details for task ${number}`}
          onClick={() => onExpand(!expanded)}
          className="min-w-0 flex-1 py-2 text-left outline-none focus-visible:underline"
        >
          <span className={cn('text-sm', checked ? 'text-muted-foreground' : 'font-medium', !expanded && 'line-clamp-2')}>
            {item.result === 'na' && <span className="mr-1.5 text-xs font-semibold">N/A</span>}
            {item.text}
          </span>
          {item.custom && <span className="ml-2 rounded-md bg-muted px-1.5 py-0.5 align-middle text-[10px] font-semibold text-muted-foreground">Added on site</span>}
        </button>
        <div className="flex shrink-0 items-center gap-2 text-muted-foreground">
          {item.result === 'fail' &&
            (issue ? (
              <Link
                to={`/projects/${projectRefOf(c.projectId)}/issues/${issue.id}`}
                aria-label={`${issue.number} ${issue.title}`}
                className="inline-flex items-center gap-1 rounded-md bg-div-red/10 px-1.5 py-0.5 text-[11px] font-semibold text-div-red hover:bg-div-red/15"
              >
                <CircleAlert className="size-3" aria-hidden /> {issue.number}
              </Link>
            ) : (
              !expanded &&
              !readOnly && (
                <Button
                  variant="outline"
                  size="xs"
                  className="border-div-red/40 text-div-red hover:bg-div-red/10 hover:text-div-red"
                  aria-label="Add to punch list"
                  onClick={() => void onLogIssue()}
                  disabled={logIssue.isPending}
                >
                  <Plus /> Punch list
                </Button>
              )
            ))}
          {item.note && <StickyNote className="size-3.5" aria-label="Has a note" />}
          {item.photo && <Camera className="size-3.5" aria-label="Has a photo" />}
          {item.result && by && item.updatedAt && (
            <span className="hidden text-[11px] whitespace-nowrap tabular-nums sm:inline" title={`${by.name}, ${when(item.updatedAt)}`}>
              {initials(by.name)} · {shortDate(item.updatedAt)}
            </span>
          )}
          <AssigneeChip assignee={item.assignee} user={item.assignee?.userId ? data.users[item.assignee.userId] : null} />
          {!readOnly && (
            <LineMenu item={item} number={number} assignees={assignees} groups={groups} place={place} onMove={onMove} onAssign={assign} onDelete={() => setConfirmDelete(true)} />
          )}
        </div>
      </div>

      {confirmDelete && (
        <div role="alert" className="flex flex-wrap items-center justify-end gap-2 border-t bg-muted/40 px-3 py-2 text-sm">
          <span className="mr-auto min-w-0">Delete task {number} from this checklist?</span>
          <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
            Keep it
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="border-div-red/40 text-div-red hover:bg-div-red/10 hover:text-div-red"
            disabled={remove.isPending}
            onClick={() => remove.mutate(item.id, { onSuccess: () => toast.success('Task deleted') })}
          >
            <Trash2 /> Delete
          </Button>
        </div>
      )}

      {expanded && (
        <div className="space-y-3 pr-3 pb-3 pl-12 sm:pl-12">
          {item.hint && <p className="text-xs text-muted-foreground">{item.hint}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label={`Result for task ${number}`} className="inline-flex rounded-lg border bg-background p-0.5 dark:bg-input/30">
              {RESULTS.map((r) => {
                const on = item.result === r.value
                return (
                  <button
                    key={r.value}
                    type="button"
                    aria-pressed={on}
                    disabled={readOnly}
                    onClick={() => onResult(on ? null : r.value, 'none')}
                    className={cn(
                      'inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-sm font-semibold transition-colors sm:h-8',
                      'outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      on ? r.on : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                    )}
                  >
                    <r.icon className="size-3.5" aria-hidden /> {RESULT_LABEL[r.value]}
                  </button>
                )
              })}
            </div>
            <AssigneeSelect
              item={item}
              number={number}
              assignees={assignees}
              disabled={readOnly}
              onChange={assign}
            />
          </div>
          <Textarea
            aria-label={`Note for task ${number}`}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onBlur={saveNote}
            readOnly={readOnly}
            placeholder={item.result === 'fail' ? 'What is wrong and where. This goes on the punch list item.' : 'Versions, readings, serials or anything worth keeping'}
            rows={2}
            className="min-h-14 bg-background text-base md:text-sm"
          />
          <div className="flex flex-wrap items-center gap-3">
            {!featureOn('checklistPhotos') ? null : item.photo ? (
              <>
                <a href={item.photo.url} target="_blank" rel="noreferrer" className="block shrink-0">
                  <img src={item.photo.url} alt={item.photo.name} className="size-14 rounded-lg object-cover ring-1 ring-border" />
                </a>
                <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{item.photo.name}</span>
                <Button variant="ghost" size="sm" onClick={() => update.mutate({ itemId: item.id, patch: { photo: null } })} aria-label="Remove photo">
                  <Trash2 /> Remove
                </Button>
              </>
            ) : readOnly ? null : (
              <PhotoInput size="sm" onPhotos={(photos) => update.mutate({ itemId: item.id, patch: { photo: { name: photos[0].name, url: photos[0].url } } })} />
            )}
            {item.result === 'fail' && !issue && !readOnly && (
              <Button
                variant="outline"
                className="h-10 border-div-red/40 text-div-red hover:bg-div-red/10 hover:text-div-red"
                onClick={() => void onLogIssue()}
                disabled={logIssue.isPending}
              >
                <Plus /> Add to punch list
              </Button>
            )}
          </div>
          {issue && (
            <Link
              to={`/projects/${projectRefOf(c.projectId)}/issues/${issue.id}`}
              className="flex items-center gap-2 rounded-lg border border-div-red/30 bg-div-red/5 px-3 py-2 text-sm hover:bg-div-red/10"
            >
              <span className="font-mono text-xs font-semibold text-muted-foreground">{issue.number}</span>
              <span className="min-w-0 flex-1 truncate font-medium">{issue.title}</span>
              <StatusBadge status={issue.status} />
            </Link>
          )}
          {by && item.updatedAt && item.result && <p className="text-[11px] text-muted-foreground">{`${RESULT_LABEL[item.result]} by ${by.name}, ${when(item.updatedAt)}`}</p>}
        </div>
      )}
    </li>
  )
}

/** Assign, move and delete, one tap away on every task. */
function LineMenu({
  item,
  number,
  assignees,
  groups,
  place,
  onMove,
  onAssign,
  onDelete,
}: {
  item: ChecklistItem
  number: number
  assignees: AssigneeOption[]
  groups: Group[]
  place: { index: number; count: number }
  onMove: (sectionId: string, index: number) => void
  onAssign: (a: AssigneeOption | null) => void
  onDelete: () => void
}) {
  const others = groups.filter((g) => g.id !== item.sectionId)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="size-9 shrink-0 text-muted-foreground sm:size-8" aria-label={`Task ${number} options`}>
          <MoreVertical />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <UserRound /> Assign to
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="max-h-80 overflow-y-auto">
            <DropdownMenuRadioGroup value={item.assignee?.name ?? ''} onValueChange={(name) => onAssign(assignees.find((a) => a.name === name) ?? null)}>
              <DropdownMenuRadioItem value="">Not assigned</DropdownMenuRadioItem>
              {assignees.map((a) => (
                <DropdownMenuRadioItem key={a.name} value={a.name}>
                  <span className="truncate">{a.name}</span>
                  {a.userId && <span className="ml-auto pl-2 text-xs text-muted-foreground">{a.detail}</span>}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={place.index <= 0} onSelect={() => onMove(item.sectionId, place.index - 1)}>
          <MoveUp /> Move up
        </DropdownMenuItem>
        <DropdownMenuItem disabled={place.index >= place.count - 1} onSelect={() => onMove(item.sectionId, place.index + 1)}>
          <MoveDown /> Move down
        </DropdownMenuItem>
        {others.length > 0 && (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <ArrowRightLeft /> Move to group
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="max-h-80 overflow-y-auto">
              {others.map((g) => (
                <DropdownMenuItem key={g.id} onSelect={() => onMove(g.id, Number.MAX_SAFE_INTEGER)}>
                  {g.title}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          disabled={!!item.issueId}
          onSelect={onDelete}
          title={item.issueId ? 'On the punch list. Close the issue instead.' : undefined}
        >
          <Trash2 /> {item.issueId ? 'On the punch list' : 'Delete task'}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function Signoffs({ data }: { data: ChecklistDetail }) {
  const sign = useSignOff(data.checklist.id)
  const signed = (r: ChecklistSignoffRole) => data.checklist.signoffs.find((s) => s.role === r)
  return (
    <Card id="signoff" className="scroll-mt-20 gap-4 rounded-xl px-5 py-5 sm:px-6" aria-labelledby="signoff-title">
      <div>
        <h3 id="signoff-title" className="font-display text-base font-bold">
          Sign off
        </h3>
        <p className="text-xs text-muted-foreground">Install lead, then DE, then PM. Changing a result, adding a task or deleting one clears the signatures.</p>
      </div>
      <ol className="grid gap-3 sm:grid-cols-3">
        {SIGNOFF_ROLES.map((role) => {
          const s = signed(role)
          const user = s ? data.users[s.userId] : null
          const rule = data.signoffRules[role]
          return (
            <li
              key={role}
              className={cn('flex flex-col gap-2 rounded-lg border p-3.5', s ? 'border-div-capri/40 bg-div-capri/5' : 'border-dashed')}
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
              ) : rule.ok && data.canEdit ? (
                <Button className="h-11 w-full" onClick={() => sign.mutate(role, { onSuccess: () => toast.success(`Signed as ${SIGNOFF_LABEL[role].toLowerCase()}`) })} disabled={sign.isPending}>
                  <PenLine /> Sign as {SIGNOFF_LABEL[role].toLowerCase()}
                </Button>
              ) : (
                <p className="text-sm text-muted-foreground">{rule.ok ? 'Not signed yet' : rule.reason}</p>
              )}
            </li>
          )
        })}
      </ol>
    </Card>
  )
}

/** For a checklist started by mistake: its starter before any task has a result, or an admin. */
function DeleteChecklist({ id, name, projectId }: { id: string; name: string; projectId: string }) {
  const remove = useDeleteChecklist()
  const navigate = useNavigate()
  const [confirming, setConfirming] = useState(false)
  if (!confirming)
    return (
      <div className="flex justify-end">
        <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => setConfirming(true)}>
          <Trash2 /> Delete checklist
        </Button>
      </div>
    )
  return (
    <div role="alert" className="flex flex-wrap items-center justify-end gap-2 rounded-lg border px-3 py-2 text-sm">
      <span className="mr-auto">Delete the {name} checklist? Its history stays.</span>
      <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
        Keep it
      </Button>
      <Button
        variant="outline"
        size="sm"
        className="border-div-red/40 text-div-red hover:bg-div-red/10 hover:text-div-red"
        disabled={remove.isPending}
        onClick={() =>
          remove.mutate(id, {
            onSuccess: () => {
              toast.success(`${name} checklist deleted`)
              navigate(`/projects/${projectRefOf(projectId)}/checklists`)
            },
          })
        }
      >
        <Trash2 /> Delete
      </Button>
    </div>
  )
}
