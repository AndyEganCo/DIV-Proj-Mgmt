import { Mail } from 'lucide-react'
import { featureOn } from '@/app/features'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Skeleton } from '@/components/ui/skeleton'
import { loadTone } from '@/data/api'
import { WORK_TYPES, type Region, type WorkType } from '@/data/types'
import { cn } from '@/lib/utils'
import { REGION_ORDER } from '../layout'
import { ScheduleHeader } from '../ScheduleTabs'
import { FindFree } from './FindFree'
import { HeatLegend, HeatMap } from './HeatMap'
import { useHeatMap, useQueueSummaries } from './hooks'

/** One number in the summary line, styled like the Schedule tab's sprint summary */
function Stat({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <span>
      <span className={cn('font-semibold text-foreground tabular-nums', tone)}>{value}</span> {label}
    </span>
  )
}

export function CapacityPage() {
  const [region, setRegion] = useState<Region | ''>('')
  const [workType, setWorkType] = useState<WorkType | ''>('')
  const { data, isLoading } = useHeatMap({ region: region || undefined, workType: workType || undefined })
  const queue = useQueueSummaries()
  const navigate = useNavigate()

  // The sprint a director is planning: the next one, or the current one at the end of the calendar
  const next = useMemo(() => {
    if (!data) return null
    const at = data.sprints.findIndex((s) => s.id === data.currentSprintId)
    return data.sprints[at + 1] ?? data.sprints[at] ?? data.sprints[1] ?? data.sprints[0] ?? null
  }, [data])

  const stats = useMemo(() => {
    if (!data || !next) return null
    const tones = data.people.map((p) => loadTone(data.cells[p.id][next.id]))
    return {
      over: tones.filter((t) => t === 'over').length,
      busy: tones.filter((t) => t === 'busy').length,
      room: tones.filter((t) => t === 'free' || t === 'light').length,
      out: tones.filter((t) => t === 'out').length,
    }
  }, [data, next])

  return (
    <div className="space-y-4">
      <ScheduleHeader
        actions={
          // Sprint summaries go out by email, which comes later on the beta
          featureOn('outbox') && (
          <Button
            variant="outline"
            disabled={queue.isPending}
            onClick={() =>
              queue.mutate(undefined, {
                onSuccess: (n) =>
                  toast.success(`${n} Monday sprint summaries queued`, {
                    action: { label: 'Open outbox', onClick: () => navigate('/outbox') },
                  }),
              })
            }
          >
            <Mail /> Preview Monday summaries
          </Button>
          )
        }
      >

      {stats && next && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label={`Sprint ${next.number} summary`}>
          <span className="font-semibold text-foreground">Sprint {next.number}</span>
          <Stat label="over booked" value={stats.over} tone={stats.over ? 'text-div-red' : undefined} />
          <Stat label="over 80%" value={stats.busy} tone={stats.busy ? 'text-[#a35a00] dark:text-div-orange' : undefined} />
          <Stat label="have room" value={stats.room} />
          <Stat label="out all sprint" value={stats.out} />
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center [&>[data-slot=search-select]]:w-full sm:[&>[data-slot=search-select]]:w-fit">
        <SearchSelect aria-label="Region" value={region} onChange={(e) => setRegion(e.target.value as Region | '')} className="rounded-full">
          <SearchSelectOption value="">All regions</SearchSelectOption>
          {REGION_ORDER.map((r) => (
            <SearchSelectOption key={r} value={r}>
              {r}
            </SearchSelectOption>
          ))}
        </SearchSelect>
        <SearchSelect aria-label="Skill" value={workType} onChange={(e) => setWorkType(e.target.value as WorkType | '')} className="rounded-full">
          <SearchSelectOption value="">All skills</SearchSelectOption>
          {WORK_TYPES.filter((w) => w !== 'No Travel').map((w) => (
            <SearchSelectOption key={w} value={w}>
              {w}
            </SearchSelectOption>
          ))}
        </SearchSelect>
        <div className="col-span-2 sm:ml-auto">
          <HeatLegend />
        </div>
      </div>
      </ScheduleHeader>

      {isLoading || !data ? <Skeleton className="h-[28rem] rounded-3xl" /> : <HeatMap data={data} />}

      {next && <FindFree defaultRange={{ start: next.start, end: next.end }} />}
    </div>
  )
}
