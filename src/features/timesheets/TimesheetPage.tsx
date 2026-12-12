import { ChevronLeft, ChevronRight, Plus, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { DAY_LABELS, dayTotals, rowTotal, sheetTotal, validateRows, weekStartOf, type TimesheetRowInput, type TimesheetView } from '@/data/api'
import { TIME_CATEGORIES, type ISODate, type TimeCategory } from '@/data/types'
import { formatDate, shiftISO, todayISO } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { useMyWeeks, useRecallTimesheet, useSaveTimesheet, useSubmitTimesheet, useTimesheet } from './hooks'
import { hrs, TimesheetStatusBadge, TimesheetTabs } from './parts'

type EditRow = TimesheetRowInput & { key: string }

let keySeq = 0
const toEdit = (rows: TimesheetView['rows']): EditRow[] => rows.map((r) => ({ ...r, hours: [...r.hours], key: r.id }))

/** Weekly timesheet: one row per project and work type, Monday to Sunday. */
export function TimesheetPage() {
  const [params, setParams] = useSearchParams()
  const thisWeek = weekStartOf(todayISO())
  const week = weekStartOf(params.get('week') ?? thisWeek)
  const setWeek = (w: ISODate) => setParams(w === thisWeek ? {} : { week: w }, { replace: true })
  const { data: sheet, isLoading } = useTimesheet(week)

  return (
    <div className="space-y-4">
      <PageHeader
        title="Timesheet"
        description={`Week of ${formatDate(week, 'MMM d')} to ${formatDate(shiftISO(week, 6), 'MMM d, yyyy')}`}
        actions={<TimesheetTabs />}
      />
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center rounded-lg border bg-card p-0.5">
          <Button variant="ghost" size="icon" className="size-8 rounded-md" aria-label="Previous week" onClick={() => setWeek(shiftISO(week, -7))}>
            <ChevronLeft />
          </Button>
          <button
            type="button"
            className={cn('rounded-md px-3 py-1 text-sm font-medium', week === thisWeek ? 'bg-div-navy text-white dark:bg-accent' : 'text-muted-foreground hover:text-foreground')}
            onClick={() => setWeek(thisWeek)}
          >
            This week
          </button>
          <Button variant="ghost" size="icon" className="size-8 rounded-md" aria-label="Next week" disabled={week >= thisWeek} onClick={() => setWeek(shiftISO(week, 7))}>
            <ChevronRight />
          </Button>
        </div>
        {sheet && <TimesheetStatusBadge status={sheet.prefilled ? 'Not started' : sheet.status} />}
        {sheet?.prefilled && sheet.editable && <span className="text-sm text-muted-foreground">Prefilled from your bookings. Adjust it and submit.</span>}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_16rem]">
        {isLoading || !sheet ? <Skeleton className="h-80 rounded-xl" /> : <TimesheetEditor key={`${sheet.weekStart}:${sheet.id}:${sheet.status}`} sheet={sheet} />}
        <RecentWeeks current={week} onPick={setWeek} />
      </div>
    </div>
  )
}

function TimesheetEditor({ sheet }: { sheet: TimesheetView }) {
  const [rows, setRows] = useState<EditRow[]>(() => toEdit(sheet.rows))
  const save = useSaveTimesheet()
  const submit = useSubmitTimesheet()
  const recall = useRecallTimesheet()
  const editable = sheet.editable
  const days = Array.from({ length: 7 }, (_, i) => shiftISO(sheet.weekStart, i))
  const offDays = new Map(sheet.daysOff.map((d) => [d.index, d.label]))
  const totals = dayTotals(rows)
  const total = sheetTotal(rows)
  const problems = useMemo(() => validateRows(rows.filter((r) => rowTotal(r) > 0)), [rows])
  const dirty = JSON.stringify(rows.map(({ key: _k, ...r }) => r)) !== JSON.stringify(sheet.rows)

  const update = (key: string, patch: Partial<EditRow>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  const setHour = (key: string, i: number, value: string) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, hours: r.hours.map((h, j) => (j === i ? (value === '' ? 0 : Number(value)) : h)) } : r)))
  const addRow = () =>
    setRows((rs) => [...rs, { key: `new-${++keySeq}`, projectId: sheet.projects[0]?.id ?? null, category: 'FP IFC' as TimeCategory, hours: [0, 0, 0, 0, 0, 0, 0], note: '' }])

  const payload = rows.map(({ key: _k, ...r }) => r)
  const onSave = () => save.mutate({ weekStart: sheet.weekStart, rows: payload }, { onSuccess: () => toast.success('Draft saved') })
  const onSubmit = () =>
    submit.mutate({ weekStart: sheet.weekStart, rows: payload }, { onSuccess: (v) => toast.success(`Submitted ${hrs(sheetTotal(v.rows))} hours for approval`) })

  return (
    <Card className="gap-0 py-0">
      {sheet.status === 'Returned' && sheet.decisionNote && (
        <div role="alert" className="border-b border-div-red/30 bg-div-red/5 px-4 py-3 text-sm">
          <span className="font-semibold text-div-red">Returned by {sheet.decidedBy ?? 'your approver'}.</span> {sheet.decisionNote}
        </div>
      )}
      {sheet.status === 'Approved' && (
        <div className="border-b bg-div-capri/5 px-4 py-3 text-sm">
          Approved by {sheet.decidedBy} on {formatDate(sheet.decidedAt?.slice(0, 10), 'MMM d')}. These hours count toward project budgets.
        </div>
      )}
      {sheet.status === 'Submitted' && (
        <div className="border-b bg-div-orange/5 px-4 py-3 text-sm">Submitted {formatDate(sheet.submittedAt?.slice(0, 10), 'MMM d')}. Waiting for a director to approve.</div>
      )}

      <CardContent className="px-0">
        {/* Column headings on wide screens */}
        <div className="hidden grid-cols-[minmax(0,1.5fr)_minmax(8.5rem,1fr)_repeat(7,3.25rem)_3.5rem_2rem] items-end gap-1.5 border-b px-4 py-2 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase md:grid">
          <span>Project</span>
          <span>Work type</span>
          {days.map((d, i) => (
            <span key={d} className={cn('text-center', offDays.has(i) && 'text-div-plum')} title={offDays.get(i)}>
              {DAY_LABELS[i]}
              <span className="block font-normal tabular-nums">{formatDate(d, 'd')}</span>
            </span>
          ))}
          <span className="text-right">Total</span>
          <span />
        </div>

        {rows.length === 0 && <p className="px-4 py-8 text-center text-sm text-muted-foreground">No hours yet. Add a row to log time.</p>}

        <ul className="divide-y">
          {rows.map((r, idx) => (
            <li
              key={r.key}
              className="grid gap-2 px-4 py-3 md:grid-cols-[minmax(0,1.5fr)_minmax(8.5rem,1fr)_repeat(7,3.25rem)_3.5rem_2rem] md:items-center md:gap-1.5 md:py-2"
              aria-label={`Row ${idx + 1}`}
            >
              <div className="[&>[data-slot=native-select-wrapper]]:w-full">
                <NativeSelect
                  size="sm"
                  aria-label={`Project for row ${idx + 1}`}
                  disabled={!editable}
                  value={r.projectId ?? ''}
                  onChange={(e) => update(r.key, { projectId: e.target.value || null })}
                >
                  <NativeSelectOption value="">No project (internal)</NativeSelectOption>
                  {sheet.projects.map((p) => (
                    <NativeSelectOption key={p.id} value={p.id}>
                      {p.code} {p.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </div>
              <div className="[&>[data-slot=native-select-wrapper]]:w-full">
                <NativeSelect
                  size="sm"
                  aria-label={`Work type for row ${idx + 1}`}
                  disabled={!editable}
                  value={r.category}
                  onChange={(e) => update(r.key, { category: e.target.value as TimeCategory })}
                >
                  {TIME_CATEGORIES.map((c) => (
                    <NativeSelectOption key={c} value={c}>
                      {c}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </div>
              <div className="grid grid-cols-7 gap-1 md:contents">
                {r.hours.map((h, i) => (
                  <label key={i} className="flex flex-col items-center gap-0.5">
                    <span className="text-[10px] font-semibold text-muted-foreground uppercase md:hidden">{DAY_LABELS[i].slice(0, 2)}</span>
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      max={24}
                      step={0.25}
                      disabled={!editable}
                      aria-label={`Row ${idx + 1} ${DAY_LABELS[i]} hours`}
                      value={h === 0 ? '' : h}
                      placeholder="0"
                      onChange={(e) => setHour(r.key, i, e.target.value)}
                      className={cn(
                        'h-8 w-full min-w-0 rounded-md border border-input bg-transparent px-1 text-center text-sm tabular-nums outline-none [appearance:textfield] placeholder:text-muted-foreground/40 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-70 dark:bg-input/30 [&::-webkit-inner-spin-button]:appearance-none',
                        (i >= 5 || offDays.has(i)) && 'bg-muted/50',
                      )}
                    />
                  </label>
                ))}
              </div>
              <div className="flex items-center justify-between md:contents">
                <span className="text-sm font-semibold tabular-nums md:text-right">
                  <span className="text-muted-foreground md:hidden">Row total </span>
                  {hrs(rowTotal(r))}
                </span>
                {editable ? (
                  <Button variant="ghost" size="icon" className="size-8" aria-label={`Remove row ${idx + 1}`} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>
                    <Trash2 />
                  </Button>
                ) : (
                  <span />
                )}
              </div>
              {(editable || r.note) && (
                <div className="md:col-span-full">
                  {editable ? (
                    <Textarea
                      rows={1}
                      aria-label={`Note for row ${idx + 1}`}
                      placeholder="Note (optional)"
                      value={r.note ?? ''}
                      onChange={(e) => update(r.key, { note: e.target.value })}
                      className="min-h-8 resize-none py-1.5 text-sm"
                    />
                  ) : (
                    <p className="text-xs text-muted-foreground">{r.note}</p>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>

        <div className="grid grid-cols-7 gap-1 border-t bg-muted/30 px-4 py-2 text-sm md:grid-cols-[minmax(0,1.5fr)_minmax(8.5rem,1fr)_repeat(7,3.25rem)_3.5rem_2rem] md:gap-1.5">
          <span className="hidden font-semibold md:col-span-2 md:block">Daily total</span>
          {totals.map((t, i) => (
            <span key={i} className={cn('text-center tabular-nums', t > 10 && 'font-semibold text-[#a35a00] dark:text-div-orange')} title={offDays.get(i)}>
              <span className="block text-[10px] text-muted-foreground uppercase md:hidden">{DAY_LABELS[i].slice(0, 2)}</span>
              {hrs(t)}
            </span>
          ))}
          <span className="col-span-7 text-right font-display text-base font-bold tabular-nums md:col-span-1" data-testid="week-total">
            <span className="text-sm font-normal text-muted-foreground md:hidden">Week total </span>
            {hrs(total)}
          </span>
        </div>

        {sheet.daysOff.length > 0 && (
          <p className="border-t px-4 py-2 text-xs text-muted-foreground">
            Off this week: {sheet.daysOff.map((d) => `${DAY_LABELS[d.index]} (${d.label})`).join(', ')}
          </p>
        )}
      </CardContent>

      <div className="flex flex-wrap items-center gap-2 border-t px-4 py-3">
        {editable ? (
          <>
            <Button variant="outline" size="sm" onClick={addRow}>
              <Plus /> Add row
            </Button>
            <span className="flex-1" />
            {problems.length > 0 && rows.length > 0 && <span className="text-xs text-muted-foreground">{problems[0]}</span>}
            <Button variant="outline" onClick={onSave} disabled={save.isPending || (!dirty && !sheet.prefilled)}>
              Save draft
            </Button>
            <Button onClick={onSubmit} disabled={submit.isPending || problems.length > 0}>
              Submit {hrs(total)} hours
            </Button>
          </>
        ) : sheet.status === 'Submitted' ? (
          <>
            <span className="flex-1 text-sm text-muted-foreground">Need to change something? Recall it before it is approved.</span>
            <Button variant="outline" onClick={() => recall.mutate(sheet.weekStart)} disabled={recall.isPending}>
              Recall
            </Button>
          </>
        ) : (
          <span className="text-sm text-muted-foreground">This week is approved and locked.</span>
        )}
      </div>
    </Card>
  )
}

function RecentWeeks({ current, onPick }: { current: ISODate; onPick: (w: ISODate) => void }) {
  const { data: weeks = [] } = useMyWeeks()
  return (
    <Card className="h-fit gap-0 py-0">
      <CardHeader className="border-b px-4 py-3 [.border-b]:pb-3">
        <CardTitle className="text-sm">Recent weeks</CardTitle>
      </CardHeader>
      <ul className="divide-y">
        {weeks.map((w) => (
          <li key={w.weekStart}>
            <button
              type="button"
              onClick={() => onPick(w.weekStart)}
              className={cn('flex w-full items-center justify-between gap-2 px-4 py-2 text-left text-sm hover:bg-muted/50', w.weekStart === current && 'bg-div-blue/10')}
            >
              <span>
                <span className="font-medium">{formatDate(w.weekStart, 'MMM d')}</span>
                <span className="ml-2 text-muted-foreground tabular-nums">{w.total ? `${hrs(w.total)} h` : ''}</span>
              </span>
              <TimesheetStatusBadge status={w.status} />
            </button>
          </li>
        ))}
      </ul>
    </Card>
  )
}
