import { MapPin, Move, X } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { PriorityBadge, StatusBadge } from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { clamp01, roomAt, type FloorPlan, type PinTone, type PlanPin } from '@/data/api'
import { ISSUE_PRIORITIES, type IssuePriority } from '@/data/types'
import { useProjectTeam } from '@/features/risks/hooks'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { useCreateIssueAtPin, usePlaceIssuePin, useProjectPlans, useRemoveIssuePin } from './hooks'
import { useProjectId } from '@/features/projects/ProjectRefRoute'
import { projectRefOf } from '@/lib/projectRef'

const VIEW_W = 1000
const VIEW_H = 620

const TONE: Record<PinTone, string> = {
  danger: 'bg-div-red text-white',
  warn: 'bg-div-orange text-div-navy',
  open: 'bg-div-blue-deep text-white',
  done: 'bg-div-capri text-div-navy',
}

const LEGEND: { tone: PinTone; label: string }[] = [
  { tone: 'danger', label: 'Past due or critical' },
  { tone: 'warn', label: 'Waiting or due soon' },
  { tone: 'open', label: 'Open' },
  { tone: 'done', label: 'Closed' },
]

type Mode = { kind: 'view' } | { kind: 'drop' } | { kind: 'move'; issueId: string; number: string }

function Sheet({
  plan,
  pins,
  selectedId,
  mode,
  onPick,
  onSelect,
}: {
  plan: FloorPlan
  pins: PlanPin[]
  selectedId: string | null
  mode: Mode
  onPick: (x: number, y: number) => void
  onSelect: (issueId: string) => void
}) {
  const picking = mode.kind !== 'view'
  return (
    <div
      className={cn(
        'relative aspect-[1000/620] w-full overflow-hidden rounded-lg border bg-background',
        picking && 'cursor-crosshair ring-2 ring-div-blue/50',
      )}
      onClick={(e) => {
        if (!picking) return
        const box = e.currentTarget.getBoundingClientRect()
        onPick(clamp01((e.clientX - box.left) / box.width), clamp01((e.clientY - box.top) / box.height))
      }}
      data-testid="plan-sheet"
    >
      <svg viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} className="absolute inset-0 size-full" aria-hidden="true">
        <defs>
          <pattern id="plan-grid" width="25" height="25" patternUnits="userSpaceOnUse">
            <path d="M 25 0 L 0 0 0 25" fill="none" className="stroke-border" strokeWidth="0.6" />
          </pattern>
        </defs>
        <rect width={VIEW_W} height={VIEW_H} fill="url(#plan-grid)" />
        {plan.rooms.map((r) => (
          <g key={r.locationId}>
            <rect
              x={r.x * VIEW_W}
              y={r.y * VIEW_H}
              width={r.w * VIEW_W}
              height={r.h * VIEW_H}
              className="fill-card stroke-div-navy/70 dark:stroke-white/60"
              strokeWidth="4"
            />
            <text x={r.x * VIEW_W + 12} y={r.y * VIEW_H + 26} className="fill-muted-foreground font-sans text-[18px] font-semibold uppercase">
              {r.room}
            </text>
          </g>
        ))}
      </svg>
      {pins.map((p) => (
        <button
          key={p.issueId}
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            if (!picking) onSelect(p.issueId)
          }}
          aria-label={`${p.number}: ${p.title}`}
          aria-pressed={selectedId === p.issueId}
          title={`${p.number} ${p.title}`}
          className={cn(
            'absolute flex h-6 min-w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white px-1 font-mono text-[10px] font-semibold shadow-sm dark:border-background',
            TONE[p.tone],
            p.closed && 'opacity-70',
            selectedId === p.issueId && 'z-10 ring-2 ring-div-blue ring-offset-2 ring-offset-background',
          )}
          style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
        >
          {Number(p.number.slice(2))}
        </button>
      ))}
    </div>
  )
}

function DropPinDialog({
  projectId,
  plan,
  at,
  onClose,
  onCreated,
}: {
  projectId: string
  plan: FloorPlan
  at: { x: number; y: number } | null
  onClose: () => void
  onCreated: (issueId: string) => void
}) {
  const create = useCreateIssueAtPin()
  const { data: team = [] } = useProjectTeam(projectId)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [priority, setPriority] = useState<IssuePriority>('Medium')
  const [assigneeId, setAssigneeId] = useState('')
  const room = at ? roomAt(plan, at.x, at.y) : null
  const people = team.filter((m) => m.role !== 'viewer' && m.role !== 'client')

  return (
    <Dialog open={!!at} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault()
            if (!at) return
            try {
              const issue = await create.mutateAsync({
                projectId,
                planId: plan.id,
                x: at.x,
                y: at.y,
                input: { title, description, priority, assigneeId: assigneeId || null },
              })
              toast.success('Issue logged on the plan')
              setTitle('')
              setDescription('')
              onCreated(issue.id)
            } catch (err) {
              toast.error(err instanceof Error ? err.message : 'The issue was not logged')
            }
          }}
        >
          <DialogHeader>
            <DialogTitle className="font-display">Log an issue here</DialogTitle>
            <DialogDescription>
              {plan.sheet} {plan.title}
              {room ? `, ${room.room}` : ', outside a room'}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="pin-title">What is wrong</Label>
            <Input
              id="pin-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Floor box missing at stage left"
              autoFocus
              required
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="pin-desc">Details</Label>
            <Textarea id="pin-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="pin-priority">Priority</Label>
              <SearchSelect id="pin-priority" value={priority} onChange={(e) => setPriority(e.target.value as IssuePriority)}>
                {ISSUE_PRIORITIES.map((p) => (
                  <SearchSelectOption key={p} value={p}>
                    {p}
                  </SearchSelectOption>
                ))}
              </SearchSelect>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="pin-assignee">Assign to</Label>
              <SearchSelect id="pin-assignee" value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}>
                <SearchSelectOption value="">Nobody yet</SearchSelectOption>
                {people.map((m) => (
                  <SearchSelectOption key={m.userId} value={m.userId}>
                    {m.user.name}
                  </SearchSelectOption>
                ))}
              </SearchSelect>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={create.isPending || !title.trim()}>
              Log issue
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Project Floor plans tab: sheets per building and floor with issue pins. */
export function PlansTab() {
  const projectId = useProjectId() ?? ''
  const [params, setParams] = useSearchParams()
  const { data, isLoading } = useProjectPlans(projectId)
  const place = usePlaceIssuePin()
  const remove = useRemoveIssuePin()
  const [mode, setMode] = useState<Mode>({ kind: 'view' })
  const [dropAt, setDropAt] = useState<{ x: number; y: number } | null>(null)
  const showClosed = params.get('closed') === '1'
  const selectedId = params.get('pin')

  function setParam(key: string, value: string | null) {
    setParams(
      (p) => {
        const next = new URLSearchParams(p)
        if (value === null) next.delete(key)
        else next.set(key, value)
        return next
      },
      { replace: true },
    )
  }

  if (isLoading || !data) return <Skeleton className="h-96 rounded-xl" />
  if (data.plans.length === 0)
    return (
      <Card className="p-6 text-sm text-muted-foreground">No floor plans yet. Plans come from the rooms on this project, so add rooms first.</Card>
    )

  const pinnedPlan = data.pins.find((p) => p.issueId === selectedId)?.planId
  const plan = data.plans.find((p) => p.id === (params.get('sheet') ?? pinnedPlan)) ?? data.plans[0]
  const sheetPins = data.pins.filter((p) => p.planId === plan.id && (showClosed || !p.closed))
  const selected = data.pins.find((p) => p.issueId === selectedId) ?? null
  const openCount = (planKey: string) => data.pins.filter((p) => p.planId === planKey && !p.closed).length

  async function onPick(x: number, y: number) {
    if (mode.kind === 'drop') {
      setDropAt({ x, y })
      setMode({ kind: 'view' })
    } else if (mode.kind === 'move') {
      try {
        await place.mutateAsync({ issueId: mode.issueId, planId: plan.id, x, y })
        toast.success(`${mode.number} pinned`, { description: roomAt(plan, x, y)?.room ?? plan.title })
        setParam('pin', mode.issueId)
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'The pin did not move')
      }
      setMode({ kind: 'view' })
    }
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Issues where they are in the building. Tap a pin to open it, or drop a new one to log what you see.
        </p>
        <Button onClick={() => setMode(mode.kind === 'drop' ? { kind: 'view' } : { kind: 'drop' })}>
          <MapPin /> Drop a pin
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="hidden flex-wrap rounded-lg border p-0.5 sm:inline-flex" role="group" aria-label="Plan sheet">
          {data.plans.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={p.id === plan.id}
              onClick={() => setParam('sheet', p.id)}
              className={cn(
                'rounded-md px-2.5 py-1 text-sm font-medium',
                p.id === plan.id ? 'bg-div-blue/10 text-div-blue-deep dark:text-div-blue' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {p.sheet}{' '}
              <span className="font-normal">
                {p.building}, L{p.floor}
              </span>
              {openCount(p.id) > 0 && <span className="ml-1.5 font-mono text-xs">{openCount(p.id)}</span>}
            </button>
          ))}
        </div>
        <SearchSelect className="sm:hidden" aria-label="Plan sheet" value={plan.id} onChange={(e) => setParam('sheet', e.target.value)}>
          {data.plans.map((p) => (
            <SearchSelectOption key={p.id} value={p.id}>
              {p.sheet} {p.title} ({openCount(p.id)})
            </SearchSelectOption>
          ))}
        </SearchSelect>
        <div className="inline-flex rounded-lg border p-0.5" role="group" aria-label="Which issues">
          {[
            { v: false, label: 'Open' },
            { v: true, label: 'All' },
          ].map((o) => (
            <button
              key={o.label}
              type="button"
              aria-pressed={showClosed === o.v}
              onClick={() => setParam('closed', o.v ? '1' : null)}
              className={cn(
                'rounded-md px-2.5 py-1 text-sm font-medium',
                showClosed === o.v ? 'bg-div-blue/10 text-div-blue-deep dark:text-div-blue' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {o.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <Card className="gap-2 p-2 sm:p-3">
          <div className="flex items-baseline justify-between gap-2 px-1">
            <div className="font-display text-sm font-semibold text-div-navy dark:text-white">
              {plan.sheet} <span className="font-sans font-normal text-muted-foreground">{plan.title}</span>
            </div>
            <div className="text-xs text-muted-foreground">{sheetPins.length} pins</div>
          </div>
          {mode.kind !== 'view' && (
            <div
              className="flex items-center justify-between gap-2 rounded-lg bg-div-blue/10 px-3 py-2 text-sm text-div-blue-deep dark:text-div-blue"
              role="status"
            >
              {mode.kind === 'drop' ? 'Tap the sheet where the problem is.' : `Tap the sheet to place ${mode.number}.`}
              <Button variant="ghost" size="sm" onClick={() => setMode({ kind: 'view' })}>
                <X /> Cancel
              </Button>
            </div>
          )}
          <Sheet
            plan={plan}
            pins={sheetPins}
            selectedId={selectedId}
            mode={mode}
            onPick={(x, y) => void onPick(x, y)}
            onSelect={(id) => setParam('pin', id)}
          />
          <ul className="flex flex-wrap gap-x-4 gap-y-1 px-1 text-xs text-muted-foreground" aria-label="Legend">
            {LEGEND.map((l) => (
              <li key={l.tone} className="flex items-center gap-1.5">
                <span className={cn('size-2.5 rounded-full', TONE[l.tone])} /> {l.label}
              </li>
            ))}
          </ul>
        </Card>

        <div className="grid content-start gap-4">
          {selected ? (
            <Card className="gap-3 p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-mono text-xs text-muted-foreground">{selected.number}</div>
                  <div className="font-display text-sm font-semibold text-div-navy dark:text-white">{selected.title}</div>
                </div>
                <Button variant="ghost" size="icon" aria-label="Close" onClick={() => setParam('pin', null)}>
                  <X />
                </Button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <StatusBadge status={selected.status} />
                <PriorityBadge priority={selected.priority} />
              </div>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                <dt className="text-muted-foreground">Room</dt>
                <dd>{selected.room ?? 'Outside a room'}</dd>
                <dt className="text-muted-foreground">Due</dt>
                <dd>{selected.dueDate ? formatDate(selected.dueDate) : 'No date'}</dd>
                <dt className="text-muted-foreground">Pin</dt>
                <dd>{selected.placed ? 'Placed on the plan' : 'Room default spot'}</dd>
              </dl>
              <div className="flex flex-wrap gap-2">
                <Button asChild variant="outline" size="sm">
                  <Link to={`/projects/${projectRefOf(projectId)}/issues/${selected.issueId}`}>Open issue</Link>
                </Button>
                <Button variant="outline" size="sm" onClick={() => setMode({ kind: 'move', issueId: selected.issueId, number: selected.number })}>
                  <Move /> Move pin
                </Button>
                {selected.placed && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void remove.mutateAsync(selected.issueId).then(() => toast.success('Pin removed'))}
                  >
                    Remove pin
                  </Button>
                )}
              </div>
            </Card>
          ) : (
            <Card className="gap-0 p-0">
              <div className="border-b px-4 py-3 font-display text-sm font-semibold text-div-navy dark:text-white">On this sheet</div>
              {sheetPins.length === 0 ? (
                <p className="px-4 py-3 text-sm text-muted-foreground">No {showClosed ? '' : 'open '}issues on this sheet.</p>
              ) : (
                <ul className="max-h-80 divide-y overflow-y-auto">
                  {sheetPins.map((p) => (
                    <li key={p.issueId}>
                      <button
                        type="button"
                        onClick={() => setParam('pin', p.issueId)}
                        className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm hover:bg-muted/50"
                      >
                        <span className={cn('size-2.5 shrink-0 rounded-full', TONE[p.tone])} />
                        <span className="font-mono text-xs text-muted-foreground">{p.number}</span>
                        <span className="min-w-0 flex-1 truncate">{p.title}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}

          {data.unplaced.length > 0 && (
            <Card className="gap-0 p-0">
              <div className="border-b px-4 py-3">
                <div className="font-display text-sm font-semibold text-div-navy dark:text-white">Not on a plan</div>
                <div className="text-xs text-muted-foreground">Open issues with no room. Place them so the crew can find them.</div>
              </div>
              <ul className="max-h-64 divide-y overflow-y-auto">
                {data.unplaced.map((u) => (
                  <li key={u.issueId} className="flex items-center gap-2 px-4 py-2 text-sm">
                    <span className="font-mono text-xs text-muted-foreground">{u.number}</span>
                    <span className="min-w-0 flex-1 truncate">{u.title}</span>
                    <Button variant="ghost" size="sm" onClick={() => setMode({ kind: 'move', issueId: u.issueId, number: u.number })}>
                      Place
                    </Button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>

      <DropPinDialog
        projectId={projectId}
        plan={plan}
        at={dropAt}
        onClose={() => setDropAt(null)}
        onCreated={(id) => {
          setDropAt(null)
          setParam('pin', id)
        }}
      />
    </div>
  )
}
