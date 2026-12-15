import { Link } from 'react-router'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { type LaborBudgetRow, type ProjectBudgetView } from '@/data/api'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { useProjectBudget } from './hooks'
import { useProjectId } from '@/features/projects/ProjectRefRoute'

const usd = (n: number, digits = 0) =>
  n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: digits, minimumFractionDigits: digits })
const compact = (n: number) =>
  Math.abs(n) >= 1_000_000 ? `$${(n / 1_000_000).toFixed(2)}M` : Math.abs(n) >= 10_000 ? `$${Math.round(n / 1000)}k` : usd(n)
const hrs = (n: number) => Math.round(n).toLocaleString('en-US')

/** Bar: budget as the track, actual as the fill. Orange past 90%, red over budget. */
function UseBar({ actual, budget, forecast }: { actual: number; budget: number; forecast?: number }) {
  const scale = Math.max(budget, actual, forecast ?? 0) || 1
  const used = budget ? actual / budget : 0
  return (
    <div className="relative h-2 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
      {forecast !== undefined && forecast > actual && (
        <div className="absolute inset-y-0 left-0 rounded-full bg-div-blue/20" style={{ width: `${(forecast / scale) * 100}%` }} />
      )}
      <div
        className={cn('absolute inset-y-0 left-0 rounded-full', used > 1 ? 'bg-div-red' : used > 0.9 ? 'bg-div-orange' : 'bg-div-blue')}
        style={{ width: `${Math.min(100, (actual / scale) * 100)}%` }}
      />
      {budget < scale && <div className="absolute inset-y-0 w-px bg-foreground/60" style={{ left: `${(budget / scale) * 100}%` }} />}
    </div>
  )
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'down' | 'up' }) {
  return (
    <Card className="min-w-0 gap-1 px-4 py-4">
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      <div className="font-display text-2xl font-bold tabular-nums">{value}</div>
      {sub && (
        <div
          className={cn('text-xs text-muted-foreground', tone === 'down' && 'text-div-red', tone === 'up' && 'text-[#00776f] dark:text-div-capri')}
        >
          {sub}
        </div>
      )}
    </Card>
  )
}

/** Sold vs actual vs forecast for labor, equipment and change orders, and the margin it leaves. */
export function BudgetTab() {
  const projectId = useProjectId()
  const { data, isLoading } = useProjectBudget(projectId)
  if (isLoading) return <Skeleton className="h-96 rounded-xl" />
  if (!data) return <p className="text-sm text-muted-foreground">No budget for this project yet. It arrives with the sales handoff from D365.</p>
  return <BudgetView b={data} />
}

export function BudgetView({ b }: { b: ProjectBudgetView }) {
  const marginDown = b.margin.deltaPct < -0.5
  const laborUsed = b.labor.budgetHours ? Math.round((b.labor.actualHours / b.labor.budgetHours) * 100) : 0
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Revenue"
          value={compact(b.revenue.total)}
          sub={`${compact(b.revenue.contract)} contract, ${compact(b.revenue.changeOrders)} in COs`}
        />
        <Stat
          label="Forecast cost"
          value={compact(b.cost.forecast)}
          sub={`${compact(b.cost.budget)} budget, ${compact(b.cost.actualToDate)} spent`}
        />
        <Stat
          label="Forecast margin"
          value={`${b.margin.forecastPct}%`}
          sub={`${b.margin.plannedPct}% planned, ${b.margin.deltaPct > 0 ? '+' : ''}${b.margin.deltaPct} pts`}
          tone={marginDown ? 'down' : b.margin.deltaPct > 0.5 ? 'up' : undefined}
        />
        <Stat label="Labor hours used" value={`${laborUsed}%`} sub={`${hrs(b.labor.actualHours)} of ${hrs(b.labor.budgetHours)} h`} />
      </div>

      {marginDown && (
        <div role="status" className="rounded-lg border border-div-red/30 bg-div-red/5 px-4 py-3 text-sm">
          <span className="font-semibold text-div-red">Margin is {Math.abs(b.margin.deltaPct)} points under plan.</span>{' '}
          {[
            b.labor.forecastHours > b.labor.budgetHours && `Labor forecasts ${hrs(b.labor.forecastHours - b.labor.budgetHours)} h over budget.`,
            b.equipment.variance < 0 && `The IR is ${compact(-b.equipment.variance)} over the sold equipment cost.`,
          ]
            .filter(Boolean)
            .join(' ')}
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <LaborCard b={b} />
        <div className="min-w-0 space-y-4">
          <EquipmentCard b={b} />
          <ChangeOrdersCard b={b} />
          <MarginCard b={b} />
        </div>
      </div>
    </div>
  )
}

function LaborCard({ b }: { b: ProjectBudgetView }) {
  return (
    <Card className="min-w-0 gap-0 py-0">
      <CardHeader className="flex flex-row flex-wrap items-baseline justify-between gap-2 border-b px-4 py-3 [.border-b]:pb-3">
        <CardTitle className="text-base">Labor hours</CardTitle>
        <span className="text-xs text-muted-foreground">
          {usd(b.labor.rate)}/h blended cost.{' '}
          {b.labor.pendingHours > 0 && (
            <Link to="/timesheets/approvals" className="text-div-blue-deep hover:underline dark:text-div-blue">
              {hrs(b.labor.pendingHours)} h waiting for approval
            </Link>
          )}
        </span>
      </CardHeader>
      <CardContent className="overflow-x-auto px-0">
        <table className="w-full text-sm" aria-label="Labor budget by work type">
          <thead>
            <tr className="border-b text-left text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
              <th className="px-4 py-2">Work type</th>
              <th className="px-2 py-2 text-right">Budget</th>
              <th className="px-2 py-2 text-right">Actual</th>
              <th className="hidden w-40 px-2 py-2 sm:table-cell">Used</th>
              <th className="px-4 py-2 text-right">Forecast</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {b.labor.rows.map((r) => (
              <LaborRow key={r.category} r={r} />
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t bg-muted/40 font-semibold">
              <td className="px-4 py-2">Total</td>
              <td className="px-2 py-2 text-right tabular-nums">{hrs(b.labor.budgetHours)}</td>
              <td className="px-2 py-2 text-right tabular-nums">{hrs(b.labor.actualHours)}</td>
              <td className="hidden px-2 py-2 sm:table-cell">
                <UseBar actual={b.labor.actualHours} budget={b.labor.budgetHours} forecast={b.labor.forecastHours} />
              </td>
              <td className={cn('px-4 py-2 text-right tabular-nums', b.labor.forecastHours > b.labor.budgetHours && 'text-div-red')}>
                {hrs(b.labor.forecastHours)}
              </td>
            </tr>
          </tfoot>
        </table>
        <p className="border-t px-4 py-2 text-xs text-muted-foreground">
          Actuals are D365 project hours{b.labor.priorHoursAsOf ? ` through ${formatDate(b.labor.priorHoursAsOf, 'MMM d')}` : ''}, then submitted and
          approved timesheets. Forecast is actual plus budget left.
        </p>
      </CardContent>
    </Card>
  )
}

function LaborRow({ r }: { r: LaborBudgetRow }) {
  return (
    <tr>
      <td className="px-4 py-2">
        {r.category}
        {r.changeOrders > 0 && <span className="ml-1.5 text-xs text-muted-foreground">+{hrs(r.changeOrders)} CO</span>}
      </td>
      <td className="px-2 py-2 text-right tabular-nums">{r.budget ? hrs(r.budget) : <span className="text-muted-foreground">Not sold</span>}</td>
      <td className="px-2 py-2 text-right tabular-nums">
        {hrs(r.actual)}
        {r.pending > 0 && <span className="block text-[11px] text-muted-foreground">{hrs(r.pending)} pending</span>}
      </td>
      <td className="hidden px-2 py-2 sm:table-cell">
        <div className="flex items-center gap-2">
          <UseBar actual={r.actual} budget={r.budget} />
          <span className={cn('w-10 text-right text-xs tabular-nums', r.over ? 'font-semibold text-div-red' : 'text-muted-foreground')}>
            {r.usedPct === null ? '-' : `${r.usedPct}%`}
          </span>
        </div>
      </td>
      <td className={cn('px-4 py-2 text-right tabular-nums', r.over && 'font-semibold text-div-red')}>{hrs(r.forecast)}</td>
    </tr>
  )
}

function EquipmentCard({ b }: { b: ProjectBudgetView }) {
  const e = b.equipment
  const rows: [string, number, string?][] = [
    ['Sold equipment cost', e.sold],
    ['Change orders', e.changeOrders],
    ['Budget', e.budget, 'font-semibold'],
    ['Items Required cost', e.irCost, 'font-semibold'],
    ['On a PO', e.committed],
    ['Received', e.received],
    ['TBD allowance not yet named', e.tbd],
  ]
  return (
    <Card className="gap-0 py-0">
      <CardHeader className="flex flex-row items-baseline justify-between gap-2 border-b px-4 py-3 [.border-b]:pb-3">
        <CardTitle className="text-base">Equipment vs IR</CardTitle>
        <Link to="../equipment" relative="path" className="text-xs text-div-blue-deep hover:underline dark:text-div-blue">
          {e.lines} IR lines
        </Link>
      </CardHeader>
      <CardContent className="space-y-3 px-4 py-3">
        <UseBar actual={e.irCost} budget={e.budget} />
        <dl className="space-y-1 text-sm">
          {rows.map(([label, v, cls]) => (
            <div key={label} className={cn('flex justify-between gap-2', cls)}>
              <dt className={cn(!cls && 'text-muted-foreground')}>{label}</dt>
              <dd className="tabular-nums">{usd(v)}</dd>
            </div>
          ))}
          <div
            className={cn(
              'flex justify-between gap-2 border-t pt-1 font-semibold',
              e.variance < 0 ? 'text-div-red' : 'text-[#00776f] dark:text-div-capri',
            )}
          >
            <dt>{e.variance < 0 ? 'Over budget' : 'Under budget'}</dt>
            <dd className="tabular-nums">{usd(Math.abs(e.variance))}</dd>
          </div>
        </dl>
        {e.lastSyncedAt && <p className="text-xs text-muted-foreground">IR synced from D365 {formatDate(e.lastSyncedAt.slice(0, 10), 'MMM d')}.</p>}
      </CardContent>
    </Card>
  )
}

function ChangeOrdersCard({ b }: { b: ProjectBudgetView }) {
  return (
    <Card className="gap-0 py-0">
      <CardHeader className="border-b px-4 py-3 [.border-b]:pb-3">
        <CardTitle className="text-base">Signed change orders</CardTitle>
      </CardHeader>
      {b.changeOrders.length === 0 ? (
        <p className="px-4 py-3 text-sm text-muted-foreground">No signed COs yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm" aria-label="Change order adjustments">
            <thead>
              <tr className="border-b text-left text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                <th className="px-4 py-2">CO</th>
                <th className="px-2 py-2 text-right">Value</th>
                <th className="px-2 py-2 text-right">Hours</th>
                <th className="px-4 py-2 text-right">Margin</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {b.changeOrders.map((c) => (
                <tr key={c.documentId}>
                  <td className="px-4 py-2">
                    <Link to={`../documents/${c.documentId}`} relative="path" className="font-medium hover:underline">
                      {c.number}
                    </Link>
                    <span className="block max-w-48 truncate text-xs text-muted-foreground">{c.title}</span>
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums">{usd(c.value)}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{hrs(c.laborHours)}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{c.margin}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}

function MarginCard({ b }: { b: ProjectBudgetView }) {
  const lines: [string, number, number][] = [
    ['Labor', b.labor.budgetCost, b.labor.forecastCost],
    ['Equipment', b.equipment.budget, b.equipment.irCost],
    ['Other direct costs', b.other.budget, b.other.forecast],
  ]
  return (
    <Card className="gap-0 py-0">
      <CardHeader className="border-b px-4 py-3 [.border-b]:pb-3">
        <CardTitle className="text-base">Margin</CardTitle>
      </CardHeader>
      <table className="w-full text-sm" aria-label="Margin summary">
        <thead>
          <tr className="border-b text-left text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
            <th className="px-4 py-2" />
            <th className="px-2 py-2 text-right">Budget</th>
            <th className="px-4 py-2 text-right">Forecast</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          <tr>
            <td className="px-4 py-1.5">Revenue</td>
            <td className="px-2 py-1.5 text-right tabular-nums">{usd(b.revenue.total)}</td>
            <td className="px-4 py-1.5 text-right tabular-nums">{usd(b.revenue.total)}</td>
          </tr>
          {lines.map(([label, budget, forecast]) => (
            <tr key={label}>
              <td className="px-4 py-1.5 text-muted-foreground">{label}</td>
              <td className="px-2 py-1.5 text-right tabular-nums">{usd(budget)}</td>
              <td className={cn('px-4 py-1.5 text-right tabular-nums', forecast > budget + 1 && 'text-div-red')}>{usd(forecast)}</td>
            </tr>
          ))}
          <tr className="font-semibold">
            <td className="px-4 py-2">Margin</td>
            <td className="px-2 py-2 text-right tabular-nums">
              {usd(b.margin.planned)}
              <span className="block text-xs font-normal text-muted-foreground">{b.margin.plannedPct}%</span>
            </td>
            <td className={cn('px-4 py-2 text-right tabular-nums', b.margin.deltaPct < -0.5 && 'text-div-red')}>
              {usd(b.margin.forecast)}
              <span className="block text-xs font-normal">{b.margin.forecastPct}%</span>
            </td>
          </tr>
        </tbody>
      </table>
    </Card>
  )
}
