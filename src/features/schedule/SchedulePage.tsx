import { CalendarClock, Search } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Skeleton } from '@/components/ui/skeleton'
import { weekStartOf, type ScheduledAssignment } from '@/data/api'
import { WORK_TYPES, type Region, type WorkType } from '@/data/types'
import { todayISO } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { AssignmentSheet } from './AssignmentSheet'
import { useScheduleBoard } from './hooks'
import { DAY_PX, dayOffset, REGION_ORDER, WEEK_PX, WORK_TYPE_COLOR } from './layout'
import { ScheduleTabs } from './ScheduleTabs'
import { ScheduleGrid, type ColorBy, type GroupData } from './ScheduleGrid'

function Stat({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <Card className="gap-0 rounded-2xl py-0">
      <CardContent className="px-4 py-2.5 sm:py-3">
        <div className={cn('font-display text-xl font-bold sm:text-2xl tabular-nums', tone)}>{value}</div>
        <div className="text-xs text-muted-foreground">{label}</div>
      </CardContent>
    </Card>
  )
}

export function SchedulePage() {
  const { data: board, isLoading } = useScheduleBoard()
  const [params] = useSearchParams()
  // Global search links a person here as /schedule?q=<name>
  const linkedQuery = params.get('q')
  const [search, setSearch] = useState(() => linkedQuery ?? '')
  useEffect(() => {
    if (linkedQuery !== null) setSearch(linkedQuery)
  }, [linkedQuery])
  const [region, setRegion] = useState<Region | ''>('')
  const [workType, setWorkType] = useState<WorkType | ''>('')
  const [projectId, setProjectId] = useState('')
  const [colorBy, setColorBy] = useState<ColorBy>('project')
  const [selected, setSelected] = useState<ScheduledAssignment | null>(null)
  const scrollerRef = useRef<HTMLDivElement>(null)
  const today = todayISO()
  const thisWeek = weekStartOf(today)

  const groups = useMemo<GroupData[]>(() => {
    if (!board) return []
    const q = search.trim().toLowerCase()
    const workFilter = !!(workType || projectId)
    const rows = board.people
      .filter((p) => (!region || p.region === region) && (!q || p.name.toLowerCase().includes(q) || p.title.toLowerCase().includes(q)))
      .map((person) => ({
        person,
        assignments: board.assignments.filter(
          (a) => a.userId === person.id && (!workType || a.workType === workType) && (!projectId || a.projectId === projectId),
        ),
        timeOff: board.timeOff.filter((t) => t.userId === person.id),
        loads: board.loads[person.id] ?? {},
      }))
      .filter((r) => !workFilter || r.assignments.length > 0)
    return REGION_ORDER.map((r) => ({
      region: r,
      rows: rows.filter((x) => x.person.region === r),
    })).filter((g) => g.rows.length > 0)
  }, [board, search, region, workType, projectId])

  const stats = useMemo(() => {
    const rows = groups.flatMap((g) => g.rows)
    const loads = rows.map((r) => r.loads[thisWeek]).filter(Boolean)
    return {
      people: rows.length,
      free: loads.filter((l) => l.availableDays > 0 && l.loadPct < 100).length,
      over: loads.filter((l) => l.loadPct > 100).length,
      out: loads.filter((l) => l.daysOff > 0).length,
    }
  }, [groups, thisWeek])

  const jumpToToday = useCallback(
    (behavior: ScrollBehavior = 'smooth') => {
      const el = scrollerRef.current
      if (!el || !board) return
      const lead = Math.min(WEEK_PX * 2, el.clientWidth * 0.2)
      const x = dayOffset(board.start, today) * DAY_PX - lead
      el.scrollTo?.({ left: Math.max(0, x), behavior })
    },
    [board, today],
  )

  // Open on this week, not on the first sprint
  useEffect(() => {
    if (board) jumpToToday('auto')
  }, [board, jumpToToday])

  const person = selected ? board?.people.find((p) => p.id === selected.userId) : undefined
  const legend =
    colorBy === 'project'
      ? (board?.projects ?? []).map((p) => ({
          key: p.id,
          label: p.code,
          title: p.name,
          color: p.color,
        }))
      : WORK_TYPES.map((w) => ({
          key: w,
          label: w,
          title: w,
          color: WORK_TYPE_COLOR[w],
        }))

  return (
    <div className="space-y-4">
      <PageHeader
        title="People board"
        highlight="People"
        description="Who is on what, when, and who is free. Engineers by week with sprints, PTO and holidays."
      />
      <ScheduleTabs />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Engineers shown" value={stats.people} />
        <Stat label="Have room this week" value={stats.free} tone="text-div-blue-deep dark:text-div-blue" />
        <Stat label="Over booked this week" value={stats.over} tone={stats.over ? 'text-div-red' : undefined} />
        <Stat label="Out at least a day" value={stats.out} />
      </div>

      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center [&>[data-slot=native-select-wrapper]]:w-full sm:[&>[data-slot=native-select-wrapper]]:w-fit">
        <div className="relative col-span-2 sm:w-56">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search people"
            aria-label="Search people"
            className="rounded-full pl-9"
          />
        </div>
        <NativeSelect aria-label="Region" value={region} onChange={(e) => setRegion(e.target.value as Region | '')} className="rounded-full">
          <NativeSelectOption value="">All regions</NativeSelectOption>
          {REGION_ORDER.map((r) => (
            <NativeSelectOption key={r} value={r}>
              {r}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Work type" value={workType} onChange={(e) => setWorkType(e.target.value as WorkType | '')} className="rounded-full">
          <NativeSelectOption value="">All work types</NativeSelectOption>
          {WORK_TYPES.map((w) => (
            <NativeSelectOption key={w} value={w}>
              {w}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <div className="col-span-2 sm:col-span-1 [&>div]:w-full sm:[&>div]:w-fit">
          <NativeSelect aria-label="Project" value={projectId} onChange={(e) => setProjectId(e.target.value)} className="rounded-full sm:max-w-56">
            <NativeSelectOption value="">All projects</NativeSelectOption>
            {board?.projects.map((p) => (
              <NativeSelectOption key={p.id} value={p.id}>
                {p.code} {p.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <div className="inline-flex w-fit rounded-full bg-muted p-0.5" role="group" aria-label="Color bars by">
          {(['project', 'workType'] as const).map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={colorBy === c}
              onClick={() => setColorBy(c)}
              className={cn(
                'rounded-full px-3 py-1.5 text-xs font-semibold whitespace-nowrap text-muted-foreground transition',
                colorBy === c && 'bg-background text-foreground shadow-sm',
              )}
            >
              {c === 'project' ? 'By project' : 'By work type'}
            </button>
          ))}
        </div>
        <Button variant="outline" onClick={() => jumpToToday()} className="justify-self-end sm:ml-auto">
          <CalendarClock /> Today
        </Button>
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs" aria-label="Legend">
        {legend.map((l) => (
          <span key={l.key} className="inline-flex items-center gap-1.5" title={l.title}>
            <span className="size-2.5 rounded-full" style={{ backgroundColor: l.color }} />
            {l.label}
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5 text-muted-foreground">
          <span className="h-2.5 w-4 rounded-sm border border-dashed border-muted-foreground/50" /> PTO or holiday
        </span>
        <span className="inline-flex items-center gap-1.5 text-muted-foreground">
          <span className="h-1 w-4 rounded-full bg-div-red" /> Over booked
        </span>
      </div>

      {isLoading || !board ? (
        <Skeleton className="h-[28rem] rounded-3xl" />
      ) : groups.length === 0 ? (
        <Card className="rounded-3xl border-dashed">
          <CardContent className="py-12 text-center text-sm text-muted-foreground">No engineers match these filters.</CardContent>
        </Card>
      ) : (
        <ScheduleGrid
          board={board}
          groups={groups}
          colorBy={colorBy}
          today={today}
          thisWeek={thisWeek}
          onSelect={setSelected}
          scrollerRef={scrollerRef}
        />
      )}

      <AssignmentSheet assignment={selected} person={person} sprints={board?.sprints ?? []} onOpenChange={(o) => !o && setSelected(null)} />
    </div>
  )
}
