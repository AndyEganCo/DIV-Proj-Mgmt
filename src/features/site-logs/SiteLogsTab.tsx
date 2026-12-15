import { Camera, ChevronLeft, ChevronRight, Package, ShieldAlert, Users } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { lowerFirst, weekStartOf, type SiteLogListItem, type SiteWeekRollup } from '@/data/api'
import { formatDate, shiftISO, todayISO } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { useCanWriteSiteLogs, useSiteLogs, useSiteWeek } from './hooks'
import { LogStatusBadge, LostHours, TodayLogButton } from './parts'
import { useProjectId } from '@/features/projects/ProjectRefRoute'
import { projectRefOf } from '@/lib/projectRef'

/**
 * /projects/:projectId/logs: the install lead's daily logs as a timeline, and
 * a weekly rollup of crew hours, work by area, lost time and deliveries.
 */
export function SiteLogsTab() {
  const projectId = useProjectId() ?? ''
  const [params, setParams] = useSearchParams()
  const view = params.get('view') === 'week' ? 'week' : 'timeline'
  const weekOf = weekStartOf(params.get('week') ?? todayISO())
  const { data: canWrite } = useCanWriteSiteLogs(projectId)

  const set = (next: Record<string, string | null>) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p)
        Object.entries(next).forEach(([k, v]) => (v ? n.set(k, v) : n.delete(k)))
        return n
      },
      { replace: true },
    )

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg border p-0.5" role="tablist" aria-label="Daily log view">
          {(['timeline', 'week'] as const).map((v) => (
            <button
              key={v}
              role="tab"
              aria-selected={view === v}
              onClick={() => set({ view: v === 'week' ? 'week' : null })}
              className={cn('rounded-md px-3 py-1 text-sm font-medium', view === v ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:text-foreground')}
            >
              {v === 'timeline' ? 'Timeline' : 'Weekly rollup'}
            </button>
          ))}
        </div>
        {canWrite && <TodayLogButton projectId={projectId} />}
      </div>
      {view === 'timeline' ? (
        <Timeline projectId={projectId} onWeek={(w) => set({ view: 'week', week: w })} />
      ) : (
        <WeekRollup projectId={projectId} weekOf={weekOf} onWeek={(w) => set({ week: w })} />
      )}
    </div>
  )
}

function Timeline({ projectId, onWeek }: { projectId: string; onWeek: (weekOf: string) => void }) {
  const { data: logs, isLoading } = useSiteLogs(projectId)
  if (isLoading) return <Skeleton className="h-64 rounded-xl" />
  if (!logs?.length)
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-muted-foreground">No daily logs yet. The install lead starts one from the site each day.</CardContent>
      </Card>
    )
  const weeks = new Map<string, SiteLogListItem[]>()
  logs.forEach((l) => {
    const w = weekStartOf(l.date)
    weeks.set(w, [...(weeks.get(w) ?? []), l])
  })
  return (
    <div className="space-y-6">
      {[...weeks.entries()].map(([w, items]) => {
        const hours = items.filter((i) => i.status === 'signed').reduce((s, i) => s + i.crewHours, 0)
        const lost = items.filter((i) => i.status === 'signed').reduce((s, i) => s + i.delayHours, 0)
        return (
          <section key={w} aria-label={`Week of ${formatDate(w, 'MMM d')}`}>
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3">
              <h2 className="font-display text-sm font-semibold">Week of {formatDate(w, 'MMM d')}</h2>
              <button className="text-xs text-div-blue-deep hover:underline dark:text-div-blue" onClick={() => onWeek(w)}>
                {hours} crew hours{lost > 0 ? `, ${lost} lost` : ''}. Weekly rollup
              </button>
            </div>
            <ol className="space-y-2">
              {items.map((l) => (
                <li key={l.id}>
                  <LogCard projectId={projectId} log={l} />
                </li>
              ))}
            </ol>
          </section>
        )
      })}
    </div>
  )
}

function LogCard({ projectId, log }: { projectId: string; log: SiteLogListItem }) {
  return (
    <Link
      to={`/projects/${projectRefOf(projectId)}/logs/${log.id}`}
      className="flex gap-3 rounded-xl border bg-card p-3 transition-colors hover:bg-muted/40 sm:p-4"
      aria-label={`Daily log for ${formatDate(log.date, 'EEEE, MMM d')}`}
    >
      <div className="w-12 shrink-0 text-center">
        <div className="text-xs font-medium text-muted-foreground uppercase">{formatDate(log.date, 'EEE')}</div>
        <div className="font-display text-xl font-semibold tabular-nums">{formatDate(log.date, 'd')}</div>
      </div>
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <LogStatusBadge status={log.status} />
          <LostHours hours={log.delayHours} />
          {log.weather && <span className="text-xs text-muted-foreground">{log.weather}</span>}
          <span className="text-xs text-muted-foreground">· {log.authorName}</span>
        </div>
        <p className="line-clamp-2 text-sm">
          {log.areas.length > 0 && <span className="font-medium">{log.areas.join(', ')}. </span>}
          <span className="text-muted-foreground">{log.workSummary || 'No work entered yet.'}</span>
        </p>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <Users className="size-3.5" aria-hidden /> {log.crewCount} on site, {log.crewHours} h
          </span>
          {log.deliveries > 0 && (
            <span className="inline-flex items-center gap-1">
              <Package className="size-3.5" aria-hidden /> {log.deliveries} {log.deliveries === 1 ? 'delivery' : 'deliveries'}
            </span>
          )}
          {log.photos > 0 && (
            <span className="inline-flex items-center gap-1">
              <Camera className="size-3.5" aria-hidden /> {log.photos}
            </span>
          )}
          {log.incidents > 0 && (
            <span className="inline-flex items-center gap-1 text-div-red">
              <ShieldAlert className="size-3.5" aria-hidden /> {log.incidents} incident{log.incidents === 1 ? '' : 's'}
            </span>
          )}
        </div>
      </div>
      {log.thumb && <img src={log.thumb} alt="" className="hidden size-16 shrink-0 rounded-lg border object-cover sm:block" />}
    </Link>
  )
}

export function WeekRollup({ projectId, weekOf, onWeek }: { projectId: string; weekOf: string; onWeek: (weekOf: string) => void }) {
  const { data: week, isLoading } = useSiteWeek(projectId, weekOf)
  const thisWeek = weekStartOf(todayISO())
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Button variant="outline" size="icon-sm" aria-label="Previous week" onClick={() => onWeek(shiftISO(weekOf, -7))}>
          <ChevronLeft />
        </Button>
        <h2 className="font-display text-base font-semibold">
          Week of {formatDate(weekOf, 'MMM d')} to {formatDate(shiftISO(weekOf, 4), 'MMM d')}
        </h2>
        <Button variant="outline" size="icon-sm" aria-label="Next week" disabled={weekOf >= thisWeek} onClick={() => onWeek(shiftISO(weekOf, 7))}>
          <ChevronRight />
        </Button>
      </div>
      {isLoading || !week ? <Skeleton className="h-64 rounded-xl" /> : <RollupBody projectId={projectId} week={week} />}
    </div>
  )
}

function RollupBody({ projectId, week }: { projectId: string; week: SiteWeekRollup }) {
  return (
    <>
      <ol className="grid grid-cols-5 gap-1.5" aria-label="Days this week">
        {week.days.slice(0, 5).map((d) => {
          const inner = (
            <>
              <div className="text-xs text-muted-foreground">{formatDate(d.date, 'EEE d')}</div>
              <div className="mt-1 text-sm font-semibold tabular-nums">{d.status ? `${d.crewHours} h` : 'None'}</div>
              <LogStatusBadge status={d.status} className="mt-1 px-1.5 text-[11px]" />
            </>
          )
          return (
            <li key={d.date}>
              {d.logId ? (
                <Link to={`/projects/${projectRefOf(projectId)}/logs/${d.logId}`} className="block rounded-lg border p-2 text-center hover:bg-muted/40">
                  {inner}
                </Link>
              ) : (
                <div className="rounded-lg border border-dashed p-2 text-center">{inner}</div>
              )}
            </li>
          )
        })}
      </ol>
      {week.missingDays.length > 0 && (
        <p className="text-sm text-[#a35a00] dark:text-div-orange">
          No signed log for {week.missingDays.map((d) => formatDate(d, 'EEE MMM d')).join(', ')}.
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Days logged" value={String(week.daysLogged)} />
        <Stat label="Crew hours" value={String(week.crewHours)} detail={`${week.divHours} Div, ${week.subHours} subs`} />
        <Stat label="Hours lost" value={String(week.delayHours)} detail={week.delays[0] ? `Most to ${lowerFirst(week.delays[0].cause)}` : 'No delays'} />
        <Stat label="Deliveries" value={String(week.deliveries.length)} detail={`${week.safety.incidents} safety incidents`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="font-display text-sm">Work completed by area</CardTitle>
          </CardHeader>
          <CardContent>
            {week.work.length === 0 ? (
              <p className="text-sm text-muted-foreground">No signed work this week.</p>
            ) : (
              <ul className="space-y-3">
                {week.work.map((a) => (
                  <li key={a.area}>
                    <div className="text-sm font-medium">{a.area}</div>
                    <ul className="mt-1 space-y-1">
                      {a.entries.map((e, i) => (
                        <li key={i} className="flex gap-2 text-sm text-muted-foreground">
                          <span className="w-12 shrink-0 text-xs tabular-nums">{formatDate(e.date, 'EEE d')}</span>
                          <span>{e.description}</span>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="font-display text-sm">Delays by cause</CardTitle>
            </CardHeader>
            <CardContent>
              {week.delays.length === 0 ? (
                <p className="text-sm text-muted-foreground">No time lost this week.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="pb-1 font-medium">Cause</th>
                      <th className="pb-1 pl-3 text-right font-medium">Times</th>
                      <th className="pb-1 pl-3 text-right font-medium">Hours</th>
                    </tr>
                  </thead>
                  <tbody>
                    {week.delays.map((d) => (
                      <tr key={d.cause} className="border-t align-top">
                        <td className="py-1.5 pr-2">
                          <div className="font-medium">{d.cause}</div>
                          <div className="text-xs text-muted-foreground">{d.notes[d.notes.length - 1]}</div>
                        </td>
                        <td className="py-1.5 text-right tabular-nums">{d.count}</td>
                        <td className="py-1.5 text-right font-semibold tabular-nums">{d.hours}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="font-display text-sm">Crew on site</CardTitle>
            </CardHeader>
            <CardContent>
              <table className="w-full text-sm">
                <tbody>
                  {week.people.map((p) => (
                    <tr key={`${p.name}-${p.company}`} className="border-t first:border-0">
                      <td className="py-1.5 pr-2">
                        <div className="font-medium">{p.name}</div>
                        <div className="text-xs text-muted-foreground">{p.company}</div>
                      </td>
                      <td className="py-1.5 text-right text-xs text-muted-foreground tabular-nums">
                        {p.days} {p.days === 1 ? 'day' : 'days'}
                      </td>
                      <td className="py-1.5 pl-3 text-right font-semibold tabular-nums">{p.hours} h</td>
                    </tr>
                  ))}
                  {week.people.length === 0 && (
                    <tr>
                      <td className="text-sm text-muted-foreground">Nobody logged this week.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="font-display text-sm">Deliveries</CardTitle>
          </CardHeader>
          <CardContent>
            {week.deliveries.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing logged as delivered.</p>
            ) : (
              <ul className="divide-y text-sm">
                {week.deliveries.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-baseline gap-x-2 py-1.5">
                    <span className="w-12 shrink-0 text-xs text-muted-foreground tabular-nums">{formatDate(d.date, 'EEE d')}</span>
                    <span className="font-medium">{d.poNumber || 'Delivery'}</span>
                    <span className="min-w-0 flex-1 text-muted-foreground">{d.description}</span>
                    {d.condition !== 'Good' && <span className="text-xs font-semibold text-div-red">{d.condition}</span>}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="font-display text-sm">Safety</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>
              <span className={cn('font-semibold', week.safety.incidents > 0 && 'text-div-red')}>{week.safety.incidents}</span> incidents reported.
            </p>
            {week.safety.toolboxTalks.length > 0 && (
              <div>
                <div className="text-xs font-medium text-muted-foreground">Toolbox talks</div>
                <ul className="mt-1 space-y-0.5">
                  {week.safety.toolboxTalks.map((t) => (
                    <li key={t.date} className="flex gap-2">
                      <span className="w-12 shrink-0 text-xs text-muted-foreground tabular-nums">{formatDate(t.date, 'EEE d')}</span>
                      {t.topic}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {week.safety.notes.map((n) => (
              <p key={n.date} className="text-muted-foreground">
                {formatDate(n.date, 'EEE d')}: {n.note}
              </p>
            ))}
          </CardContent>
        </Card>
      </div>

      {week.photos.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="font-display text-sm">Photos</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {week.photos.map((p) => (
                <li key={p.id}>
                  <img src={p.url} alt={p.caption || p.name} className="aspect-[4/3] w-full rounded-lg border object-cover" />
                  <div className="mt-1 text-xs text-muted-foreground">
                    {formatDate(p.date, 'EEE d')} · {p.caption || p.name}
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </>
  )
}

function Stat({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="rounded-xl border bg-card p-3 sm:p-4">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="font-display text-2xl font-semibold tabular-nums">{value}</div>
      {detail && <div className="mt-0.5 text-xs text-muted-foreground">{detail}</div>}
    </div>
  )
}
