import { ChevronRight, Plus } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { useMinutesList, useStartMinutes } from './hooks'
import { MeetingViewSwitch } from './MeetingViewSwitch'
import { useCanEditProject } from '@/features/issue-form/hooks'
import { ViewOnlyNote } from '@/features/issues/ViewOnlyNote'
import { useProjectId } from '@/features/projects/ProjectRefRoute'

/** /projects/:projectId/meeting/minutes: every call's minutes, newest first */
export function MinutesListPage() {
  const projectId = useProjectId() ?? ''
  const { data, isLoading } = useMinutesList(projectId)
  const start = useStartMinutes()
  const navigate = useNavigate()
  const draft = data?.find((m) => m.status === 'draft')
  const { data: canEdit = true } = useCanEditProject(projectId)

  async function begin() {
    if (draft) return navigate(draft.id)
    const m = await start.mutateAsync(projectId)
    navigate(m.id)
  }

  return (
    <div className="grid gap-4">
      <MeetingViewSwitch />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-div-navy dark:text-white">Meeting minutes</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Notes, decisions and action items from each call. Action items turn into issues in one click.
          </p>
        </div>
        {canEdit && (
          <Button onClick={begin} disabled={start.isPending}>
            <Plus /> {draft ? 'Continue draft' : "Start today's minutes"}
          </Button>
        )}
      </div>
      {!canEdit && <ViewOnlyNote />}
      {isLoading || !data ? (
        <Skeleton className="h-40 rounded-xl" />
      ) : data.length === 0 ? (
        <Card className="p-8 text-center text-sm text-muted-foreground">{canEdit ? 'No minutes yet. Start them at the top of the next call.' : 'No minutes yet.'}</Card>
      ) : (
        <Card className="gap-0 py-0">
          <ul className="divide-y">
            {data.map((m) => (
              <li key={m.id}>
                <Link to={m.id} className="flex items-center gap-4 px-4 py-3 hover:bg-muted/50">
                  <div className="w-14 shrink-0 text-center">
                    <div className="text-xs text-muted-foreground uppercase">{formatDate(m.date, 'MMM')}</div>
                    <div className="font-display text-xl font-bold text-div-navy dark:text-white">{formatDate(m.date, 'd')}</div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold">{m.title}</span>
                      <span
                        className={cn(
                          'rounded-md px-2 py-0.5 text-xs font-medium',
                          m.status === 'draft' ? 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange' : 'bg-muted text-muted-foreground',
                        )}
                      >
                        {m.status === 'draft' ? 'Draft' : 'Published'}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      {m.attendees.length + m.guests.length} attended, {m.decisions.length} {m.decisions.length === 1 ? 'decision' : 'decisions'},{' '}
                      {m.actionItems.length} action items ({m.openActions} open, {m.actionItems.filter((a) => a.issueId).length} on the issue list)
                    </div>
                  </div>
                  <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  )
}
