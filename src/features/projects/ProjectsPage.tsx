import { AlertTriangle, MapPin } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Card, CardContent } from '@/components/ui/card'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Skeleton } from '@/components/ui/skeleton'
import { VIEW_SCOPE_MINE } from '@/data/api'
import type { ViewScope } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { useMyViewScope, useProjects } from './hooks'
import { STAGE_LABEL, STAGES } from './stage'
import { projectRefOf } from '@/lib/projectRef'

export function ProjectsPage() {
  const { data: all, isLoading } = useProjects()
  const { data: myScope } = useMyViewScope()
  // Opens on the view the admin set for this person; they can switch within what they are allowed
  const [pick, setPick] = useState<ViewScope | null>(null)
  const scope: ViewScope | null = myScope ? (pick && myScope.choices.includes(pick) ? pick : myScope.scope) : null
  const projects = useMemo(() => {
    const ids = myScope && scope ? myScope.projects[scope] : null
    return ids ? all?.filter((p) => ids.includes(p.id)) : all
  }, [all, myScope, scope])
  const everyone = scope === 'everyone' || !myScope
  return (
    <div>
      <PageHeader
        title={everyone ? 'All projects' : 'Projects'}
        description={everyone ? 'Every active Diversified job in the pilot.' : `${VIEW_SCOPE_MINE[scope!]}, as set for you by an admin.`}
        actions={
          myScope && myScope.choices.length > 1 ? (
            <SearchSelect aria-label="Show" value={scope ?? ''} onChange={(e) => setPick(e.target.value as ViewScope)}>
              {myScope.choices.map((c) => (
                <SearchSelectOption key={c} value={c}>
                  {VIEW_SCOPE_MINE[c]}
                </SearchSelectOption>
              ))}
            </SearchSelect>
          ) : undefined
        }
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {isLoading && Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-44 rounded-xl" />)}
        {!isLoading && projects?.length === 0 && (
          <p className="text-sm text-muted-foreground">No projects in this view yet. Switch to {myScope?.canSeeAll ? 'Everyone' : 'another view'} to see more.</p>
        )}
        {projects?.map((p) => {
          const stageIdx = STAGES.indexOf(p.stage)
          return (
            <Link key={p.id} to={`/projects/${projectRefOf(p.id)}`} className="group">
              <Card className="h-full gap-4 overflow-hidden rounded-xl py-0 transition group-hover:border-div-blue">
                <div className="h-1.5" style={{ backgroundColor: p.color }} />
                <CardContent className="flex flex-1 flex-col gap-3 px-6 pb-6">
                  <div className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                    {p.number}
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
