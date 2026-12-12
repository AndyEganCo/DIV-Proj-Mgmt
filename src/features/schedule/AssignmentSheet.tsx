import { ArrowRight, MapPin } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { UserAvatar } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { userName, workingDaysIn, type ScheduledAssignment } from '@/data/api'
import type { AssignmentStatus, Sprint, User } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { WORK_TYPE_COLOR } from './layout'

const STATUS_STYLE: Record<AssignmentStatus, string> = {
  Planned: 'bg-muted text-muted-foreground',
  'In Progress': 'bg-div-blue/15 text-div-blue-deep dark:text-div-blue',
  Complete: 'bg-div-capri/15 text-[#00776f] dark:text-div-capri',
}

export function AssignmentStatusBadge({ status }: { status: AssignmentStatus }) {
  return <span className={cn('inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold', STATUS_STYLE[status])}>{status}</span>
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <dt className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  )
}

function sprintLabel(a: ScheduledAssignment, sprints: Sprint[]) {
  const hit = sprints.filter((s) => s.start <= a.end && a.start <= s.end).map((s) => s.number)
  if (!hit.length) return 'Between sprints'
  return hit.length === 1 ? `Sprint ${hit[0]}` : `Sprints ${hit[0]} to ${hit.at(-1)}`
}

export function AssignmentSheet({
  assignment,
  person,
  sprints,
  onOpenChange,
}: {
  assignment: ScheduledAssignment | null
  person: User | undefined
  sprints: Sprint[]
  onOpenChange: (open: boolean) => void
}) {
  const a = assignment
  return (
    <Sheet open={!!a} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        {a && (
          <>
            <div className="h-1.5 w-full shrink-0" style={{ backgroundColor: a.project.color }} />
            <SheetHeader className="pt-2">
              <div className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                {a.project.code} · {a.project.number}
              </div>
              <SheetTitle className="font-display text-xl">{a.title}</SheetTitle>
              <SheetDescription>{a.project.name}</SheetDescription>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <AssignmentStatusBadge status={a.status} />
                <span
                  className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold text-white"
                  style={{ backgroundColor: WORK_TYPE_COLOR[a.workType] }}
                >
                  {a.workType}
                </span>
                {a.onSite && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold">
                    <MapPin className="size-3" /> On site
                  </span>
                )}
              </div>
            </SheetHeader>

            <div className="space-y-6 px-4 pb-6">
              {person && (
                <div className="flex items-center gap-3 rounded-2xl bg-muted/60 p-3">
                  <UserAvatar user={person} className="size-10" />
                  <div className="min-w-0">
                    <div className="font-semibold">{person.name}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      {person.title} · {person.region}
                    </div>
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <div className="flex items-baseline justify-between text-sm">
                  <span className="font-semibold">Percent complete</span>
                  <span className="font-display text-lg font-bold">{a.percentComplete}%</span>
                </div>
                <Progress value={a.percentComplete} aria-label="Percent complete" />
              </div>

              <dl className="grid grid-cols-2 gap-x-4 gap-y-4">
                <Field label="Dates">
                  {formatDate(a.start, 'MMM d')} to {formatDate(a.end)}
                </Field>
                <Field label="Sprint">{sprintLabel(a, sprints)}</Field>
                <Field label="Working days">{workingDaysIn(a)}</Field>
                <Field label="Allocation">{a.allocation}%</Field>
                <Field label="Requested by">{userName(a.requestedById) || 'Not recorded'}</Field>
                <Field label="Approved by">{userName(a.approvedById) || 'Pending'}</Field>
                {a.notes && (
                  <div className="col-span-2">
                    <Field label="Notes">{a.notes}</Field>
                  </div>
                )}
              </dl>

              <div className="flex flex-wrap gap-2">
                <Button asChild>
                  <Link to={`/projects/${a.projectId}`}>
                    Open project <ArrowRight />
                  </Link>
                </Button>
                <Button asChild variant="outline">
                  <Link to={`/projects/${a.projectId}/team`}>Project team</Link>
                </Button>
              </div>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}
