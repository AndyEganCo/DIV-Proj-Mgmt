import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { UserAvatar } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { getCurrentUserId, IMPACT_LABEL, LIKELIHOOD_LABEL, type RiskRow } from '@/data/api'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { useRiskRegister } from './hooks'
import { cellTone, RiskLevelBadge, RiskStatusBadge } from './parts'
import { RiskDialog } from './RiskDialog'
import { useProjectId } from '@/features/projects/ProjectRefRoute'

type Filter = 'open' | 'high' | 'all'

function Stat({ label, value, tone }: { label: string; value: number; tone?: 'red' | 'orange' }) {
  return (
    <Card className="gap-1 px-4 py-4">
      <div className="text-xs font-semibold text-muted-foreground">{label}</div>
      <div
        className={cn(
          'font-display text-2xl font-bold tabular-nums text-div-navy sm:text-3xl dark:text-white',
          tone === 'red' && value > 0 && 'text-div-red dark:text-div-red',
          tone === 'orange' && value > 0 && 'text-[#a35a00] dark:text-div-orange',
        )}
      >
        {value}
      </div>
    </Card>
  )
}

/** 5 by 5 heat map of open risks. Likelihood up the side, impact along the bottom. */
function RiskGrid({ grid, selected, onSelect }: { grid: number[][]; selected: string | null; onSelect: (cell: string | null) => void }) {
  return (
    <Card className="gap-3 p-4">
      <div className="text-sm font-semibold">Open risks by likelihood and impact</div>
      <div className="grid grid-cols-[auto_repeat(5,minmax(0,1fr))] gap-1 text-xs">
        {[5, 4, 3, 2, 1].map((l) => (
          <div key={l} className="contents">
            <div className="flex items-center pr-1 text-muted-foreground" title={LIKELIHOOD_LABEL[l]}>
              {l}
            </div>
            {[1, 2, 3, 4, 5].map((i) => {
              const count = grid[l - 1][i - 1]
              const key = `${l}-${i}`
              return (
                <button
                  key={key}
                  type="button"
                  disabled={!count}
                  onClick={() => onSelect(selected === key ? null : key)}
                  aria-label={`Likelihood ${l}, impact ${i}: ${count} open`}
                  className={cn(
                    'flex aspect-square items-center justify-center rounded-md font-display text-sm font-bold tabular-nums transition',
                    cellTone(l * i),
                    !count && 'font-normal opacity-60',
                    selected === key && 'ring-2 ring-div-blue',
                  )}
                >
                  {count || ''}
                </button>
              )
            })}
          </div>
        ))}
        <div />
        {[1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="text-center text-muted-foreground" title={IMPACT_LABEL[i]}>
            {i}
          </div>
        ))}
      </div>
      <div className="flex justify-between text-[11px] text-muted-foreground">
        <span>Likelihood up</span>
        <span>Impact across</span>
      </div>
    </Card>
  )
}

function RiskItem({ r, onOpen }: { r: RiskRow; onOpen: () => void }) {
  return (
    <li>
      <button type="button" onClick={onOpen} className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-muted/50 focus-visible:outline-2">
        <span className="w-10 shrink-0 pt-0.5 font-mono text-xs text-muted-foreground">{r.code}</span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className={cn('text-sm font-semibold', r.status === 'Closed' && 'text-muted-foreground line-through')}>{r.title}</span>
            <span className="text-xs text-muted-foreground">{r.category}</span>
          </span>
          {r.mitigation && <span className="mt-1 line-clamp-2 block text-xs text-muted-foreground">{r.mitigation}</span>}
          <span className="mt-2 flex flex-wrap items-center gap-2 text-xs">
            <RiskLevelBadge level={r.level} score={r.score} />
            <RiskStatusBadge status={r.status} />
            {r.dueDate && (
              <span className={cn('text-muted-foreground', r.overdue && 'font-semibold text-div-red')}>
                {r.overdue ? 'Mitigation overdue' : 'Mitigation due'} {formatDate(r.dueDate, 'MMM d')}
              </span>
            )}
          </span>
        </span>
        <UserAvatar user={r.owner} className="size-7 text-[10px]" />
      </button>
    </li>
  )
}

export function RisksTab() {
  const projectId = useProjectId() ?? ''
  const { data, isLoading } = useRiskRegister(projectId)
  const [params, setParams] = useSearchParams()
  const [filter, setFilter] = useState<Filter>('open')
  const [cell, setCell] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const openId = params.get('risk')

  if (isLoading || !data) return <Skeleton className="h-80 rounded-xl" />

  const open = data.rows.find((r) => r.id === openId) ?? null
  const setOpen = (id: string | null) => {
    const next = new URLSearchParams(params)
    if (id) next.set('risk', id)
    else next.delete('risk')
    setParams(next, { replace: true })
  }

  let rows = data.rows
  if (filter === 'open') rows = rows.filter((r) => r.status !== 'Closed')
  if (filter === 'high') rows = rows.filter((r) => r.status !== 'Closed' && r.level === 'High')
  if (cell) {
    const [l, i] = cell.split('-').map(Number)
    rows = rows.filter((r) => r.likelihood === l && r.impact === i && r.status !== 'Closed')
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-muted-foreground">
          What could hurt the job, who owns it and what we are doing about it. Open high risks show in project health on the dashboard.
        </p>
        <Button onClick={() => setAdding(true)}>
          <Plus /> Add risk
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Open" value={data.totals.open} />
        <Stat label="High" value={data.totals.high} tone="red" />
        <Stat label="Mitigating" value={data.totals.mitigating} />
        <Stat label="Mitigation overdue" value={data.totals.overdue} tone="orange" />
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[1fr_300px]">
        <Card className="gap-0 py-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
            <div className="text-sm font-semibold">Register</div>
            <div className="flex rounded-lg border p-0.5 text-xs" role="group" aria-label="Filter risks">
              {(['open', 'high', 'all'] as Filter[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={filter === f}
                  onClick={() => {
                    setFilter(f)
                    setCell(null)
                  }}
                  className={cn(
                    'rounded-md px-2.5 py-1 font-medium capitalize text-muted-foreground',
                    filter === f && 'bg-secondary text-foreground',
                  )}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>
          {rows.length ? (
            <ul className="divide-y">
              {rows.map((r) => (
                <RiskItem key={r.id} r={r} onOpen={() => setOpen(r.id)} />
              ))}
            </ul>
          ) : (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">No risks match this filter.</p>
          )}
        </Card>
        <RiskGrid grid={data.grid} selected={cell} onSelect={setCell} />
      </div>

      <RiskDialog
        projectId={projectId}
        risk={open}
        open={!!open}
        onOpenChange={(o) => !o && setOpen(null)}
        defaultOwnerId={getCurrentUserId() ?? ''}
      />
      <RiskDialog projectId={projectId} risk={null} open={adding} onOpenChange={setAdding} defaultOwnerId={getCurrentUserId() ?? ''} />
    </div>
  )
}
