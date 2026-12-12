import { useState } from 'react'
import { Link } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { UserAvatar } from '@/components/UserAvatar'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import type { UtilizationCell, UtilizationReport } from '@/data/api'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { ScheduleTabs } from '@/features/schedule/ScheduleTabs'
import { useUtilization } from './hooks'
import { hrs } from './parts'

/** Status colors mean something: orange well under target, red over a sustainable week. */
export function utilizationTone(pct: number | null, target: number): 'none' | 'low' | 'ok' | 'high' {
  if (pct === null) return 'none'
  if (pct > 115) return 'high'
  if (pct < target - 20) return 'low'
  return 'ok'
}

const TONE: Record<ReturnType<typeof utilizationTone>, string> = {
  none: 'text-muted-foreground',
  low: 'bg-div-orange/10 text-[#a35a00] ring-1 ring-div-orange/40 ring-inset dark:text-div-orange',
  ok: 'bg-div-blue/10 text-foreground',
  high: 'bg-div-red/10 text-div-red ring-1 ring-div-red/50 ring-inset',
}

function Cell({ c, target, view }: { c: UtilizationCell; target: number; view: 'pct' | 'hours' }) {
  const tone = utilizationTone(c.utilizationPct, target)
  const title =
    c.actualProjectHours === null
      ? `${hrs(c.bookedHours)} h booked, timesheet ${c.status.toLowerCase()}`
      : `${hrs(c.actualProjectHours)} project hours of ${hrs(c.capacityHours)} available, ${hrs(c.bookedHours)} booked`
  return (
    <div data-testid="util-cell" data-tone={tone} title={title} className={cn('flex h-10 flex-col items-center justify-center rounded-lg text-xs tabular-nums', TONE[tone])}>
      {c.actualProjectHours === null ? (
        <>
          <span className="font-medium">{c.capacityHours === 0 ? 'Out' : '-'}</span>
          <span className="text-[10px] text-muted-foreground">{hrs(c.bookedHours)} booked</span>
        </>
      ) : (
        <>
          <span className="font-semibold">{view === 'pct' ? `${c.utilizationPct ?? 0}%` : `${hrs(c.actualProjectHours)} h`}</span>
          <span className="text-[10px] text-muted-foreground">{view === 'pct' ? `${hrs(c.actualProjectHours)} of ${hrs(c.bookedHours)} h` : `${hrs(c.bookedHours)} booked`}</span>
        </>
      )}
    </div>
  )
}

/** Booked hours from the board next to actual hours from timesheets, person by week. */
export function UtilizationPage() {
  const { data, isLoading } = useUtilization()
  const [view, setView] = useState<'pct' | 'hours'>('pct')
  return (
    <div className="space-y-4">
      <PageHeader
        title="Utilization"
        description="Actual project hours from approved and submitted timesheets, against capacity after holidays and PTO."
        actions={<ScheduleTabs />}
      />
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <div className="flex rounded-lg border bg-card p-0.5" role="group" aria-label="Show">
          {(
            [
              ['pct', 'Percent'],
              ['hours', 'Hours'],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => setView(v)}
              className={cn('rounded-md px-3 py-1 text-sm font-medium text-muted-foreground', view === v && 'bg-div-navy text-white dark:bg-accent')}
            >
              {label}
            </button>
          ))}
        </div>
        {data && <span className="text-muted-foreground">Target {data.targetPct}% billable. Orange is well under, red is over a sustainable week.</span>}
        <Link to="/timesheets/approvals" className="ml-auto text-div-blue-deep underline-offset-2 hover:underline dark:text-div-blue">
          Timesheet approvals
        </Link>
      </div>
      {isLoading || !data ? <Skeleton className="h-96 rounded-xl" /> : <UtilizationTable data={data} view={view} />}
    </div>
  )
}

function UtilizationTable({ data, view }: { data: UtilizationReport; view: 'pct' | 'hours' }) {
  return (
    <Card className="overflow-x-auto py-0" role="region" aria-label="Utilization by person and week">
      <table className="w-full border-separate border-spacing-0 text-sm">
        <thead>
          <tr className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
            <th className="sticky left-0 z-10 min-w-44 border-b bg-card px-4 py-2 text-left">Person</th>
            {data.weeks.map((w, i) => (
              <th key={w} className="min-w-20 border-b px-1 py-2 text-center">
                {formatDate(w, 'MMM d')}
                {i === data.weeks.length - 1 && <span className="block font-normal normal-case">this week</span>}
              </th>
            ))}
            <th className="min-w-20 border-b px-3 py-2 text-right">Average</th>
          </tr>
        </thead>
        <tbody>
          <tr className="bg-muted/40">
            <th className="sticky left-0 z-10 border-b bg-muted px-4 py-2 text-left font-semibold">Team</th>
            {data.totals.map((t) => (
              <td key={t.weekStart} className="border-b px-1 py-2 text-center text-xs font-semibold tabular-nums">
                {t.utilizationPct === null ? <span className="font-normal text-muted-foreground">{hrs(t.bookedHours)} booked</span> : `${t.utilizationPct}%`}
              </td>
            ))}
            <td className="border-b px-3 py-2 text-right text-xs font-semibold tabular-nums">
              {(() => {
                const counted = data.totals.filter((t) => t.utilizationPct !== null)
                const cap = counted.reduce((s, t) => s + t.capacityHours, 0)
                return cap ? `${Math.round((counted.reduce((s, t) => s + t.actualProjectHours, 0) / cap) * 100)}%` : '-'
              })()}
            </td>
          </tr>
          {data.rows.map((r) => (
            <tr key={r.user.id}>
              <th className="sticky left-0 z-10 border-b bg-card px-4 py-1.5 text-left font-normal">
                <Link to={`/schedule?q=${encodeURIComponent(r.user.name)}`} className="flex items-center gap-2 hover:underline">
                  <UserAvatar user={r.user} className="size-6 text-[9px]" />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{r.user.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">{r.user.title}</span>
                  </span>
                </Link>
              </th>
              {r.cells.map((c) => (
                <td key={c.weekStart} className="border-b px-1 py-1.5">
                  <Cell c={c} target={data.targetPct} view={view} />
                </td>
              ))}
              <td className="border-b px-3 py-1.5 text-right font-semibold tabular-nums">{r.utilizationPct === null ? '-' : `${r.utilizationPct}%`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  )
}
