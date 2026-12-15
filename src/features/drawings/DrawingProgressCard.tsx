import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { DRAWING_PHASE_LABEL } from '@/data/api'
import { DRAWING_PHASES } from '@/data/types'
import { cn } from '@/lib/utils'
import { useDrawingSummary } from './hooks'
import { projectRefOf } from '@/lib/projectRef'

/** Drawing phase and DE checklist progress, for the project overview. */
export function DrawingProgressCard({ projectId }: { projectId: string }) {
  const { data } = useDrawingSummary(projectId)
  const base = `/projects/${projectRefOf(projectId)}/drawings`
  const phaseIndex = data ? DRAWING_PHASES.indexOf(data.phase) : 0
  return (
    <Card className="gap-4">
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="font-display text-base">Drawings</CardTitle>
        <Link to={base} className="flex shrink-0 items-center gap-1 text-xs font-semibold text-link hover:underline">
          Open drawings <ArrowRight className="size-3" aria-hidden />
        </Link>
      </CardHeader>
      <CardContent>
        {!data ? (
          <Skeleton className="h-24 rounded-lg" />
        ) : !data.started ? (
          <p className="text-sm text-muted-foreground">No drawing checklist yet. The DE starts it from the company defaults.</p>
        ) : (
          <div className="space-y-3">
            <div className="flex items-end justify-between gap-3">
              <div>
                <div className="font-display text-lg font-bold text-div-navy dark:text-white" data-testid="drawing-phase">
                  {DRAWING_PHASE_LABEL[data.phase]}
                </div>
                <div className="text-xs text-muted-foreground">
                  Phase {phaseIndex + 1} of {DRAWING_PHASES.length}
                  {data.currentRevisionLabel && `, set at ${data.currentRevisionLabel}`}
                </div>
              </div>
              <div className="text-right">
                <div className={cn('font-display text-2xl font-bold tabular-nums text-div-navy dark:text-white', data.checkProgress.percent === 100 && 'text-[#00776f] dark:text-div-capri')}>
                  {data.checkProgress.percent}%
                </div>
                <div className="text-xs text-muted-foreground">checklist</div>
              </div>
            </div>
            <div className="flex gap-1" aria-hidden>
              {DRAWING_PHASES.map((p, i) => (
                <div key={p} className={cn('h-1.5 flex-1 rounded-full', i < phaseIndex ? 'bg-div-capri' : i === phaseIndex ? 'bg-div-blue' : 'bg-muted')} />
              ))}
            </div>
            <Link to={`${base}?list=prompts`} className="flex items-baseline justify-between gap-2 text-sm hover:underline">
              <span>Did you think about?</span>
              <span className="text-xs tabular-nums text-muted-foreground">
                {data.promptProgress.total - data.promptProgress.open} of {data.promptProgress.total} answered
              </span>
            </Link>
            {data.promptProgress.noWithoutIssue > 0 && (
              <p className="text-xs font-semibold text-[#a35a00] dark:text-div-orange">
                {data.promptProgress.noWithoutIssue} answered no with no issue or RFI
              </p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
