import { useState } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import type { PortalPhoto } from '@/data/api'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { HealthBadge } from '@/features/status-report/parts'
import { usePortalSchedule, usePortalSiteUpdates } from '../hooks'
import { Lookahead } from './OverviewTab'
import { Bar, Empty, MILESTONE_TONE, PhotoDialog, PhotoGrid, Section, shortDate, Tag } from './parts'

/** Milestones, phases and the three week lookahead, in plain words. */
export function ScheduleTab({ projectId }: { projectId: string }) {
  const { data, isLoading } = usePortalSchedule(projectId)
  if (isLoading || !data) return <Skeleton className="h-64 rounded-xl" />
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="grid min-w-0 content-start gap-4">
        <Section title="Milestones" action={data.health && <HealthBadge status={data.health} />}>
          <ol className="relative grid gap-0">
            {data.milestones.map((m, i) => (
              <li key={m.id} className="relative flex gap-3 pb-4 last:pb-0">
                <div className="flex flex-col items-center">
                  <span
                    className={cn(
                      'mt-1 size-3 shrink-0 rounded-full border-2',
                      m.state === 'Complete' ? 'border-div-capri bg-div-capri' : m.state === 'Not started' ? 'border-muted-foreground/40 bg-card' : 'border-div-blue bg-card',
                    )}
                    aria-hidden
                  />
                  {i < data.milestones.length - 1 && <span className="w-px flex-1 bg-border" aria-hidden />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{m.name}</span>
                    <Tag tone={MILESTONE_TONE[m.state]}>{m.state}</Tag>
                  </div>
                  <div className="mt-0.5 text-xs text-muted-foreground">
                    {formatDate(m.start, 'MMM d')} to {formatDate(m.target, 'MMM d, yyyy')}
                    {m.slipDays > 0 && <span className="text-div-red">, {m.slipDays} days later than planned</span>}
                  </div>
                  {m.percentComplete > 0 && m.percentComplete < 100 && <Bar value={m.percentComplete} className="mt-2 max-w-xs" tone={m.state === 'Behind' ? 'late' : undefined} />}
                </div>
              </li>
            ))}
          </ol>
        </Section>
        <Section title="Next three weeks">
          <Lookahead items={data.lookahead} />
        </Section>
      </div>
      <div className="grid min-w-0 content-start gap-4">
        <Section title="By phase">
          <ul className="grid gap-3">
            {data.phases.map((p) => (
              <li key={p.phase}>
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="font-medium">{p.label}</span>
                  <span className="text-xs text-muted-foreground tabular-nums">{p.percentComplete}%</span>
                </div>
                <Bar value={p.percentComplete} className="mt-1" />
                <div className="mt-1 text-xs text-muted-foreground">
                  {shortDate(p.start)} to {shortDate(p.finish)}
                </div>
              </li>
            ))}
          </ul>
        </Section>
        <p className="px-1 text-xs text-muted-foreground">Dates come from the schedule your project manager keeps. They update here as soon as the plan changes.</p>
      </div>
    </div>
  )
}

/** Signed daily logs with photos, and the weekly reports. */
export function SiteTab({ projectId }: { projectId: string }) {
  const { data, isLoading } = usePortalSiteUpdates(projectId)
  const [photo, setPhoto] = useState<PortalPhoto | null>(null)
  if (isLoading || !data) return <Skeleton className="h-64 rounded-xl" />
  const photos = data.days.flatMap((d) => d.photos)
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="grid min-w-0 content-start gap-4">
        <Section title="Photos" count={photos.length}>
          {photos.length ? <PhotoGrid photos={photos} onOpen={setPhoto} /> : <Empty>Photos from the crew show up here.</Empty>}
        </Section>
        <Section title="Daily log" count={data.days.length}>
          {data.days.length === 0 ? (
            <Empty>Daily updates start when the crew is on site.</Empty>
          ) : (
            <ol className="grid divide-y">
              {data.days.map((d) => (
                <li key={d.id} className="py-3 first:pt-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-medium">{formatDate(d.date, 'EEEE, MMM d')}</span>
                    <span className="text-xs text-muted-foreground">
                      {d.crew} on site, {d.hours} hours
                    </span>
                  </div>
                  <ul className="mt-1 grid gap-0.5 text-sm">
                    {d.work.map((w, n) => (
                      <li key={n}>
                        <span className="font-medium">{w.area}:</span> <span className="text-muted-foreground">{w.description}</span>
                      </li>
                    ))}
                    {d.deliveries.map((x, n) => (
                      <li key={`d${n}`} className="text-muted-foreground">
                        <span className="font-medium text-foreground">Delivered:</span> {x}
                      </li>
                    ))}
                  </ul>
                  {d.photos.length > 0 && <PhotoGrid photos={d.photos} onOpen={setPhoto} className="mt-2 grid-cols-4 sm:grid-cols-6" />}
                </li>
              ))}
            </ol>
          )}
        </Section>
      </div>
      <div className="grid min-w-0 content-start gap-4">
        {data.reports.length > 0 && (
          <Section title="Weekly reports" count={data.reports.length}>
            <ul className="grid gap-3">
              {data.reports.map((r, i) => (
                <li key={r.id}>
                  <details open={i === 0} className="group rounded-lg border p-3">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-medium">
                      Week of {shortDate(r.weekOf)}
                      <HealthBadge status={r.overall} />
                    </summary>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{r.summary}</p>
                    {r.completed.length > 0 && <ReportList title="Done" items={r.completed} />}
                    {r.lookingAhead.length > 0 && <ReportList title="Next" items={r.lookingAhead} />}
                    {r.needFromClient.length > 0 && <ReportList title="Needed from you" items={r.needFromClient} />}
                  </details>
                </li>
              ))}
            </ul>
          </Section>
        )}
        <p className="px-1 text-xs text-muted-foreground">From the crew's signed daily logs. Your project manager sends a report every week.</p>
      </div>
      <PhotoDialog photo={photo} onClose={() => setPhoto(null)} />
    </div>
  )
}

function ReportList({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="mt-2">
      <div className="text-xs font-semibold text-muted-foreground">{title}</div>
      <ul className="mt-0.5 grid gap-0.5 text-sm">
        {items.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
    </div>
  )
}
