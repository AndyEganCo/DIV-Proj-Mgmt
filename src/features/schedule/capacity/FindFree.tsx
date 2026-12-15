import { useId, useState } from 'react'
import { UserAvatar } from '@/components/UserAvatar'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { loadTone, type FreePerson } from '@/data/api'
import { WORK_TYPES, type ISODate, type WorkType } from '@/data/types'
import { cn, joinParts } from '@/lib/utils'
import { useFreePeople } from './hooks'

export const ALLOCATIONS = [25, 50, 75, 100]

/** Current load plus what this booking would add, as one bar. */
export function LoadBar({ person, allocationShown = true }: { person: FreePerson; allocationShown?: boolean }) {
  const { load, projectedPct } = person
  const now = Math.min(100, load.loadPct)
  const added = Math.max(0, Math.min(100, projectedPct) - now)
  const tone = loadTone({ availableDays: load.availableDays, loadPct: projectedPct })
  return (
    <div className="w-full">
      <div className="relative h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
        <div className="absolute inset-y-0 left-0 rounded-full bg-div-blue-deep dark:bg-div-blue" style={{ width: `${now}%` }} />
        {allocationShown && (
          <div
            className={cn(
              'absolute inset-y-0 rounded-r-full',
              tone === 'over' ? 'bg-div-red' : 'bg-div-blue/45',
            )}
            style={{ left: `${now}%`, width: `${added}%` }}
          />
        )}
      </div>
    </div>
  )
}

export function loadSummary(p: FreePerson) {
  if (p.load.availableDays === 0) return 'Out the whole time'
  const off = p.load.daysOff ? `, ${p.load.daysOff} ${p.load.daysOff === 1 ? 'day' : 'days'} off` : ''
  return `${p.load.loadPct}% booked${off}`
}

export function FindFree({ defaultRange }: { defaultRange: { start: ISODate; end: ISODate } }) {
  const id = useId()
  const [start, setStart] = useState(defaultRange.start)
  const [end, setEnd] = useState(defaultRange.end)
  const [workType, setWorkType] = useState<WorkType | ''>('')
  const [allocation, setAllocation] = useState(50)
  const [showAll, setShowAll] = useState(false)
  const valid = !!start && !!end && end >= start
  const { data = [], isLoading } = useFreePeople({ start, end, workType: workType || undefined, allocation })
  const matches = data.filter((p) => p.skillMatch)
  const fit = matches.filter((p) => p.fits)
  const shown = showAll ? matches : fit

  return (
    <Card className="rounded-3xl" aria-labelledby={`${id}-title`} role="region">
      <CardContent className="space-y-4 px-4 sm:px-6">
        <div>
          <h2 id={`${id}-title`} className="font-display text-lg font-bold">
            Find who is free
          </h2>
          <p className="text-sm text-muted-foreground">Pick dates and a skill. People with room for the work are listed first.</p>
        </div>
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          <label className="grid gap-1 text-xs font-semibold text-muted-foreground">
            From
            <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} className="rounded-full" />
          </label>
          <label className="grid gap-1 text-xs font-semibold text-muted-foreground">
            To
            <Input type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} className="rounded-full" />
          </label>
          <label className="grid gap-1 text-xs font-semibold text-muted-foreground [&>div]:w-full">
            Skill
            <SearchSelect value={workType} onChange={(e) => setWorkType(e.target.value as WorkType | '')} className="rounded-full">
              <SearchSelectOption value="">Any skill</SearchSelectOption>
              {WORK_TYPES.filter((w) => w !== 'No Travel').map((w) => (
                <SearchSelectOption key={w} value={w}>
                  {w}
                </SearchSelectOption>
              ))}
            </SearchSelect>
          </label>
          <label className="grid gap-1 text-xs font-semibold text-muted-foreground [&>div]:w-full">
            Needs
            <SearchSelect value={allocation} onChange={(e) => setAllocation(Number(e.target.value))} className="rounded-full">
              {ALLOCATIONS.map((a) => (
                <SearchSelectOption key={a} value={a}>
                  {a}% of their time
                </SearchSelectOption>
              ))}
            </SearchSelect>
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <div className="text-muted-foreground" aria-live="polite">
            {!valid
              ? 'The end date is before the start date.'
              : `${fit.length} of ${matches.length} ${workType ? `${workType} people` : 'people'} have room`}
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-muted-foreground">
            <Switch checked={showAll} onCheckedChange={setShowAll} aria-label="Show fully booked people" />
            Show fully booked
          </label>
        </div>

        {isLoading ? (
          <Skeleton className="h-40 rounded-2xl" />
        ) : !valid || shown.length === 0 ? (
          <div className="rounded-2xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
            {valid ? 'No one has room for this. Try fewer days, a lower allocation, or show fully booked people.' : 'Fix the dates to see who is free.'}
          </div>
        ) : (
          <ul className="divide-y rounded-2xl border" aria-label="Free people">
            {shown.map((p) => (
              <li key={p.user.id} data-testid="free-person" className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-1.5 px-3 py-2.5 sm:px-4">
                <UserAvatar user={p.user} className="size-8" />
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold">{p.user.name}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    {joinParts([p.user.title, p.user.region], ' · ')}
                  </div>
                </div>
                <div className="text-right">
                  <div
                    className={cn(
                      'font-display text-sm font-bold tabular-nums',
                      p.fits ? 'text-div-blue-deep dark:text-div-blue' : 'text-div-red',
                    )}
                  >
                    {p.load.availableDays ? `${p.roomPct}% free` : 'Out'}
                  </div>
                  <div className="text-[11px] text-muted-foreground">{loadSummary(p)}</div>
                </div>
                <div className="col-span-3 sm:col-span-2 sm:col-start-2">
                  <LoadBar person={p} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
