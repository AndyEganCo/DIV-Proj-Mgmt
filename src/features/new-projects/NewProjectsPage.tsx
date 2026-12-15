import { ArrowRight, CircleCheck, CloudDownload, Handshake, RefreshCw } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { UserAvatar } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Skeleton } from '@/components/ui/skeleton'
import {
  CONVERSION_WINDOWS,
  HANDOFF_ROLE_LABEL,
  HANDOFF_STAGES,
  formatMoney,
  isNewSince,
  type ConversionFilter,
  type ConversionList,
  type ConversionRow,
  type HandoffStage,
  type HandoffStepState,
} from '@/data/api'
import { HANDOFF_ROLES, type HandoffRole, type Region } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { cn, joinParts } from '@/lib/utils'
import { useConversions, useHandoffCandidates, useHandoffEdits, useMarkSeen } from './hooks'
import { projectRefOf } from '@/lib/projectRef'

const shortMoney = (n: number) => (n >= 1_000_000 ? `$${(n / 1_000_000).toFixed(1)}M` : `$${Math.round(n / 1000)}K`)
const ago = (days: number) => (days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`)
const stamp = (at: string) => `${formatDate(at.slice(0, 10), 'MMM d')}, ${new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`

export function NewProjectsPage() {
  const [params, setParams] = useSearchParams()
  const days = Number(params.get('days')) || 30
  const filter: ConversionFilter = {
    days,
    region: (params.get('region') as Region | null) ?? undefined,
    stage: (params.get('stage') as HandoffStage | null) ?? undefined,
    unfilledOnly: params.get('unfilled') === '1',
  }
  const focus = params.get('focus')
  const { data, isLoading } = useConversions(filter)
  const edits = useHandoffEdits()

  // Hold on to the last visit as it was when the page opened, then record this visit
  const [seenBefore, setSeenBefore] = useState<{ at: string | null } | null>(null)
  if (data && !seenBefore) setSeenBefore({ at: data.lastSeenAt })
  const { mutate: markSeen } = useMarkSeen()
  useEffect(() => {
    if (seenBefore) markSeen()
  }, [seenBefore, markSeen])

  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    next.delete('focus')
    setParams(next, { replace: true })
  }

  const newCount = data && seenBefore ? data.rows.filter((r) => isNewSince(r.conversion, seenBefore.at)).length : 0

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Sales handoff"
        title="New projects"
        description={data ? headline(data, days, newCount) : 'Loading recent conversions.'}
        className="pb-2"
        actions={
          <>
            {data && <D365Badge lastSyncedAt={data.lastSyncedAt} />}
            <Button onClick={() => edits.sync.mutate()} disabled={edits.sync.isPending} className="rounded-full">
              <RefreshCw className={cn('size-4', edits.sync.isPending && 'animate-spin')} aria-hidden />
              {edits.sync.isPending ? 'Syncing' : 'Sync from D365'}
            </Button>
          </>
        }
      />

      <Filters filter={filter} regions={data?.regions ?? []} onChange={setParam} />

      {isLoading || !data ? (
        <div className="grid gap-4">
          <Skeleton className="h-24 rounded-xl" />
          <Skeleton className="h-64 rounded-xl" />
        </div>
      ) : (
        <>
          <Totals data={data} />
          {data.rows.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
                <Handshake className="size-8 text-muted-foreground" aria-hidden />
                <p className="font-display font-semibold">No conversions match these filters</p>
                <p className="text-sm text-muted-foreground">Try a longer window or clear the filters.</p>
              </CardContent>
            </Card>
          ) : (
            <ul className="space-y-4" aria-label="Recently converted projects">
              {data.rows.map((row) => (
                <ConversionCard
                  key={row.conversion.id}
                  row={row}
                  isNew={!!seenBefore && isNewSince(row.conversion, seenBefore.at)}
                  focused={focus === row.project.id}
                  edits={edits}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  )
}

function headline(d: ConversionList, days: number, newCount: number) {
  if (!d.totals.count) return `Nothing converted in D365 in the last ${days} days.`
  const projects = `${d.totals.count} ${d.totals.count === 1 ? 'project' : 'projects'}`
  const fresh = newCount ? ` ${newCount} new since your last visit.` : ''
  return `${projects} converted in the last ${days} days, ${formatMoney(d.totals.contractValue)} in contract value.${fresh}`
}

function D365Badge({ lastSyncedAt }: { lastSyncedAt: string | null }) {
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-md border bg-card px-2.5 py-1 text-xs font-medium text-muted-foreground"
      title="Conversions come from Dynamics 365. The hub reads new ones on each sync."
    >
      <CloudDownload className="size-3.5 text-div-blue-deep dark:text-div-blue" aria-hidden />
      Synced from D365{lastSyncedAt ? `, ${stamp(lastSyncedAt)}` : ''}
    </span>
  )
}

function Filters({
  filter,
  regions,
  onChange,
}: {
  filter: ConversionFilter
  regions: Region[]
  onChange: (key: string, value: string | null) => void
}) {
  const pill = (active: boolean) =>
    cn(
      'rounded-md px-3 py-1 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
      active ? 'bg-div-navy text-white dark:bg-accent' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
    )
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div role="group" aria-label="Converted in" className="inline-flex gap-0.5 rounded-lg border bg-card p-0.5">
        {CONVERSION_WINDOWS.map((d) => (
          <button key={d} type="button" aria-pressed={filter.days === d} className={pill(filter.days === d)} onClick={() => onChange('days', d === 30 ? null : String(d))}>
            Last {d} days
          </button>
        ))}
      </div>
      <SearchSelect aria-label="Region" size="sm" className="rounded-lg" value={filter.region ?? ''} onChange={(e) => onChange('region', e.target.value || null)}>
        <SearchSelectOption value="">All regions</SearchSelectOption>
        {regions.map((r) => (
          <SearchSelectOption key={r} value={r}>
            {r}
          </SearchSelectOption>
        ))}
      </SearchSelect>
      <SearchSelect aria-label="Handoff stage" size="sm" className="rounded-lg" value={filter.stage ?? ''} onChange={(e) => onChange('stage', e.target.value || null)}>
        <SearchSelectOption value="">Any handoff stage</SearchSelectOption>
        {HANDOFF_STAGES.map((s) => (
          <SearchSelectOption key={s} value={s}>
            {s}
          </SearchSelectOption>
        ))}
      </SearchSelect>
      <div className="inline-flex rounded-lg border bg-card p-0.5">
        <button type="button" aria-pressed={!!filter.unfilledOnly} className={pill(!!filter.unfilledOnly)} onClick={() => onChange('unfilled', filter.unfilledOnly ? null : '1')}>
          Roles to fill
        </button>
      </div>
    </div>
  )
}

function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint: string; tone?: 'orange' | 'capri' }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      <div
        className={cn(
          'font-display mt-1 text-2xl font-bold tabular-nums text-div-navy dark:text-white',
          tone === 'orange' && 'text-[#a35a00] dark:text-div-orange',
          tone === 'capri' && 'text-[#00776f] dark:text-div-capri',
        )}
      >
        {value}
      </div>
      <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>
    </div>
  )
}

function Totals({ data }: { data: ConversionList }) {
  const t = data.totals
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Stat label="Converted" value={t.count} hint={data.pendingInD365 ? `${data.pendingInD365} more waiting in D365` : 'All synced from D365'} />
      <Stat label="Contract value" value={shortMoney(t.contractValue)} hint="Sold value of these projects" />
      <Stat label="Roles to fill" value={t.unfilled} tone={t.unfilled ? 'orange' : undefined} hint="Projects missing a PM, DE or lead" />
      <Stat label="Ready for engineering" value={t.ready} tone={t.ready ? 'capri' : undefined} hint="Handoff checklist complete" />
    </div>
  )
}

const STAGE_TONE: Record<HandoffStage, string> = {
  'Not started': 'bg-muted text-muted-foreground',
  'In progress': 'bg-div-blue/15 text-div-blue-deep dark:text-div-blue',
  'Ready for engineering': 'bg-div-capri/15 text-[#00776f] dark:text-div-capri',
  'Handed off': 'bg-div-capri/15 text-[#00776f] dark:text-div-capri',
}

const pillCls = 'inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold whitespace-nowrap'

type Edits = ReturnType<typeof useHandoffEdits>

function ConversionCard({ row, isNew, focused, edits }: { row: ConversionRow; isNew: boolean; focused: boolean; edits: Edits }) {
  const { conversion: c, project } = row
  const ref = useRef<HTMLLIElement>(null)
  useEffect(() => {
    if (focused) ref.current?.scrollIntoView?.({ block: 'center' })
  }, [focused])
  return (
    <li ref={ref} aria-label={`${project.code} ${project.name}`}>
      <Card className={cn('gap-0 py-0', focused && 'ring-2 ring-div-blue')}>
        <CardContent className="space-y-4 p-4 md:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-muted-foreground">{project.code}</span>
                {isNew && <span className={cn(pillCls, 'bg-div-blue text-div-navy')}>New</span>}
                <span className={cn(pillCls, STAGE_TONE[row.stage])}>{row.stage}</span>
              </div>
              <Link to={`/projects/${projectRefOf(project.id)}`} className="font-display block text-base font-bold text-div-navy hover:underline dark:text-white">
                {project.name}
              </Link>
              <div className="text-sm text-muted-foreground">
                {row.client.name} · {project.region}
              </div>
            </div>
            <div className="text-right">
              <div className="font-display text-xl font-bold tabular-nums text-div-navy dark:text-white">{formatMoney(c.contractValue)}</div>
              <div className="text-xs text-muted-foreground">Contract value</div>
            </div>
          </div>

          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm md:grid-cols-4">
            <Fact label="Converted">
              {formatDate(c.convertedAt.slice(0, 10), 'MMM d')} <span className="text-muted-foreground">({ago(row.daysSinceConvert)})</span>
            </Fact>
            <Fact label="Sales rep">
              <a href={`mailto:${c.salesRep.email}`} className="text-link hover:underline">
                {c.salesRep.name}
              </a>
            </Fact>
            <Fact label="D365">
              <span title={`Quote ${c.quoteNumber}. Synced ${stamp(c.syncedAt)}`}>
                {c.opportunityNumber}
              </span>
            </Fact>
            <Fact label="Install">{formatDate(project.installDate, 'MMM d, yyyy')}</Fact>
          </dl>

          <div className="grid gap-4 md:grid-cols-2">
            <section aria-label="Team" className="space-y-2">
              <h3 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">Team so far</h3>
              <ul className="divide-y rounded-lg border">
                {HANDOFF_ROLES.map((role) => (
                  <TeamRow key={role} row={row} role={role} edits={edits} />
                ))}
              </ul>
            </section>
            <section aria-label="Handoff checklist" className="space-y-2">
              <h3 className="flex items-center justify-between text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                Handoff checklist
                <span className="tracking-normal normal-case">
                  {row.stepsDone} of {row.steps.length} done
                </span>
              </h3>
              <ul className="divide-y rounded-lg border">
                {row.steps.map((step) => (
                  <StepRow key={step.key} row={row} step={step} edits={edits} />
                ))}
              </ul>
              {row.stage === 'Ready for engineering' && row.canManage && (
                <Button
                  variant="outline"
                  size="sm"
                  className="rounded-full"
                  disabled={edits.start.isPending}
                  onClick={() => edits.start.mutate({ projectId: project.id, code: project.code })}
                >
                  Start engineering
                  <ArrowRight className="size-4" aria-hidden />
                </Button>
              )}
            </section>
          </div>
        </CardContent>
      </Card>
    </li>
  )
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="truncate font-medium">{children}</dd>
    </div>
  )
}

function TeamRow({ row, role, edits }: { row: ConversionRow; role: HandoffRole; edits: Edits }) {
  const people = row.team[role]
  const open = people.length === 0
  const canPick = row.canManage && row.project.stage === 'handoff'
  const [picking, setPicking] = useState(false)
  const showPicker = canPick && (open || picking)
  const { data: candidates = [] } = useHandoffCandidates(row.project.id, role, showPicker)
  const label = HANDOFF_ROLE_LABEL[role]
  return (
    <li className="flex flex-wrap items-center gap-3 px-3 py-2.5">
      <span className="w-20 shrink-0 text-xs font-semibold text-muted-foreground">{label}</span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        {people.map((u) => (
          <span key={u.id} className="inline-flex items-center gap-2 text-sm font-medium">
            <UserAvatar user={u} className="size-6 text-[10px]" />
            {u.name}
          </span>
        ))}
        {open && <span className={cn(pillCls, 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange')}>Unassigned</span>}
      </div>
      {showPicker ? (
        <SearchSelect
          aria-label={`Assign ${label}`}
          size="sm"
          value=""
          disabled={edits.assign.isPending}
          onChange={(e) => {
            const u = candidates.find((x) => x.id === e.target.value)
            if (!u) return
            edits.assign.mutate({ projectId: row.project.id, role, userId: u.id, name: u.name })
            setPicking(false)
          }}
        >
          <SearchSelectOption value="">{open ? `Assign ${label}` : `Add ${label}`}</SearchSelectOption>
          {candidates.map((u) => (
            <SearchSelectOption key={u.id} value={u.id}>
              {joinParts([u.name, u.region])}
            </SearchSelectOption>
          ))}
        </SearchSelect>
      ) : (
        canPick &&
        role !== 'pm' && (
          <Button variant="ghost" size="xs" className="rounded-full" onClick={() => setPicking(true)}>
            Add
          </Button>
        )
      )}
    </li>
  )
}

function StepRow({ row, step, edits }: { row: ConversionRow; step: HandoffStepState; edits: Edits }) {
  const c = row.conversion
  const id = `${c.id}-${step.key}`
  const editable = row.canManage && step.key !== 'team' && row.project.stage === 'handoff'
  const detail =
    step.key === 'team'
      ? step.done
        ? 'PM, DE and install lead are set'
        : `Still to assign: ${row.unfilled.map((r) => HANDOFF_ROLE_LABEL[r]).join(', ')}`
      : step.done
        ? `${step.doneBy ?? 'Someone'}, ${formatDate(step.doneAt?.slice(0, 10), 'MMM d')}`
        : step.key === 'kickoff'
          ? 'Pick the kickoff date to schedule it'
          : step.key === 'bom'
            ? 'Sold BOM uploaded to the project'
            : 'Contract, BOM and COs checked against D365'
  return (
    <li className="flex items-start gap-3 px-3 py-2.5">
      {step.key === 'team' ? (
        <CircleCheck
          className={cn('mt-0.5 size-4 shrink-0', step.done ? 'text-div-capri' : 'text-muted-foreground/40')}
          aria-label={step.done ? 'Done' : 'Not done'}
        />
      ) : (
        <Checkbox
          id={id}
          className="mt-0.5"
          checked={step.done}
          disabled={!editable || (step.key === 'kickoff' && !step.done && !c.kickoffDate)}
          onCheckedChange={(v) => edits.check.mutate({ conversionId: c.id, step: step.key as 'kickoff' | 'bom' | 'toldVsSold', done: v === true })}
        />
      )}
      <div className="min-w-0 flex-1">
        <label htmlFor={step.key === 'team' ? undefined : id} className={cn('text-sm font-medium', step.done && 'text-muted-foreground')}>
          {step.label}
          {step.key === 'kickoff' && c.kickoffDate && <span className="font-normal text-muted-foreground"> for {formatDate(c.kickoffDate, 'EEE, MMM d')}</span>}
        </label>
        <div className="text-xs text-muted-foreground">{detail}</div>
      </div>
      {step.key === 'kickoff' && editable && (
        <Input
          type="date"
          aria-label="Kickoff date"
          className="h-8 w-36 rounded-lg text-xs"
          value={c.kickoffDate ?? ''}
          onChange={(e) => e.target.value && edits.check.mutate({ conversionId: c.id, step: 'kickoff', done: true, kickoffDate: e.target.value })}
        />
      )}
    </li>
  )
}
