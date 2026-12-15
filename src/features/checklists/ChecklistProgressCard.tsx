import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { WHOLE_SITE } from '@/data/api'
import { cn } from '@/lib/utils'
import { useChecklistSummary } from './hooks'
import { ProgressBar } from './parts'
import { projectRefOf } from '@/lib/projectRef'

/** Checklist progress by discipline, for the project overview. */
export function ChecklistProgressCard({ projectId }: { projectId: string }) {
  const { data } = useChecklistSummary(projectId)
  const base = `/projects/${projectRefOf(projectId)}/checklists`
  return (
    <Card className="gap-4 rounded-3xl">
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="font-display text-base">Checklists</CardTitle>
        <Link to={base} className="flex shrink-0 items-center gap-1 text-xs font-semibold text-link hover:underline">
          {data?.checklists ? 'All checklists' : 'Start a checklist'} <ArrowRight className="size-3" aria-hidden />
        </Link>
      </CardHeader>
      <CardContent>
        {!data ? (
          <Skeleton className="h-24 rounded-2xl" />
        ) : data.checklists === 0 ? (
          <p className="text-sm text-muted-foreground">No checklists yet. Pre-commissioning starts once IFC drawings are out.</p>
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
                  {data.progress.failed} {data.progress.failed === 1 ? 'problem' : 'problems'}
                </span>
              )}
            </div>
            <ul className="space-y-2.5">
              {data.byChecklist.map((c) => (
                <li key={c.id}>
                  <Link to={`${base}/${c.id}`} className="group block rounded-lg focus-visible:outline-2">
                    <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
                      <span className="min-w-0 truncate group-hover:text-link group-hover:underline">
                        {c.name}
                        {c.where !== WHOLE_SITE && <span className="text-muted-foreground">, {c.where}</span>}
                      </span>
                      <span className="shrink-0 text-xs font-semibold tabular-nums">{c.progress.percent}%</span>
                    </div>
                    <ProgressBar progress={c.progress} />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
