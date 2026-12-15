import { Link } from 'react-router'
import type { ReactNode } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
  type TooltipValueType,
} from 'recharts'
import { AGE_BUCKETS, type AgingRow, type ShippingException, type ShippingExceptionCount, type SprintUtilization, type WeekFlow } from '@/data/api'
import { formatDate } from '@/lib/dates'
import { projectRefOf } from '@/lib/projectRef'

/**
 * Dashboard charts. Colors come from theme tokens in index.css (validated for
 * color vision deficiency in light and dark), text always wears text tokens.
 */

const AXIS = { fontSize: 12, fill: 'var(--muted-foreground)' }
const AGE_COLORS = ['var(--chart-age-1)', 'var(--chart-age-2)', 'var(--chart-age-3)', 'var(--chart-age-4)']
const CHART_HEIGHT = 260

function Swatch({ color, line }: { color: string; line?: boolean }) {
  return line ? (
    <span className="inline-block h-0.5 w-4 rounded-full" style={{ backgroundColor: color }} aria-hidden />
  ) : (
    <span className="inline-block size-2.5 rounded-sm" style={{ backgroundColor: color }} aria-hidden />
  )
}

function Legend({ items }: { items: { label: ReactNode; color: string; line?: boolean }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {items.map((i, k) => (
        <li key={k} className="flex items-center gap-1.5">
          <Swatch color={i.color} line={i.line} />
          {i.label}
        </li>
      ))}
    </ul>
  )
}

function TipBox({ title, rows }: { title: ReactNode; rows: { label: string; value: ReactNode; color?: string }[] }) {
  return (
    <div className="min-w-40 rounded-xl border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-lg">
      <div className="mb-1 font-semibold">{title}</div>
      {rows.map((r) => (
        <div key={r.label} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            {r.color && <Swatch color={r.color} />}
            {r.label}
          </span>
          <span className="font-medium tabular-nums">{r.value}</span>
        </div>
      ))}
    </div>
  )
}

type Tip = TooltipContentProps<TooltipValueType, string | number>

/** Category tick that wraps after the first word, so status names fit at 375 wide. */
function WrapTick({ x, y, payload }: { x?: number; y?: number; payload?: { value: string } }) {
  const [first, ...rest] = String(payload?.value ?? '').split(' ')
  return (
    <text x={x} y={y} dy={12} textAnchor="middle" fontSize={AXIS.fontSize} fill={AXIS.fill}>
      <tspan x={x}>{first}</tspan>
      {rest.length > 0 && (
        <tspan x={x} dy={14}>
          {rest.join(' ')}
        </tspan>
      )}
    </text>
  )
}

const cursor = { fill: 'var(--muted)', opacity: 0.6 }

// ---------- Issue aging ----------

export function IssueAgingChart({ data }: { data: AgingRow[] }) {
  const rows = data.map((r) => ({ status: r.status, total: r.total, ...r.buckets }))
  return (
    <div className="space-y-3">
      <Legend items={AGE_BUCKETS.map((b, i) => ({ label: b, color: AGE_COLORS[i] }))} />
      <div style={{ height: CHART_HEIGHT }} role="img" aria-label="Open issues by status, stacked by age since logged">
        <ResponsiveContainer>
          <BarChart data={rows} margin={{ top: 20, right: 8, left: -16, bottom: 0 }} barCategoryGap="28%">
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="status" tick={<WrapTick />} tickLine={false} axisLine={false} interval={0} height={36} />
            <YAxis tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} tickCount={5} />
            <Tooltip
              cursor={cursor}
              content={({ active, payload, label }: Tip) =>
                active && payload?.length ? (
                  <TipBox
                    title={`${label}, ${payload[0].payload.total} open`}
                    rows={[...AGE_BUCKETS].reverse().map((b) => ({ label: b, value: payload[0].payload[b], color: AGE_COLORS[AGE_BUCKETS.indexOf(b)] }))}
                  />
                ) : null
              }
            />
            {AGE_BUCKETS.map((b, i) => (
              <Bar
                key={b}
                dataKey={b}
                stackId="age"
                fill={AGE_COLORS[i]}
                stroke="var(--card)"
                strokeWidth={2}
                radius={i === AGE_BUCKETS.length - 1 ? [4, 4, 0, 0] : 0}
                isAnimationActive={false}
              >
                {i === AGE_BUCKETS.length - 1 && <LabelList dataKey="total" position="top" style={{ ...AXIS, fill: 'var(--foreground)', fontWeight: 600 }} />}
              </Bar>
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}

// ---------- Opened vs closed ----------

export function OpenedClosedChart({ data }: { data: WeekFlow[] }) {
  const last = data.at(-1)
  return (
    <div className="space-y-3">
      <Legend
        items={[
          { label: 'Opened', color: 'var(--chart-opened)', line: true },
          { label: 'Closed', color: 'var(--chart-closed)', line: true },
        ]}
      />
      <div style={{ height: CHART_HEIGHT }} role="img" aria-label={`Issues opened and closed per week. This week ${last?.opened ?? 0} opened and ${last?.closed ?? 0} closed.`}>
        <ResponsiveContainer>
          <LineChart data={data} margin={{ top: 12, right: 12, left: -16, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={16} />
            <YAxis tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} tickCount={5} />
            <Tooltip
              cursor={{ stroke: 'var(--muted-foreground)', strokeDasharray: '3 3' }}
              content={({ active, payload }: Tip) =>
                active && payload?.length ? (
                  <TipBox
                    title={`Week of ${formatDate(payload[0].payload.weekStart, 'MMM d')}`}
                    rows={[
                      { label: 'Opened', value: payload[0].payload.opened, color: 'var(--chart-opened)' },
                      { label: 'Closed', value: payload[0].payload.closed, color: 'var(--chart-closed)' },
                    ]}
                  />
                ) : null
              }
            />
            {(['opened', 'closed'] as const).map((k) => (
              <Line
                key={k}
                type="monotone"
                dataKey={k}
                stroke={`var(--chart-${k})`}
                strokeWidth={2}
                dot={{ r: 3, fill: `var(--chart-${k})`, stroke: 'var(--card)', strokeWidth: 2 }}
                activeDot={{ r: 5, stroke: 'var(--card)', strokeWidth: 2 }}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}

// ---------- Engineering utilization ----------

export function UtilizationChart({ data }: { data: SprintUtilization[] }) {
  const rows = data.map((s) => ({ ...s, tick: s.current ? `S${s.number} now` : `S${s.number}` }))
  const top = Math.ceil(Math.max(110, ...rows.map((r) => r.pct + 10)) / 25) * 25
  return (
    <div className="space-y-3">
      <Legend
        items={[
          { label: 'Booked over available days, holidays and PTO removed', color: 'var(--primary)' },
          { label: 'Capacity', color: 'var(--muted-foreground)', line: true },
        ]}
      />
      <div style={{ height: CHART_HEIGHT }} role="img" aria-label="Engineering utilization by sprint">
        <ResponsiveContainer>
          <BarChart data={rows} margin={{ top: 20, right: 8, left: -16, bottom: 0 }} barCategoryGap="30%">
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="tick" tick={AXIS} tickLine={false} axisLine={false} interval={0} />
            <YAxis tick={AXIS} tickLine={false} axisLine={false} domain={[0, top]} ticks={Array.from({ length: top / 25 + 1 }, (_, i) => i * 25)} tickFormatter={(v: number) => `${v}%`} />
            <ReferenceLine y={100} stroke="var(--muted-foreground)" strokeDasharray="4 4" />
            <Tooltip
              cursor={cursor}
              content={({ active, payload }: Tip) => {
                if (!active || !payload?.length) return null
                const s = payload[0].payload as SprintUtilization
                return (
                  <TipBox
                    title={`${s.label}${s.current ? ', current' : ''}`}
                    rows={[
                      { label: 'Dates', value: `${formatDate(s.start, 'MMM d')} to ${formatDate(s.end, 'MMM d')}` },
                      { label: 'Utilization', value: `${s.pct}%` },
                      { label: 'Days booked', value: s.bookedDays },
                      { label: 'Days available', value: s.availableDays },
                    ]}
                  />
                )
              }}
            />
            <Bar dataKey="pct" radius={[4, 4, 0, 0]} isAnimationActive={false}>
              {rows.map((r) => (
                <Cell key={r.sprintId} fill="var(--primary)" fillOpacity={r.current ? 1 : 0.45} />
              ))}
              <LabelList dataKey="pct" position="top" formatter={(v: unknown) => `${v}%`} style={{ ...AXIS, fill: 'var(--foreground)', fontWeight: 600 }} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}

// ---------- Shipping exceptions ----------

export function ShippingExceptionsChart({ counts, worst }: { counts: ShippingExceptionCount[]; worst: ShippingException[] }) {
  const total = counts.reduce((n, c) => n + c.count, 0)
  if (!total) return <p className="py-8 text-center text-sm text-muted-foreground">Every open shipment lands before install needs it.</p>
  return (
    <div className="space-y-4">
      <div style={{ height: 40 * counts.length + 8 }} role="img" aria-label={`${total} late shipments by reason`}>
        <ResponsiveContainer>
          <BarChart data={counts} layout="vertical" margin={{ top: 0, right: 32, left: 0, bottom: 0 }} barCategoryGap="25%">
            <XAxis type="number" hide allowDecimals={false} />
            <YAxis type="category" dataKey="label" tick={AXIS} tickLine={false} axisLine={false} width={128} />
            <Tooltip
              cursor={cursor}
              content={({ active, payload }: Tip) =>
                active && payload?.length ? <TipBox title={payload[0].payload.label} rows={[{ label: 'Shipments', value: payload[0].payload.count }]} /> : null
              }
            />
            <Bar dataKey="count" fill="var(--primary)" radius={[0, 4, 4, 0]} isAnimationActive={false} minPointSize={2}>
              <LabelList dataKey="count" position="right" style={{ ...AXIS, fill: 'var(--foreground)', fontWeight: 600 }} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div>
        <div className="mb-1 text-xs font-semibold tracking-wider text-muted-foreground uppercase">Furthest behind</div>
        <ul className="divide-y text-sm">
          {worst.slice(0, 3).map((s) => (
            <li key={s.shipmentId} className="flex items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <Link to={`/projects/${projectRefOf(s.projectId)}/shipping`} className="font-medium text-link hover:underline">
                  {s.projectCode} {s.poNumber}
                </Link>
                <div className="truncate text-xs text-muted-foreground">{s.vendor}</div>
              </div>
              <span className="shrink-0 text-right text-xs font-medium text-div-red">{s.detail}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
