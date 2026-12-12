import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { useChecklistSummary } from './hooks'
import { ProgressBar } from './parts'

/** Checklist progress per room, for the project overview. */
export function ChecklistProgressCard({ projectId }: { projectId: string }) {
  const { data } = useChecklistSummary(projectId)
  const base = `/projects/${projectId}/checklists`
  return (
    <Card className="gap-4 rounded-3xl">
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="font-display text-base">Checklists</CardTitle>
        <Link to={base} className="flex shrink-0 items-center gap-1 text-xs font-semibold text-link hover:underline">
          {data?.checklists ? 'All checklists' : 'Apply a template'} <ArrowRight className="size-3" aria-hidden />
        </Link>
      </CardHeader>
      <CardContent>
        {!data ? (
          <Skeleton className="h-24 rounded-2xl" />
        ) : data.checklists === 0 ? (
          <p className="text-sm text-muted-foreground">No checklists yet. They start when racks are built and rooms are ready to commission.</p>
        ) : (
          <div className="space-y-4">
            <div className="flex items-end justify-between gap-3">
              <div>
                <div className={cn('font-display text-2xl font-bold tabular-nums text-div-navy dark:text-white', data.progress.percent === 100 && 'text-[#00776f] dark:text-div-capri')}>
                  {data.progress.percent}%
                </div>
                <div className="text-xs text-muted-foreground">
                  {data.signedOff} of {data.checklists} signed off
                </div>
              </div>
              {data.progress.failed > 0 && (
                <span className="rounded-full bg-div-red/15 px-2.5 py-0.5 text-xs font-semibold text-div-red">
                  {data.progress.failed} failed {data.progress.failed === 1 ? 'line' : 'lines'}
                </span>
              )}
            </div>
            <ul className="space-y-2.5">
              {data.rooms.map((r) => (
                <li key={r.key}>
                  <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
                    <span className="min-w-0 truncate">{r.room}</span>
                    <span className="shrink-0 text-xs font-semibold tabular-nums">{r.progress.percent}%</span>
                  </div>
                  <ProgressBar progress={r.progress} />
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
