import { ChevronRight, ClipboardCheck, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { SIGNOFF_LABEL, SIGNOFF_ROLES, summarizeProjectChecklists, type ChecklistSummary } from '@/data/api'
import { cn } from '@/lib/utils'
import { ApplyTemplateDialog } from './ApplyTemplateDialog'
import { useChecklists } from './hooks'
import { CATEGORY_ICON, ChecklistStatusBadge, ProgressBar, progressNote } from './parts'

const SIGNOFF_INITIAL = { lead: 'L', de: 'D', pm: 'P' } as const

function Stat({ label, value, note, tone }: { label: string; value: string; note: string; tone?: 'red' | 'capri' }) {
  return (
    <Card className="gap-1 rounded-3xl px-4 py-4 sm:px-5">
      <div className="text-xs font-semibold text-muted-foreground">{label}</div>
      <div
        className={cn(
          'font-display text-3xl font-bold tabular-nums text-div-navy dark:text-white',
          tone === 'red' && 'text-div-red dark:text-div-red',
          tone === 'capri' && 'text-[#00776f] dark:text-div-capri',
        )}
      >
        {value}
      </div>
      <div className="text-xs text-muted-foreground">{note}</div>
    </Card>
  )
}

function SignoffDots({ summary }: { summary: ChecklistSummary }) {
  const signed = new Set(summary.checklist.signoffs.map((s) => s.role))
  return (
    <span className="flex gap-1" aria-label={`Signed by ${SIGNOFF_ROLES.filter((r) => signed.has(r)).map((r) => SIGNOFF_LABEL[r]).join(', ') || 'nobody yet'}`}>
      {SIGNOFF_ROLES.map((r) => (
        <span
          key={r}
          title={SIGNOFF_LABEL[r]}
          className={cn(
            'flex size-5 items-center justify-center rounded-full text-[10px] font-bold',
            signed.has(r) ? 'bg-div-capri text-white' : 'border border-dashed border-muted-foreground/40 text-muted-foreground',
          )}
        >
          {SIGNOFF_INITIAL[r]}
        </span>
      ))}
    </span>
  )
}

function ChecklistRow({ s }: { s: ChecklistSummary }) {
  const { checklist: c, progress } = s
  const Icon = CATEGORY_ICON[c.category]
  return (
    <li>
      <Link to={c.id} className="-mx-2 flex items-center gap-3 rounded-2xl px-2 py-3 hover:bg-muted/60 focus-visible:outline-2">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-div-blue-deep dark:text-div-blue">
          <Icon className="size-5" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="truncate text-sm font-semibold">{c.name}</span>
            {c.scope && <span className="truncate text-xs text-muted-foreground">{c.scope}</span>}
            <ChecklistStatusBadge status={s.status} className="sm:ml-auto" />
          </span>
          <span className="mt-2 flex items-center gap-3">
            <ProgressBar progress={progress} className="flex-1" />
            <span className="w-9 shrink-0 text-right font-display text-sm font-bold tabular-nums">{progress.percent}%</span>
          </span>
          <span className="mt-1.5 flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span className={cn(progress.failsWithoutIssue > 0 && 'font-semibold text-div-red')}>
              {progressNote(progress)}
              {progress.failsWithoutIssue > 0 && `, ${progress.failsWithoutIssue} need an issue`}
            </span>
            <SignoffDots summary={s} />
          </span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </Link>
    </li>
  )
}

export function ChecklistsTab() {
  const { projectId = '' } = useParams()
  const { data, isLoading } = useChecklists(projectId)
  const [applyTo, setApplyTo] = useState<string | null>(null)

  if (isLoading || !data)
    return (
      <div className="space-y-4" aria-busy="true">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24 rounded-3xl" />
          ))}
        </div>
        <Skeleton className="h-64 rounded-3xl" />
      </div>
    )

  const summary = summarizeProjectChecklists(
    data.map((s) => s.checklist),
    data.flatMap((s) => (s.location ? [s.location] : [])),
  )
  const failsNeedingIssue = summary.progress.failsWithoutIssue
  const rooms = summary.rooms.map((room) => ({ room, lists: data.filter((s) => (s.checklist.locationId ?? 'none') === room.key) }))

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-muted-foreground">DPC checklists for each room. Pass, fail or N/A each line in the field, log failed lines as issues, then sign off as lead, DE and PM.</p>
        <Button onClick={() => setApplyTo('')}>
          <Plus /> Apply template
        </Button>
      </div>

      {data.length === 0 ? (
        <Card className="items-center gap-3 rounded-3xl px-6 py-12 text-center">
          <ClipboardCheck className="size-10 text-div-blue" aria-hidden />
          <div className="font-display text-lg font-bold">No checklists yet</div>
          <p className="max-w-sm text-sm text-muted-foreground">Apply a rack build, audio, video, control or network template to a room to start commissioning.</p>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <Stat label="Complete" value={`${summary.progress.percent}%`} note={`${summary.progress.checked} of ${summary.progress.total} lines checked`} tone={summary.progress.percent === 100 ? 'capri' : undefined} />
            <Stat
              label="Signed off"
              value={`${summary.signedOff} of ${summary.checklists}`}
              note={summary.signedOff === summary.checklists ? 'Every checklist signed' : 'Checklists with all three signatures'}
              tone={summary.signedOff === summary.checklists ? 'capri' : undefined}
            />
            <Stat
              label="Failed lines"
              value={String(summary.progress.failed)}
              note={failsNeedingIssue ? `${failsNeedingIssue} still need an issue` : summary.progress.failed ? 'All logged as issues' : 'Nothing failed'}
              tone={summary.progress.failed ? 'red' : undefined}
            />
            <Stat label="Open lines" value={String(summary.progress.open)} note={`Across ${summary.rooms.length} ${summary.rooms.length === 1 ? 'room' : 'rooms'}`} />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {rooms.map(({ room, lists }) => (
              <Card key={room.key} className="gap-3 rounded-3xl px-5 py-5" aria-label={room.room}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-muted-foreground">{room.building || 'Project wide'}</div>
                    <h3 className="truncate font-display text-base font-bold">{room.room}</h3>
                  </div>
                  <div className="text-right">
                    <div className="font-display text-2xl font-bold tabular-nums text-div-navy dark:text-white">{room.progress.percent}%</div>
                    <div className="text-xs text-muted-foreground">room complete</div>
                  </div>
                </div>
                <ul className="divide-y">
                  {lists.map((s) => (
                    <ChecklistRow key={s.checklist.id} s={s} />
                  ))}
                </ul>
                {room.locationId && (
                  <Button variant="ghost" size="sm" className="self-start" onClick={() => setApplyTo(room.locationId)}>
                    <Plus /> Add a checklist to {room.room}
                  </Button>
                )}
              </Card>
            ))}
          </div>
        </>
      )}

      {applyTo !== null && <ApplyTemplateDialog projectId={projectId} open onOpenChange={(o) => !o && setApplyTo(null)} defaultLocationId={applyTo} />}
    </div>
  )
}
