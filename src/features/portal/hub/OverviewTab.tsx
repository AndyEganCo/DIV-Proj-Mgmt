import { ArrowRight, CalendarCheck, Mail, Phone } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import type { PortalOverview, PortalPhoto, PortalTeamMember, WaitingItem } from '@/data/api'
import { daysPast, formatDate } from '@/lib/dates'
import { HealthBadge } from '@/features/status-report/parts'
import { PersonChip } from '../components'
import { usePortalOverview } from '../hooks'
import { Bar, Empty, MILESTONE_TONE, PhotoDialog, PhotoGrid, Section, shortDate, Tag } from './parts'
import { projectRefOf } from '@/lib/projectRef'

const KIND_LABEL: Record<WaitingItem['kind'], string> = {
  signOff: 'Sign off',
  changeOrder: 'Change order',
  rfi: 'Question for you',
  invite: 'Access request',
  closeout: 'Closeout signature',
}

export function WaitingList({ items, limit }: { items: WaitingItem[]; limit?: number }) {
  if (!items.length)
    return (
      <div className="flex items-center gap-3 rounded-lg bg-div-capri/10 px-4 py-3 text-sm">
        <CalendarCheck className="size-5 shrink-0 text-[#00776f] dark:text-div-capri" />
        Nothing is waiting on you right now. We will email you when something is.
      </div>
    )
  const shown = limit ? items.slice(0, limit) : items
  return (
    <ul className="grid gap-2">
      {shown.map((w, n) => {
        const late = w.dueDate ? daysPast(w.dueDate) : 0
        return (
          <li key={`${w.kind}-${w.id}`} className="flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Tag tone="waiting">{KIND_LABEL[w.kind]}</Tag>
                <span className="font-mono text-muted-foreground">{w.ref}</span>
                {late > 0 ? (
                  <Tag tone="late">{late}d past due</Tag>
                ) : w.dueDate ? (
                  <span className="text-muted-foreground">Due {shortDate(w.dueDate)}</span>
                ) : (
                  <span className="text-muted-foreground">Since {shortDate(w.since)}</span>
                )}
              </div>
              <div className="mt-1 font-medium">{w.title}</div>
              <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">{w.ask}</p>
            </div>
            <Button asChild size="sm" variant={n === 0 ? 'default' : 'outline'} className="shrink-0">
              <Link to={w.link}>{w.kind === 'rfi' ? 'Answer' : w.kind === 'closeout' ? 'Sign' : 'Review'}</Link>
            </Button>
          </li>
        )
      })}
    </ul>
  )
}

export function TeamList({ team }: { team: PortalTeamMember[] }) {
  return (
    <ul className="grid gap-3">
      {team.map((m) => (
        <li key={m.email} className="flex items-center gap-3">
          <PersonChip name={m.name} color={m.avatarColor} className="size-9" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold">{m.name}</div>
            <div className="truncate text-xs text-muted-foreground">{m.role}</div>
          </div>
          <div className="flex shrink-0 gap-1">
            {m.phone && (
              <Button asChild variant="ghost" size="icon" className="size-8" aria-label={`Call ${m.name}`}>
                <a href={`tel:${m.phone}`}>
                  <Phone />
                </a>
              </Button>
            )}
            <Button asChild variant="ghost" size="icon" className="size-8" aria-label={`Email ${m.name}`}>
              <a href={`mailto:${m.email}`}>
                <Mail />
              </a>
            </Button>
          </div>
        </li>
      ))}
    </ul>
  )
}

function Progress({ data, projectId }: { data: PortalOverview; projectId: string }) {
  const s = data.schedule
  const next = s.milestones.filter((m) => m.state !== 'Complete').slice(0, 3)
  return (
    <Section
      title="Progress"
      action={
        <Link to={`/portal/projects/${projectRefOf(projectId)}?tab=schedule`} className="text-sm font-medium text-link hover:underline">
          Full schedule
        </Link>
      }
    >
      <div className="flex items-end justify-between gap-3">
        <div>
          <div className="font-display text-3xl font-bold tabular-nums">{s.percentComplete}%</div>
          <div className="text-xs text-muted-foreground">of the project complete</div>
        </div>
        {s.health && <HealthBadge status={s.health} />}
      </div>
      <Bar value={s.percentComplete} />
      <ul className="mt-1 grid gap-2.5">
        {next.map((m) => (
          <li key={m.id} className="text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate font-medium">{m.name}</span>
              <Tag tone={MILESTONE_TONE[m.state]}>{m.state}</Tag>
            </div>
            <div className="mt-0.5 text-xs text-muted-foreground">
              {shortDate(m.start)} to {shortDate(m.target)}
              {m.slipDays > 0 && `, ${m.slipDays} days later than planned`}
            </div>
          </li>
        ))}
      </ul>
    </Section>
  )
}

/** /portal/projects/:id, the overview: what needs you, how it is going, what happened on site. */
export function OverviewTab({ projectId }: { projectId: string }) {
  const { data, isLoading } = usePortalOverview(projectId)
  const [photo, setPhoto] = useState<PortalPhoto | null>(null)
  if (isLoading || !data) return <Skeleton className="h-64 rounded-xl" />
  const client = data.audience === 'client'
  const tab = (t: string) => `/portal/projects/${projectRefOf(projectId)}?tab=${t}`

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="grid min-w-0 content-start gap-4">
        {client && (
          <Section title="Waiting on you" count={data.waiting.length}>
            <WaitingList items={data.waiting} limit={4} />
            {data.waiting.length > 4 && (
              <Link to={tab('decisions')} className="inline-flex items-center gap-1 text-sm font-medium text-link hover:underline">
                See all {data.waiting.length} <ArrowRight className="size-3.5" />
              </Link>
            )}
          </Section>
        )}
        <Section
          title="Latest from the site"
          action={
            <Link to={tab('site')} className="text-sm font-medium text-link hover:underline">
              All site updates
            </Link>
          }
        >
          {data.lastSiteDay ? (
            <>
              <p className="text-sm text-muted-foreground">
                {formatDate(data.lastSiteDay.date, 'EEEE, MMM d')}. {data.lastSiteDay.crew} people on site.
              </p>
              <ul className="grid gap-1 text-sm">
                {data.lastSiteDay.work.map((w) => (
                  <li key={w} className="flex gap-2">
                    <span className="mt-2 size-1 shrink-0 rounded-full bg-div-blue" aria-hidden />
                    {w}
                  </li>
                ))}
              </ul>
              {data.recentPhotos.length > 0 && <PhotoGrid photos={data.recentPhotos} onOpen={setPhoto} className="sm:grid-cols-6" />}
            </>
          ) : (
            <Empty>Daily updates start when the crew is on site.</Empty>
          )}
        </Section>
        {client && data.latestReport && (
          <Section title={`Weekly report, week of ${shortDate(data.latestReport.weekOf)}`} action={<HealthBadge status={data.latestReport.overall} />}>
            <p className="text-sm leading-relaxed">{data.latestReport.summary}</p>
            {data.latestReport.needFromClient.length > 0 && (
              <div className="rounded-lg bg-muted/60 p-3">
                <div className="text-xs font-semibold text-muted-foreground">What we need from you</div>
                <ul className="mt-1 grid gap-1 text-sm">
                  {data.latestReport.needFromClient.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
              </div>
            )}
          </Section>
        )}
        {!client && (
          <Section title="Next three weeks">
            <Lookahead items={data.schedule.lookahead.slice(0, 6)} />
          </Section>
        )}
      </div>
      <div className="grid min-w-0 content-start gap-4">
        <Progress data={data} projectId={projectId} />
        <Section title="Your Diversified team">
          <TeamList team={data.team} />
        </Section>
      </div>
      <PhotoDialog photo={photo} onClose={() => setPhoto(null)} />
    </div>
  )
}

export function Lookahead({ items }: { items: PortalOverview['schedule']['lookahead'] }) {
  if (!items.length) return <Empty>Nothing scheduled in the next three weeks.</Empty>
  return (
    <ul className="grid divide-y">
      {items.map((t) => (
        <li key={t.id} className="flex items-center gap-3 py-2.5">
          <div className="w-20 shrink-0 text-xs text-muted-foreground tabular-nums">
            {shortDate(t.start)}
            {!t.isMilestone && t.finish !== t.start && (
              <>
                <br />
                to {shortDate(t.finish)}
              </>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium">{t.name}</div>
            <div className="text-xs text-muted-foreground">{t.phase}</div>
          </div>
          {t.isMilestone ? <Tag tone="info">Milestone</Tag> : t.percentComplete > 0 && <span className="text-xs text-muted-foreground tabular-nums">{t.percentComplete}%</span>}
        </li>
      ))}
    </ul>
  )
}
