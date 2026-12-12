import { AlertTriangle, MapPin } from 'lucide-react'
import { Link } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { formatDate } from '@/lib/dates'
import { useProjects } from './hooks'
import { STAGE_LABEL, STAGES } from './stage'

export function ProjectsPage() {
  const { data: projects, isLoading } = useProjects()
  return (
    <div>
      <PageHeader title="All Projects" highlight="Projects" description="Every active Diversified job in the pilot." />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {isLoading && Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-44 rounded-3xl" />)}
        {projects?.map((p) => {
          const stageIdx = STAGES.indexOf(p.stage)
          return (
            <Link key={p.id} to={`/projects/${p.id}`} className="group">
              <Card className="h-full gap-4 overflow-hidden rounded-3xl py-0 transition group-hover:shadow-lg group-hover:border-div-blue">
                <div className="h-1.5" style={{ backgroundColor: p.color }} />
                <CardContent className="flex flex-1 flex-col gap-3 px-6 pb-6">
                  <div className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                    {p.code} · {p.number}
                  </div>
                  <div>
                    <h2 className="text-lg leading-snug font-bold">{p.name}</h2>
                    <div className="text-sm text-muted-foreground">{p.client.name}</div>
                  </div>
                  <div className="flex items-center gap-1 text-xs text-muted-foreground">
                    <MapPin className="size-3" /> {p.siteAddress}
                  </div>
                  <div className="flex gap-1" aria-label={`Stage: ${STAGE_LABEL[p.stage]}`}>
                    {STAGES.map((s, i) => (
                      <div key={s} className={`h-1.5 flex-1 rounded-full ${i <= stageIdx ? 'bg-div-blue-deep dark:bg-div-blue' : 'bg-muted'}`} />
                    ))}
                  </div>
                  <div className="mt-auto flex items-center justify-between text-sm">
                    <span className="font-semibold">{STAGE_LABEL[p.stage]}</span>
                    <span className="text-muted-foreground">Install {formatDate(p.installDate, 'MMM d')}</span>
                  </div>
                  <div className="flex items-center gap-3 text-sm">
                    <span>
                      <b>{p.openIssues}</b> open issues
                    </span>
                    {p.pastDueIssues > 0 && (
                      <span className="flex items-center gap-1 font-semibold text-div-red">
                        <AlertTriangle className="size-3.5" /> {p.pastDueIssues} past due
                      </span>
                    )}
                  </div>
                </CardContent>
              </Card>
            </Link>
          )
        })}
      </div>
    </div>
  )
}
