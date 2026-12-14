import { Mail } from 'lucide-react'
import { featureOn } from '@/app/features'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Skeleton } from '@/components/ui/skeleton'
import { loadTone } from '@/data/api'
import { WORK_TYPES, type Region, type WorkType } from '@/data/types'
import { cn } from '@/lib/utils'
import { REGION_ORDER } from '../layout'
import { ScheduleTabs } from '../ScheduleTabs'
import { FindFree } from './FindFree'
import { HeatLegend, HeatMap } from './HeatMap'
import { useHeatMap, useQueueSummaries } from './hooks'

function Stat({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <Card className="gap-0 rounded-2xl py-0">
      <CardContent className="px-4 py-2.5 sm:py-3">
        <div className={cn('font-display text-xl font-bold tabular-nums sm:text-2xl', tone)}>{value}</div>
        <div className="text-xs text-muted-foreground">{label}</div>
      </CardContent>
    </Card>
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
      <PageHeader
        title="Team capacity"
        highlight="capacity"
        description="Load by sprint for everyone on the schedule. Spot over booking before the sprint starts."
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
      />
      <ScheduleTabs />

      {stats && next && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label={`Over booked in Sprint ${next.number}`} value={stats.over} tone={stats.over ? 'text-div-red' : undefined} />
          <Stat label={`Over 80% in Sprint ${next.number}`} value={stats.busy} tone={stats.busy ? 'text-[#a35a00] dark:text-div-orange' : undefined} />
          <Stat label={`Have room in Sprint ${next.number}`} value={stats.room} tone="text-div-blue-deep dark:text-div-blue" />
          <Stat label={`Out all of Sprint ${next.number}`} value={stats.out} />
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center [&>[data-slot=native-select-wrapper]]:w-full sm:[&>[data-slot=native-select-wrapper]]:w-fit">
        <NativeSelect aria-label="Region" value={region} onChange={(e) => setRegion(e.target.value as Region | '')} className="rounded-full">
          <NativeSelectOption value="">All regions</NativeSelectOption>
          {REGION_ORDER.map((r) => (
            <NativeSelectOption key={r} value={r}>
              {r}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Skill" value={workType} onChange={(e) => setWorkType(e.target.value as WorkType | '')} className="rounded-full">
          <NativeSelectOption value="">All skills</NativeSelectOption>
          {WORK_TYPES.map((w) => (
            <NativeSelectOption key={w} value={w}>
              {w}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <div className="col-span-2 sm:ml-auto">
          <HeatLegend />
        </div>
      </div>

      {isLoading || !data ? <Skeleton className="h-[28rem] rounded-3xl" /> : <HeatMap data={data} />}

      {next && <FindFree defaultRange={{ start: next.start, end: next.end }} />}
    </div>
  )
}
