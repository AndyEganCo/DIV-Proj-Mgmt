import { Eye, ImageIcon, ListChecks, Printer, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { PastDueBadge, PriorityBadge, StatusBadge } from '@/components/StatusBadge'
import { UserAvatar } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Skeleton } from '@/components/ui/skeleton'
import { CLOSED_STATUSES, groupByRoom, type PunchBulkPatch, type PunchItem } from '@/data/api'
import { ISSUE_PRIORITIES, type Id, type IssuePriority, type ProjectMember, type User } from '@/data/types'
import { daysPast, formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { useBulkUpdatePunch, usePunchItems, usePunchRooms, usePunchTeam } from './hooks'
import { StartPunchWalkButton } from './StartPunchWalkButton'
import { useProjectId } from '@/features/projects/ProjectRefRoute'
import { projectRefOf } from '@/lib/projectRef'

const isOpen = (i: PunchItem) => !CLOSED_STATUSES.includes(i.status)
const UNASSIGNED = 'none'
const selectClass = 'h-9 w-full text-sm'

/**
 * /projects/:projectId/punch: review the punch list by room, then assign,
 * prioritize and share in bulk. After a walk, the new items arrive selected.
 */
export function PunchListPage() {
  const projectId = useProjectId() ?? ''
  const [params, setParams] = useSearchParams()
  const { data: items, isLoading } = usePunchItems(projectId)
  const { data: rooms = [] } = usePunchRooms(projectId)
  const { data: team = [] } = usePunchTeam(projectId)

  const fromWalk = useMemo(() => (params.get('select') ?? '').split(',').filter(Boolean), [params])
  const [selected, setSelected] = useState<Set<Id>>(() => new Set(fromWalk))
  const [show, setShow] = useState<'open' | 'all'>('open')
  const room = params.get('room') ?? ''
  const assignee = params.get('assignee') ?? ''

  const setParam = (key: string, value: string) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p)
        if (value) next.set(key, value)
        else next.delete(key)
        return next
      },
      { replace: true },
    )

  const visible = useMemo(
    () =>
      (items ?? [])
        .filter((i) => show === 'all' || isOpen(i) || selected.has(i.id))
        .filter((i) => !room || (room === UNASSIGNED ? !i.locationId : i.locationId === room))
        .filter((i) => !assignee || (assignee === UNASSIGNED ? !i.assigneeId : i.assigneeId === assignee)),
    [items, show, room, assignee, selected],
  )
  const groups = useMemo(() => groupByRoom(visible, rooms), [visible, rooms])

  if (isLoading || !items)
    return (
      <div className="grid gap-4" aria-busy>
        <Skeleton className="h-20 rounded-3xl" />
        <Skeleton className="h-64 rounded-3xl" />
      </div>
    )

  const open = items.filter(isOpen)
  const stats = [
    { label: 'Open items', value: open.length },
    { label: 'Unassigned', value: open.filter((i) => !i.assigneeId).length },
    { label: 'Rooms with open items', value: new Set(open.map((i) => i.locationId ?? '')).size },
    { label: 'Client visible', value: items.filter((i) => i.clientVisible).length },
  ]
  const visibleIds = visible.map((i) => i.id)
  const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selected.has(id))
  const toggle = (ids: Id[], on: boolean) =>
    setSelected((s) => {
      const next = new Set(s)
      ids.forEach((id) => (on ? next.add(id) : next.delete(id)))
      return next
    })
  const clearWalk = () => setParam('select', '')

  return (
    <div className={cn('space-y-5', selected.size > 0 && 'pb-56 sm:pb-36')}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-lg font-bold">
          Punch list
        </h2>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild>
            <Link to={`/projects/${projectRefOf(projectId)}/punch/report`}>
              <Printer /> Punch report
            </Link>
          </Button>
          <StartPunchWalkButton projectId={projectId} />
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="rounded-2xl border bg-card px-4 py-3">
            <dt className="text-xs text-muted-foreground">{s.label}</dt>
            <dd className="font-display text-2xl font-bold">{s.value}</dd>
          </div>
        ))}
      </dl>

      {fromWalk.length > 0 && (
        <div className="flex items-start gap-3 rounded-2xl bg-div-blue/10 px-4 py-3 text-sm ring-1 ring-div-blue/30" role="status">
          <ListChecks className="mt-0.5 size-4 shrink-0 text-div-blue-deep dark:text-div-blue" />
          <p className="flex-1">
            {fromWalk.length} {fromWalk.length === 1 ? 'item' : 'items'} from your walk {fromWalk.length === 1 ? 'is' : 'are'} selected. Set an assignee, priority and due
            date below, then apply.
          </p>
          <button type="button" onClick={clearWalk} aria-label="Dismiss" className="text-muted-foreground hover:text-foreground">
            <X className="size-4" />
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <div className="grid grid-cols-2 gap-1 rounded-full bg-muted p-1" role="radiogroup" aria-label="Show">
          {(['open', 'all'] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={show === v}
              onClick={() => setShow(v)}
              className={cn('rounded-full px-4 py-1 text-sm font-semibold text-muted-foreground', show === v && 'bg-background text-foreground shadow-sm')}
            >
              {v === 'open' ? 'Open' : 'All'}
            </button>
          ))}
        </div>
        <div className="grid min-w-40 flex-1 gap-1 sm:flex-none [&>[data-slot=search-select]]:w-full">
          <Label htmlFor="pl-room" className="text-xs text-muted-foreground">
            Room
          </Label>
          <SearchSelect id="pl-room" className={selectClass} value={room} onChange={(e) => setParam('room', e.target.value)}>
            <SearchSelectOption value="">All rooms</SearchSelectOption>
            {rooms.map((r) => (
              <SearchSelectOption key={r.id} value={r.id}>
                {r.building} · {r.room}
              </SearchSelectOption>
            ))}
            <SearchSelectOption value={UNASSIGNED}>No room</SearchSelectOption>
          </SearchSelect>
        </div>
        <div className="grid min-w-40 flex-1 gap-1 sm:flex-none [&>[data-slot=search-select]]:w-full">
          <Label htmlFor="pl-assignee" className="text-xs text-muted-foreground">
            Assignee
          </Label>
          <SearchSelect id="pl-assignee" className={selectClass} value={assignee} onChange={(e) => setParam('assignee', e.target.value)}>
            <SearchSelectOption value="">Everyone</SearchSelectOption>
            <SearchSelectOption value={UNASSIGNED}>Unassigned</SearchSelectOption>
            {team.map((m) => (
              <SearchSelectOption key={m.userId} value={m.userId}>
                {m.user.name}
              </SearchSelectOption>
            ))}
          </SearchSelect>
        </div>
        {visibleIds.length > 0 && (
          <label className="ml-auto flex items-center gap-2 text-sm font-medium">
            <Checkbox checked={allSelected} onCheckedChange={(v) => toggle(visibleIds, v === true)} />
            Select all {visibleIds.length}
          </label>
        )}
      </div>

      {groups.length === 0 ? (
        <div className="rounded-3xl border border-dashed px-6 py-12 text-center">
          <p className="font-display font-bold">{items.length ? 'Nothing matches these filters' : 'No punch items yet'}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {items.length ? 'Try all rooms or everyone.' : 'Start a punch walk to log items room by room from your phone.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {groups.map((g) => {
            const ids = g.items.map((i) => i.id)
            const groupAll = ids.every((id) => selected.has(id))
            return (
              <section key={g.locationId ?? 'none'} className="overflow-hidden rounded-3xl border bg-card" aria-label={g.label}>
                <header className="flex items-center gap-3 border-b bg-muted/40 px-4 py-2.5 sm:px-5">
                  <Checkbox checked={groupAll} onCheckedChange={(v) => toggle(ids, v === true)} aria-label={`Select all in ${g.label}`} />
                  <h3 className="min-w-0 flex-1 truncate font-display text-sm font-bold">{g.label}</h3>
                  <span className="text-xs text-muted-foreground">
                    {g.open} open{g.items.length !== g.open ? ` of ${g.items.length}` : ''}
                  </span>
                </header>
                <ul className="divide-y">
                  {g.items.map((item) => (
                    <PunchRow key={item.id} item={item} checked={selected.has(item.id)} onCheck={(on) => toggle([item.id], on)} team={team} />
                  ))}
                </ul>
              </section>
            )
          })}
        </div>
      )}

      {selected.size > 0 && (
        <BulkBar
          ids={[...selected]}
          team={team}
          onDone={() => {
            setSelected(new Set())
            if (fromWalk.length) clearWalk()
          }}
          onClear={() => setSelected(new Set())}
        />
      )}
    </div>
  )
}

type TeamMember = ProjectMember & { user: User }

function PunchRow({ item, checked, onCheck, team }: { item: PunchItem; checked: boolean; onCheck: (on: boolean) => void; team: TeamMember[] }) {
  const user = team.find((m) => m.userId === item.assigneeId)?.user
  const late = item.dueDate && isOpen(item) ? daysPast(item.dueDate) : 0
  return (
    <li className={cn('flex gap-3 px-4 py-3 sm:items-center sm:px-5', checked && 'bg-div-blue/5')}>
      <Checkbox checked={checked} onCheckedChange={(v) => onCheck(v === true)} aria-label={`Select ${item.number}`} className="mt-1 sm:mt-0" />
      <div className="size-12 shrink-0 overflow-hidden rounded-xl border bg-muted">
        {item.photoUrl ? (
          <img src={item.photoUrl} alt="" className="size-full object-cover" />
        ) : (
          <div className="flex size-full items-center justify-center text-muted-foreground/60">
            <ImageIcon className="size-4" aria-hidden />
          </div>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <Link to={`/projects/${projectRefOf(item.projectId)}/issues/${item.id}`} className="line-clamp-2 text-sm font-medium hover:text-link hover:underline">
          {item.title}
        </Link>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span className="font-mono">{item.number}</span>
          {item.system && <span>{item.system}</span>}
          <span className="flex items-center gap-1.5">
            {user ? (
              <>
                <UserAvatar user={user} className="size-5 text-[9px]" />
                {user.name}
              </>
            ) : (
              'Unassigned'
            )}
          </span>
          {item.dueDate && <span>Due {formatDate(item.dueDate, 'MMM d')}</span>}
          {item.clientVisible && (
            <span className="inline-flex items-center gap-1 font-medium text-div-plum">
              <Eye className="size-3" /> Client visible
            </span>
          )}
        </div>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-2">
        <PastDueBadge days={late} />
        <PriorityBadge priority={item.priority} />
        <StatusBadge status={item.status} className="max-sm:hidden" />
      </div>
    </li>
  )
}

const KEEP = ''

function BulkBar({ ids, team, onDone, onClear }: { ids: Id[]; team: TeamMember[]; onDone: () => void; onClear: () => void }) {
  const [assigneeId, setAssigneeId] = useState(KEEP)
  const [priority, setPriority] = useState(KEEP)
  const [dueDate, setDueDate] = useState('')
  const [visibility, setVisibility] = useState(KEEP)
  const bulk = useBulkUpdatePunch()

  const patch: PunchBulkPatch = {}
  if (assigneeId) patch.assigneeId = assigneeId === UNASSIGNED ? null : assigneeId
  if (priority) patch.priority = priority as IssuePriority
  if (dueDate) patch.dueDate = dueDate
  if (visibility) patch.clientVisible = visibility === 'show'
  const ready = Object.keys(patch).length > 0

  async function apply() {
    try {
      const { updated, notified } = await bulk.mutateAsync({ ids, patch })
      const names = notified.map((id) => team.find((m) => m.userId === id)?.user.name ?? 'Someone')
      toast.success(`Updated ${updated} ${updated === 1 ? 'item' : 'items'}`, {
        description: names.length ? `Notified ${names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`} once.` : undefined,
      })
      onDone()
    } catch (e) {
      toast.error('Nothing was changed', { description: e instanceof Error ? e.message : undefined })
    }
  }

  const field = 'grid gap-1 [&>[data-slot=search-select]]:w-full'
  const label = 'text-xs text-div-lavender/80'
  const control = 'h-9 w-full border-white/20 bg-white/10 text-sm text-white [&>option]:text-foreground'

  return (
    <div className="fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:left-64 md:px-8" role="region" aria-label="Bulk edit">
      <div className="mx-auto max-w-5xl rounded-3xl bg-div-hero p-4 text-white shadow-lg ring-1 ring-white/10">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="font-display text-sm font-bold">
            {ids.length} selected
          </div>
          <button type="button" onClick={onClear} className="text-xs font-medium text-div-lavender/80 hover:text-white">
            Clear selection
          </button>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1.4fr_1fr_1fr_1fr_auto] sm:items-end">
          <div className={field}>
            <Label htmlFor="bulk-assignee" className={label}>
              Assign to
            </Label>
            <SearchSelect id="bulk-assignee" className={control} value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}>
              <SearchSelectOption value={KEEP}>No change</SearchSelectOption>
              {team.map((m) => (
                <SearchSelectOption key={m.userId} value={m.userId}>
                  {m.user.name}
                </SearchSelectOption>
              ))}
              <SearchSelectOption value={UNASSIGNED}>Unassigned</SearchSelectOption>
            </SearchSelect>
          </div>
          <div className={field}>
            <Label htmlFor="bulk-priority" className={label}>
              Priority
            </Label>
            <SearchSelect id="bulk-priority" className={control} value={priority} onChange={(e) => setPriority(e.target.value)}>
              <SearchSelectOption value={KEEP}>No change</SearchSelectOption>
              {ISSUE_PRIORITIES.map((p) => (
                <SearchSelectOption key={p} value={p}>
                  {p}
                </SearchSelectOption>
              ))}
            </SearchSelect>
          </div>
          <div className={field}>
            <Label htmlFor="bulk-due" className={label}>
              Due date
            </Label>
            <Input id="bulk-due" type="date" className={cn(control, 'scheme-dark')} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </div>
          <div className={field}>
            <Label htmlFor="bulk-client" className={label}>
              Client visible
            </Label>
            <SearchSelect id="bulk-client" className={control} value={visibility} onChange={(e) => setVisibility(e.target.value)}>
              <SearchSelectOption value={KEEP}>No change</SearchSelectOption>
              <SearchSelectOption value="show">Visible to client</SearchSelectOption>
              <SearchSelectOption value="hide">Internal only</SearchSelectOption>
            </SearchSelect>
          </div>
          <Button
            type="button"
            variant="secondary"
            className="col-span-2 h-9 bg-white text-div-navy hover:bg-white/90 sm:col-span-1"
            disabled={!ready || bulk.isPending}
            onClick={() => void apply()}
          >
            {bulk.isPending ? 'Applying' : `Apply to ${ids.length}`}
          </Button>
        </div>
      </div>
    </div>
  )
}
