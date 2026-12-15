import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { UserAvatar } from '@/components/UserAvatar'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { canViewPortfolio, getPortfolioForecast, type SlipLevel } from '@/data/api'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { projectRefOf } from '@/lib/projectRef'

const LEVEL_TONE: Record<SlipLevel, string> = {
  'Likely to slip': 'bg-div-red/15 text-div-red dark:bg-div-red dark:text-white',
  Watch: 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange',
  'On plan': 'bg-div-capri/15 text-[#00776f] dark:text-div-capri',
}

/** Cell tint by free share of the group: more free is a stronger blue */
function cellTone(free: number, people: number) {
  const share = people ? free / people : 0
  if (share >= 0.5) return 'bg-div-blue/30 text-div-navy dark:text-white'
  if (share >= 0.25) return 'bg-div-blue/15 text-div-navy dark:text-white'
  if (free >= 0.5) return 'bg-div-blue/5 text-foreground'
  return 'text-muted-foreground'
}

/** /forecast: next quarter's free capacity by skill, and which projects are trending late */
export function ForecastPage() {
  const { data, isLoading } = useQuery({ queryKey: ['portfolio-forecast'], queryFn: getPortfolioForecast })
  if (!canViewPortfolio()) return <p className="text-sm text-muted-foreground">The forecast is for directors and admins.</p>
  return (
    <div className="grid gap-4">
      <PageHeader
        title="Forecast"
        description="Next quarter at a glance: who has room, which skills run short, and which jobs are trending past their date."
      />
      {isLoading || !data ? (
        <Skeleton className="h-96 rounded-xl" />
      ) : (
        <>
          <Card className="gap-0 py-0">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b px-4 py-3">
              <div className="text-sm font-semibold">Free capacity by skill, next 13 weeks</div>
              <div className="text-xs text-muted-foreground">
                People free for the week, after bookings, holidays and PTO. Bookings thin out past six weeks, so later weeks read high.
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-xs">
                <thead>
                  <tr className="text-muted-foreground">
                    <th className="sticky left-0 bg-card px-4 py-2 text-left font-medium">Skill</th>
                    {data.weeks.map((w) => (
                      <th key={w} className="px-1 py-2 text-center font-medium whitespace-nowrap">
                        {formatDate(w, 'MMM d')}
                      </th>
                    ))}
                    <th className="px-3 py-2 text-right font-medium">Avg</th>
                  </tr>
                </thead>
                <tbody>
                  {data.skills.map((s) => (
                    <tr key={s.key} className="border-t">
                      <th className="sticky left-0 bg-card px-4 py-2 text-left font-medium whitespace-nowrap">
                        {s.label} <span className="font-normal text-muted-foreground">({s.people})</span>
                      </th>
                      {s.weeks.map((c) => (
                        <td key={c.weekStart} className="p-0.5">
                          <div
                            className={cn('rounded-md py-1.5 text-center font-mono tabular-nums', cellTone(c.freeFte, c.people))}
                            title={`${c.freeFte} of ${c.people} free`}
                          >
                            {c.freeFte ? c.freeFte.toFixed(1) : '0'}
                          </div>
                        </td>
                      ))}
                      <td className={cn('px-3 text-right font-mono font-semibold tabular-nums', s.avgFree < 1 && 'text-div-red')}>
                        {s.avgFree.toFixed(1)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <div className="grid items-start gap-4 lg:grid-cols-[1fr_360px]">
            <Card className="gap-0 py-0">
              <div className="border-b px-4 py-3 text-sm font-semibold">Projects by forecast completion</div>
              <ul className="divide-y">
                {data.projects.map((p) => (
                  <li key={p.id} className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link to={`/projects/${projectRefOf(p.id)}`} className="text-sm font-semibold hover:underline">
                        <span className="font-mono text-xs font-normal text-muted-foreground">{p.code}</span> {p.name}
                      </Link>
                      <span className={cn('ml-auto rounded-md px-2 py-0.5 text-xs font-medium', LEVEL_TONE[p.level])}>{p.level}</span>
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      Plan {formatDate(p.planned, 'MMM d')}, forecast{' '}
                      <span className={cn(p.slipDays > 0 && 'font-semibold text-foreground')}>{formatDate(p.forecast, 'MMM d')}</span>
                      {p.slipDays > 0 && ` (${p.slipDays} days late)`}
                    </div>
                    {p.reasons.length > 0 && (
                      <ul className="mt-1.5 grid gap-0.5 text-xs text-muted-foreground">
                        {p.reasons.slice(0, 3).map((r) => (
                          <li key={r}>{r}</li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
            <Card className="gap-0 py-0">
              <div className="border-b px-4 py-3 text-sm font-semibold">Most room next quarter</div>
              <ul className="divide-y">
                {data.freePeople.slice(0, 10).map((p) => (
                  <li key={p.user.id} className="flex items-center gap-3 px-4 py-2.5">
                    <UserAvatar user={p.user} className="size-7 text-[10px]" />
                    <div className="min-w-0 flex-1">
                      <Link to={`/schedule?q=${encodeURIComponent(p.user.name)}`} className="block truncate text-sm font-medium hover:underline">
                        {p.user.name}
                      </Link>
                      <div className="truncate text-xs text-muted-foreground">
                        {p.user.title}
                        {p.firstOpenWeek && `, open from ${formatDate(p.firstOpenWeek, 'MMM d')}`}
                      </div>
                    </div>
                    <div className="text-right font-mono text-sm tabular-nums">
                      {p.freeDays}
                      <div className="text-[10px] text-muted-foreground">days</div>
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        </>
      )}
    </div>
  )
}
