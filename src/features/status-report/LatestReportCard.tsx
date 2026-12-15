import { Link } from 'react-router'
import { formatDate } from '@/lib/dates'
import { SectionCard } from '@/features/projects/ProjectOverviewPage'
import { useProjectStatus } from './hooks'
import { HealthBadge } from './parts'
import { projectRefOf } from '@/lib/projectRef'

/** The beta project overview's status card: the last report that went out, and any open draft */
export function LatestReportCard({ projectId }: { projectId: string }) {
  const { data } = useProjectStatus(projectId)
  const base = `/projects/${projectRefOf(projectId)}/status`
  const latest = data?.latest
  return (
    <SectionCard
      title="Status report"
      action={
        <Link to={base} className="text-xs font-semibold text-link hover:underline">
          {latest ? 'All reports' : 'Open'}
        </Link>
      }
    >
      {!data ? null : latest ? (
        <div className="space-y-2 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link to={`${base}/${latest.id}`} className="font-medium hover:underline">
              Week of {formatDate(latest.weekOf, 'MMM d')}
            </Link>
            <HealthBadge status={latest.health.overall} />
          </div>
          {latest.narrative.summary && <p className="line-clamp-3 text-muted-foreground">{latest.narrative.summary}</p>}
          {data.draft && <p className="text-xs text-muted-foreground">Next week's draft is started.</p>}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{data.draft ? 'The first report is in draft.' : 'No report published yet.'}</p>
      )}
    </SectionCard>
  )
}
