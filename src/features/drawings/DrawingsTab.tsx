import { ArrowRight, Check, ChevronDown, ChevronRight, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { DRAWING_PHASE_LABEL, DESIGN_LIST_LABEL, nextDrawingPhase, type DrawingItemRow, type ProjectDrawings } from '@/data/api'
import { DRAWING_PHASES, type DesignAnswer, type DesignListKind, type DrawingPhase } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { useAddItem, useAnswer, useApplyDefaults, useNote, usePhase, useProjectDrawings, useRaise, useRemoveItem, useUpdateItem } from './hooks'
import { LineDialog, type LineDraft } from './LineDialog'
import { useProjectId } from '@/features/projects/ProjectRefRoute'

type Filter = 'all' | 'open' | 'no'

/**
 * The DE's drawing workspace: where the set is (received to As Built), the
 * drawing QC checklist by phase, and "Did you think about?" prompts. Both
 * lists start from the company defaults on the Admin page.
 */
export function DrawingsTab() {
  const projectId = useProjectId()
  const { data, isLoading } = useProjectDrawings(projectId)
  const [params, setParams] = useSearchParams()
  const list: DesignListKind = params.get('list') === 'prompts' ? 'prompt' : 'check'
  const [filter, setFilter] = useState<Filter>('all')
  const [adding, setAdding] = useState(false)
  const apply = useApplyDefaults(projectId ?? '')
  const add = useAddItem(projectId ?? '')

  if (isLoading) return <Skeleton className="h-96 rounded-xl" />
  if (!data) return <p className="text-sm text-muted-foreground">Project not found.</p>

  const setList = (k: DesignListKind) => {
    setFilter('all')
    setParams(k === 'prompt' ? { list: 'prompts' } : {}, { replace: true })
  }
  const firstCat = data.categories.find((c) => c.kind === list)

  return (
    <div className="space-y-4">
      <PhaseCard data={data} />

      {data.started && data.newDefaults > 0 && data.canEdit && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/40 px-4 py-3 text-sm">
          <span>
            {data.newDefaults} company default {data.newDefaults === 1 ? 'line is' : 'lines are'} not on this project yet.
          </span>
          <Button size="sm" variant="outline" onClick={() => apply.mutate()} disabled={apply.isPending}>
            Add {data.newDefaults === 1 ? 'it' : 'them'}
          </Button>
        </div>
      )}

      {!data.started ? (
        <Card className="items-center gap-3 p-8 text-center">
          <p className="font-display text-base font-semibold">No drawing checklist yet</p>
          <p className="max-w-md text-sm text-muted-foreground">
            Start from the company defaults: the drawing QC checklist for each phase and the "Did you think about?" prompts. You can add or remove lines for this project after.
          </p>
          {data.canEdit && (
            <Button onClick={() => apply.mutate()} disabled={apply.isPending}>
              Start from company defaults
            </Button>
          )}
        </Card>
      ) : (
        <Card className="gap-0 overflow-hidden py-0">
          <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2.5 sm:px-4">
            <Segmented
              label="List"
              value={list}
              onChange={setList}
              options={[
                { value: 'check', label: `Drawing checklist ${data.checkProgress.percent}%` },
                { value: 'prompt', label: `Did you think about? ${data.promptProgress.total - data.promptProgress.open} of ${data.promptProgress.total}` },
              ]}
            />
            <Segmented
              label="Show"
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: 'All' },
                { value: 'open', label: 'Open' },
                ...(list === 'prompt' ? [{ value: 'no' as const, label: `No (${data.promptProgress.no})` }] : []),
              ]}
            />
            {data.canEdit && (
              <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setAdding(true)}>
                <Plus /> Add a line
              </Button>
            )}
          </div>
          {list === 'check' ? <CheckList data={data} filter={filter} /> : <PromptList data={data} filter={filter} />}
        </Card>
      )}

      {firstCat && (
        <LineDialog
          open={adding}
          onOpenChange={setAdding}
          kind={list}
          categories={data.categories}
          initial={{ text: '', hint: '', categoryId: firstCat.id, phase: list === 'check' ? data.phase : null }}
          title={`Add to ${DESIGN_LIST_LABEL[list]}`}
          description="Adds the line to this project only. Admins change the company defaults on the Admin page."
          saveLabel="Add line"
          pending={add.isPending}
          onSave={(input) => add.mutate({ ...input, kind: list }, { onSuccess: () => setAdding(false) })}
        />
      )}
    </div>
  )
}

// ---------- Phase tracker ----------

function PhaseCard({ data }: { data: ProjectDrawings }) {
  const phase = usePhase(data.projectId)
  const current = DRAWING_PHASES.indexOf(data.phase)
  const next = nextDrawingPhase(data.phase)
  const p = data.promptProgress
  return (
    <Card className="gap-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Drawing phase</div>
          <div className="font-display text-lg font-bold text-div-navy dark:text-white">{DRAWING_PHASE_LABEL[data.phase]}</div>
          {data.phaseUpdatedAt && (
            <div className="text-xs text-muted-foreground">
              Since {formatDate(data.phaseUpdatedAt.slice(0, 10))}
              {data.phaseUpdatedByName && `, set by ${data.phaseUpdatedByName}`}
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {data.drawingSet && (
            <Button variant="outline" size="sm" asChild>
              <Link to={data.drawingSet.link}>
                {data.drawingSet.number}
                {data.drawingSet.currentLabel && <span className="text-muted-foreground">{data.drawingSet.currentLabel}</span>}
              </Link>
            </Button>
          )}
          {data.canEdit && next && (
            <Button size="sm" onClick={() => phase.mutate(next)} disabled={phase.isPending}>
              Move to {DRAWING_PHASE_LABEL[next]} <ArrowRight />
            </Button>
          )}
        </div>
      </div>

      <ol className="grid grid-cols-3 gap-1.5 sm:grid-cols-6" aria-label="Drawing phases">
        {DRAWING_PHASES.map((ph, i) => {
          const prog = data.byPhase[ph]
          const state = i < current ? 'done' : i === current ? 'current' : 'next'
          return (
            <li key={ph}>
              <button
                type="button"
                disabled={!data.canEdit || phase.isPending}
                aria-current={state === 'current' ? 'step' : undefined}
                title={data.canEdit ? `Set phase to ${DRAWING_PHASE_LABEL[ph]}` : undefined}
                onClick={() => ph !== data.phase && phase.mutate(ph)}
                className="group w-full text-left disabled:cursor-default"
              >
                <div
                  className={cn(
                    'h-1.5 rounded-full',
                    state === 'done' ? 'bg-div-capri' : state === 'current' ? 'bg-div-blue' : 'bg-muted',
                  )}
                />
                <div className={cn('mt-1.5 flex items-center gap-1 text-xs font-semibold', state === 'next' && 'text-muted-foreground', 'group-enabled:group-hover:underline')}>
                  {state === 'done' && <Check className="size-3 text-[#00776f] dark:text-div-capri" aria-hidden />}
                  {DRAWING_PHASE_LABEL[ph]}
                </div>
                <div className="text-[11px] text-muted-foreground tabular-nums">
                  {prog.total ? `${prog.done + prog.na} of ${prog.total}` : 'No lines'}
                </div>
              </button>
            </li>
          )
        })}
      </ol>

      <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted-foreground">
        <span>
          Checklist <b className="text-foreground tabular-nums">{data.checkProgress.percent}%</b>, {data.checkProgress.open} open
        </span>
        <span>
          Did you think about? <b className="text-foreground tabular-nums">{p.total - p.open}</b> of {p.total} answered
          {p.no > 0 && `, ${p.no} no`}
          {p.noWithoutIssue > 0 && <span className="font-semibold text-[#a35a00] dark:text-div-orange">, {p.noWithoutIssue} with no issue or RFI</span>}
        </span>
      </div>
    </Card>
  )
}

// ---------- Drawing checklist ----------

function CheckList({ data, filter }: { data: ProjectDrawings; filter: Filter }) {
  const current = DRAWING_PHASES.indexOf(data.phase)
  // Finished phases before the current one start folded so the work left is on screen
  const [folded, setFolded] = useState<Set<DrawingPhase>>(
    () => new Set(DRAWING_PHASES.filter((ph, i) => i < current && data.byPhase[ph].open === 0)),
  )
  const toggle = (ph: DrawingPhase) =>
    setFolded((s) => {
      const n = new Set(s)
      if (n.has(ph)) n.delete(ph)
      else n.add(ph)
      return n
    })
  const sections = DRAWING_PHASES.map((ph) => ({
    phase: ph,
    rows: data.checks.filter((c) => c.phase === ph && (filter === 'all' || c.answer === null)),
  })).filter((s) => s.rows.length > 0)

  if (!sections.length) return <Empty>{filter === 'open' ? 'Nothing open. Every line is done or N/A.' : 'No checklist lines on this project.'}</Empty>
  return (
    <div className="divide-y">
      {sections.map(({ phase, rows }) => {
        const prog = data.byPhase[phase]
        const open = !folded.has(phase)
        const revisions = data.drawingSet?.revisions.filter((r) => r.phase === phase) ?? []
        return (
          <section key={phase} aria-label={`${DRAWING_PHASE_LABEL[phase]} checklist`}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-muted/40 px-3 py-2 sm:px-4">
              <button type="button" onClick={() => toggle(phase)} aria-expanded={open} className="flex items-center gap-1.5 text-sm font-semibold">
                {open ? <ChevronDown className="size-4" aria-hidden /> : <ChevronRight className="size-4" aria-hidden />}
                {DRAWING_PHASE_LABEL[phase]}
              </button>
              {phase === data.phase && <span className="rounded-md bg-div-blue/10 px-1.5 py-0.5 text-[11px] font-semibold text-div-blue-deep dark:text-div-blue">Current</span>}
              <span className="text-xs text-muted-foreground tabular-nums">
                {prog.done + prog.na} of {prog.total}
              </span>
              {revisions.length > 0 && (
                <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground sm:ml-auto">
                  Set issued:
                  {revisions.map((r) => (
                    <Link key={r.id} to={r.link} className={cn('text-link hover:underline', r.status === 'superseded' && 'text-muted-foreground')}>
                      {r.label} {formatDate(r.issuedAt.slice(0, 10))}
                    </Link>
                  ))}
                </span>
              )}
            </div>
            {open && (
              <ul className="divide-y">
                {rows.map((row) => (
                  <CheckRow key={row.id} row={row} data={data} />
                ))}
              </ul>
            )}
          </section>
        )
      })}
    </div>
  )
}

function CheckRow({ row, data }: { row: DrawingItemRow; data: ProjectDrawings }) {
  const answer = useAnswer(data.projectId)
  const set = (a: DesignAnswer | null) => answer.mutate({ itemId: row.id, answer: row.answer === a ? null : a })
  const done = row.answer === 'yes'
  const na = row.answer === 'na'
  return (
    <li className="flex items-start gap-3 px-3 py-2 sm:px-4">
      <button
        type="button"
        aria-pressed={done}
        aria-label={`Done: ${row.text}`}
        disabled={!data.canEdit}
        onClick={() => set('yes')}
        className={cn(
          'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md border transition focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
          done ? 'border-div-capri bg-div-capri text-white' : 'bg-background hover:border-div-blue dark:bg-input/30',
        )}
      >
        {done && <Check className="size-3.5" aria-hidden />}
      </button>
      <div className="min-w-0 flex-1">
        <div className={cn('text-sm', (done || na) && 'text-muted-foreground', na && 'line-through')}>{row.text}</div>
        <div className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
          <span>{row.categoryName}</span>
          {row.hint && <span>{row.hint}</span>}
        </div>
      </div>
      {row.answer && (
        <span className="hidden shrink-0 text-right text-[11px] leading-tight text-muted-foreground sm:block">
          {row.answeredByName}
          {row.revisionLabel && <span className="block">on {row.revisionLabel}</span>}
        </span>
      )}
      <button
        type="button"
        aria-pressed={na}
        aria-label={`Not applicable: ${row.text}`}
        disabled={!data.canEdit}
        onClick={() => set('na')}
        className={cn('shrink-0 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold', na ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:text-foreground')}
      >
        N/A
      </button>
      {data.canEdit && <RowMenu row={row} data={data} />}
    </li>
  )
}

// ---------- Did you think about? ----------

const ANSWERS: { value: DesignAnswer; label: string; on: string }[] = [
  { value: 'yes', label: 'Yes', on: 'bg-div-capri/15 text-[#00776f] dark:text-div-capri' },
  { value: 'no', label: 'No', on: 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange' },
  { value: 'na', label: 'N/A', on: 'bg-secondary text-foreground' },
]

function PromptList({ data, filter }: { data: ProjectDrawings; filter: Filter }) {
  const rows = data.prompts.filter((p) => (filter === 'open' ? p.answer === null : filter === 'no' ? p.answer === 'no' : true))
  const groups = data.categories
    .filter((c) => c.kind === 'prompt')
    .map((c) => ({ cat: c, rows: rows.filter((r) => r.categoryId === c.id), all: data.prompts.filter((r) => r.categoryId === c.id) }))
    .filter((g) => g.rows.length > 0)
  if (!groups.length) return <Empty>{filter === 'all' ? 'No prompts on this project.' : 'Nothing here.'}</Empty>
  return (
    <div className="divide-y">
      {groups.map(({ cat, rows: list, all }) => {
        const answered = all.filter((r) => r.answer).length
        return (
          <section key={cat.id} aria-label={cat.name}>
            <div className="flex items-center gap-3 bg-muted/40 px-3 py-2 sm:px-4">
              <h3 className="text-sm font-semibold">{cat.name}</h3>
              <span className="text-xs text-muted-foreground tabular-nums">
                {answered} of {all.length}
              </span>
            </div>
            <ul className="divide-y">
              {list.map((row) => (
                <PromptRow key={row.id} row={row} data={data} />
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}

function PromptRow({ row, data }: { row: DrawingItemRow; data: ProjectDrawings }) {
  const answer = useAnswer(data.projectId)
  const raise = useRaise()
  const [showNote, setShowNote] = useState(false)
  const noteOpen = showNote || row.answer === 'no' || !!row.note
  return (
    <li className="px-3 py-2 sm:px-4">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1.5">
        <div className="min-w-48 flex-1">
          <div className="text-sm">{row.text}</div>
          {row.hint && <div className="text-xs text-muted-foreground">{row.hint}</div>}
        </div>
        <div className="flex items-center gap-1">
          <div className="inline-flex rounded-lg border p-0.5" role="group" aria-label={`Answer: ${row.text}`}>
            {ANSWERS.map((a) => (
              <button
                key={a.value}
                type="button"
                aria-pressed={row.answer === a.value}
                disabled={!data.canEdit}
                onClick={() => answer.mutate({ itemId: row.id, answer: row.answer === a.value ? null : a.value })}
                className={cn(
                  'min-w-10 rounded-md px-2 py-0.5 text-xs font-semibold text-muted-foreground transition hover:text-foreground',
                  row.answer === a.value && a.on,
                )}
              >
                {a.label}
              </button>
            ))}
          </div>
          {data.canEdit && (
            <Button
              size="xs"
              variant="ghost"
              className={cn('text-muted-foreground', noteOpen && 'invisible')}
              aria-hidden={noteOpen || undefined}
              tabIndex={noteOpen ? -1 : undefined}
              onClick={() => setShowNote(true)}
            >
              Note
            </Button>
          )}
          {data.canEdit && <RowMenu row={row} data={data} />}
        </div>
      </div>
      {(noteOpen || row.raised) && (
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          {noteOpen && <NoteInput row={row} disabled={!data.canEdit} autoFocus={showNote && !row.note} />}
          {row.raised ? (
            <Link to={row.raised.link} className="text-xs font-semibold text-link hover:underline">
              {row.raised.label}
            </Link>
          ) : (
            row.answer === 'no' &&
            data.canEdit && (
              <span className="flex gap-1.5">
                <Button size="xs" variant="outline" disabled={raise.isPending} onClick={() => raise.mutate({ itemId: row.id, kind: 'issue' })}>
                  Log issue
                </Button>
                <Button size="xs" variant="outline" disabled={raise.isPending} onClick={() => raise.mutate({ itemId: row.id, kind: 'rfi' })}>
                  Draft RFI
                </Button>
              </span>
            )
          )}
        </div>
      )}
    </li>
  )
}

function NoteInput({ row, disabled, autoFocus }: { row: DrawingItemRow; disabled: boolean; autoFocus: boolean }) {
  const note = useNote()
  const [value, setValue] = useState(row.note)
  const save = () => value.trim() !== row.note && note.mutate({ itemId: row.id, note: value })
  return (
    <Input
      aria-label={`Note: ${row.text}`}
      value={value}
      disabled={disabled}
      autoFocus={autoFocus}
      placeholder={row.answer === 'no' ? 'Why not, and what is needed' : 'Add a note'}
      onChange={(e) => setValue(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
      className="h-8 min-w-0 basis-full text-sm sm:max-w-xl sm:flex-1 sm:basis-0"
    />
  )
}

// ---------- Shared parts ----------

function RowMenu({ row, data }: { row: DrawingItemRow; data: ProjectDrawings }) {
  const [editing, setEditing] = useState(false)
  const update = useUpdateItem()
  const remove = useRemoveItem()
  const initial: LineDraft = { text: row.text, hint: row.hint, categoryId: row.categoryId, phase: row.phase }
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon-xs" variant="ghost" aria-label={`More for ${row.text}`} className="shrink-0 text-muted-foreground">
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setEditing(true)}>
            <Pencil /> Edit on this project
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => remove.mutate(row.id)}>
            <Trash2 /> Remove from this project
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <LineDialog
        open={editing}
        onOpenChange={setEditing}
        kind={row.kind}
        categories={data.categories}
        initial={initial}
        title="Edit line"
        description={row.defaultId ? 'Changes this project only. The company default stays as it is.' : undefined}
        saveLabel="Save"
        pending={update.isPending}
        onSave={(input) => update.mutate({ itemId: row.id, input }, { onSuccess: () => setEditing(false) })}
      />
    </>
  )
}

function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="inline-flex max-w-full overflow-x-auto rounded-lg border p-0.5" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap text-muted-foreground transition hover:text-foreground',
            value === o.value && 'bg-secondary text-foreground',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="px-4 py-8 text-center text-sm text-muted-foreground">{children}</p>
}
