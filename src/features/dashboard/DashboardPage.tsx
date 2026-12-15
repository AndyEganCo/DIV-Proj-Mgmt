import { AlertTriangle, CheckCircle2, CircleAlert, Lock } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { UserAvatar } from '@/components/UserAvatar'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { canViewPortfolio, type Health, type Milestone, type PortfolioProject, type PortfolioStats } from '@/data/api'
import type { Region } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { STAGE_LABEL } from '@/features/projects/stage'
import { IssueAgingChart, OpenedClosedChart, ShippingExceptionsChart, UtilizationChart } from './charts'
import { usePortfolioStats } from './hooks'
import { projectRefOf } from '@/lib/projectRef'

export function DashboardPage() {
  const allowed = canViewPortfolio()
  const [params, setParams] = useSearchParams()
  const region = (params.get('region') as Region | null) ?? undefined
  const { data, isLoading } = usePortfolioStats({ region }, allowed)

  if (!allowed) {
    return (
      <div className="space-y-6">
        <PageHeader title="Portfolio dashboard" highlight="Portfolio" />
        <Card className="mx-auto max-w-lg rounded-3xl text-center">
          <CardContent className="flex flex-col items-center gap-3 py-10">
            <Lock className="size-8 text-muted-foreground" aria-hidden />
            <p className="font-display font-semibold">The portfolio dashboard is for directors and admins</p>
            <p className="text-sm text-muted-foreground">
              Your projects are on <Link to="/projects" className="text-link hover:underline">Projects</Link> and your open items are on{' '}
              <Link to="/home" className="text-link hover:underline">My work</Link>.
            </p>
          </CardContent>
        </Card>
      </div>
    )
  }

  const setRegion = (r: Region | null) => {
    const next = new URLSearchParams(params)
    if (r) next.set('region', r)
    else next.delete('region')
    setParams(next, { replace: true })
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`Leadership view, as of ${formatDate(data?.today ?? null, 'EEEE, MMM d')}`}
        title="Portfolio dashboard"
        highlight="Portfolio"
        description={data ? headline(data) : 'Loading the portfolio.'}
        className="pb-2"
      />

      <RegionFilter regions={data?.regions ?? []} value={region ?? null} onChange={setRegion} />

      {isLoading || !data ? (
        <div className="grid gap-4">
          <Skeleton className="h-28 rounded-3xl" />
          <Skeleton className="h-80 rounded-3xl" />
        </div>
      ) : (
        <>
          <KpiRow data={data} />
          <PortfolioTable projects={data.projects} />
          <div className="grid gap-6 xl:grid-cols-2">
            <ChartCard title="Issue aging" description="Open issues by status, shaded by how long since they were logged.">
              <IssueAgingChart data={data.issueAging} />
            </ChartCard>
            <ChartCard title="Opened vs closed" description="Issues logged and closed each week, last 12 weeks.">
              <OpenedClosedChart data={data.openedVsClosed} />
            </ChartCard>
            <ChartCard
              title="Engineering utilization"
              description={`Design engineers, programmers and CAD${region ? ` based in ${region}` : ''}, by sprint.`}
              action={<Link to="/schedule" className="text-sm font-medium text-link hover:underline">Team schedule</Link>}
            >
              <UtilizationChart data={data.utilization} />
            </ChartCard>
            <ChartCard
              title="Shipping exceptions"
              description="Open shipments that will miss the date install needs them, by reason."
              action={<Link to="/shipping" className="text-sm font-medium text-link hover:underline">Shipping</Link>}
            >
              <ShippingExceptionsChart counts={data.shippingExceptions} worst={data.worstShipments} />
            </ChartCard>
          </div>
        </>
      )}
    </div>
  )
}

function headline(d: PortfolioStats): string {
  const attention = d.totals.atRisk + d.totals.watch
  const scope = d.region ? ` in ${d.region}` : ''
  if (!d.totals.projects) return `No active projects${scope}.`
  const first = attention
    ? `${attention} of ${d.totals.projects} projects${scope} need attention.`
    : `All ${d.totals.projects} projects${scope} are on track.`
  return `${first} ${d.totals.pastDue} issues past due and ${d.totals.lateShipments} shipments late.`
}

function RegionFilter({ regions, value, onChange }: { regions: Region[]; value: Region | null; onChange: (r: Region | null) => void }) {
  const options: { label: string; value: Region | null }[] = [{ label: 'All regions', value: null }, ...regions.map((r) => ({ label: r, value: r }))]
  return (
    <div role="group" aria-label="Region" className="inline-flex max-w-full flex-wrap gap-0.5 rounded-lg border bg-card p-0.5">
      {options.map((o) => {
        const active = o.value === value
        return (
          <button
            key={o.label}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(o.value)}
            className={cn(
              'rounded-md px-3 py-1 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
              active ? 'bg-div-navy text-white dark:bg-accent' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

function Kpi({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'red' | 'orange' }) {
  return (
    <div className="rounded-2xl border bg-card p-4">
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      <div
        className={cn(
          'font-display mt-1 text-3xl font-bold tabular-nums text-div-navy dark:text-white',
          tone === 'red' && 'text-div-red dark:text-div-red',
          tone === 'orange' && 'text-[#a35a00] dark:text-div-orange',
        )}
      >
        {value}
      </div>
      {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
    </div>
  )
}

function KpiRow({ data }: { data: PortfolioStats }) {
  const t = data.totals
  const current = data.utilization.find((u) => u.current)
  const util = t.utilizationPct
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      <Kpi label="Active projects" value={t.projects} hint={`${t.watch} to watch`} />
      <Kpi label="At risk" value={t.atRisk} tone={t.atRisk ? 'red' : undefined} hint="Health is red" />
      <Kpi label="Open issues" value={t.openIssues} hint="Across every project" />
      <Kpi label="Past due" value={t.pastDue} tone={t.pastDue ? 'red' : undefined} hint="Open and past the due date" />
      <Kpi label="Late shipments" value={t.lateShipments} tone={t.lateShipments ? 'orange' : undefined} hint="Will miss needed by" />
      <Kpi
        label="Engineering load"
        value={util === null ? 'None' : `${util}%`}
        tone={util !== null && util > 100 ? 'orange' : undefined}
        hint={current ? `${current.label}, ends ${formatDate(current.end, 'MMM d')}` : 'No sprint scheduled'}
      />
    </div>
  )
}

const HEALTH: Record<Health, { label: string; icon: typeof CheckCircle2; className: string }> = {
  red: { label: 'At risk', icon: AlertTriangle, className: 'bg-div-red/12 text-div-red dark:bg-div-red/20 dark:text-[#ff6b84]' },
  orange: { label: 'Watch', icon: CircleAlert, className: 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange' },
  green: { label: 'On track', icon: CheckCircle2, className: 'bg-div-capri/15 text-[#00776f] dark:text-div-capri' },
}

function HealthBadge({ health }: { health: Health }) {
  const h = HEALTH[health]
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap', h.className)}>
      <h.icon className="size-3.5" aria-hidden />
      {h.label}
    </span>
  )
}

function MilestoneText({ m }: { m: Milestone | null }) {
  if (!m) return <span className="text-muted-foreground">None set</span>
  const when = m.daysToGo > 0 ? `in ${m.daysToGo} days` : m.daysToGo === 0 ? 'today' : `${-m.daysToGo} days ago`
  return (
    <div>
      <div className="font-medium">{m.label}</div>
      <div className={cn('text-xs text-muted-foreground', m.daysToGo < 0 && 'font-medium text-div-red')}>
        {formatDate(m.date, 'MMM d')}, {when}
      </div>
    </div>
  )
}

function Count({ n, tone }: { n: number; tone?: 'red' | 'orange' }) {
  return (
    <span
      className={cn(
        'tabular-nums',
        n > 0 && tone === 'red' && 'font-semibold text-div-red',
        n > 0 && tone === 'orange' && 'font-semibold text-[#a35a00] dark:text-div-orange',
        n === 0 && 'text-muted-foreground',
      )}
    >
      {n}
    </span>
  )
}

function PortfolioTable({ projects }: { projects: PortfolioProject[] }) {
  return (
    <Card className="rounded-3xl">
      <CardHeader>
        <CardTitle className="font-display">Portfolio</CardTitle>
        <CardDescription>At risk first. Health comes from past due issues and late shipments.</CardDescription>
      </CardHeader>
      <CardContent>
        {projects.length === 0 && <p className="py-4 text-sm text-muted-foreground">No projects in this region.</p>}

        {/* Phones: one card per project */}
        <ul className="space-y-3 md:hidden">
          {projects.map((p) => (
            <li key={p.id} className="rounded-2xl border p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <Link to={`/projects/${projectRefOf(p.id)}`} className="font-semibold text-link hover:underline">
                    {p.code} {p.name}
                  </Link>
                  <div className="text-xs text-muted-foreground">
                    {p.client}, {STAGE_LABEL[p.stage]}
                  </div>
                </div>
                <HealthBadge health={p.health} />
              </div>
              <dl className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
                <div>
                  <dt className="text-muted-foreground">Open</dt>
                  <dd className="text-base"><Count n={p.openIssues} /></dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Past due</dt>
                  <dd className="text-base"><Count n={p.pastDue} tone="red" /></dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Late ship</dt>
                  <dd className="text-base"><Count n={p.lateShipments} tone="orange" /></dd>
                </div>
              </dl>
              <div className="mt-3 border-t pt-3 text-sm">
                <MilestoneText m={p.nextMilestone} />
              </div>
            </li>
          ))}
        </ul>

        {/* Laptop and projector: dense table */}
        <div className="hidden md:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Project</TableHead>
                <TableHead>Stage</TableHead>
                <TableHead>Health</TableHead>
                <TableHead className="text-right">Open issues</TableHead>
                <TableHead className="text-right">Past due</TableHead>
                <TableHead className="text-right">Late shipments</TableHead>
                <TableHead>Next milestone</TableHead>
                <TableHead className="hidden lg:table-cell">PM</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {projects.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="max-w-72 whitespace-normal">
                    <Link to={`/projects/${projectRefOf(p.id)}`} className="font-semibold text-link hover:underline">
                      {p.code}
                    </Link>{' '}
                    <span className="font-medium">{p.name}</span>
                    <div className="truncate text-xs text-muted-foreground">
                      {p.client}, {p.region}
                    </div>
                  </TableCell>
                  <TableCell>{STAGE_LABEL[p.stage]}</TableCell>
                  <TableCell>
                    <HealthBadge health={p.health} />
                    {p.healthReasons.length > 0 && <div className="mt-1 text-xs text-muted-foreground">{p.healthReasons.join(', ')}</div>}
                  </TableCell>
                  <TableCell className="text-right">
                    <Link to={`/projects/${projectRefOf(p.id)}/issues`} className="hover:underline">
                      <Count n={p.openIssues} />
                    </Link>
                  </TableCell>
                  <TableCell className="text-right">
                    <Count n={p.pastDue} tone="red" />
                  </TableCell>
                  <TableCell className="text-right">
                    <Link to={`/projects/${projectRefOf(p.id)}/shipping`} className="hover:underline">
                      <Count n={p.lateShipments} tone="orange" />
                    </Link>
                  </TableCell>
                  <TableCell>
                    <MilestoneText m={p.nextMilestone} />
                  </TableCell>
                  <TableCell className="hidden lg:table-cell">
                    {p.pm && (
                      <span className="flex items-center gap-2">
                        <UserAvatar user={p.pm} className="size-7" />
                        <span className="whitespace-nowrap">{p.pm.name}</span>
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  )
}

function ChartCard({ title, description, action, children }: { title: string; description: string; action?: ReactNode; children: ReactNode }) {
  return (
    <Card className="rounded-3xl">
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div className="space-y-1.5">
          <CardTitle className="font-display">{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </div>
        {action}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  )
}
