import { ChevronRight, MapPin } from 'lucide-react'
import { Link } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useOutsideProjects } from './hooks'
import { projectRef } from '@/lib/projectRef'

/** /portal on the beta: the projects this person was invited to. */
export function OutsideHomePage() {
  const { data: projects, isLoading, isError } = useOutsideProjects()
  return (
    <div>
      <PageHeader title="Your projects" description="Projects your Diversified team has shared with you." />
      {isLoading ? (
        <Skeleton className="h-28 rounded-xl" />
      ) : isError ? (
        <Card className="border-dashed">
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Could not load your projects. Check your connection, then reload.
          </CardContent>
        </Card>
      ) : !projects?.length ? (
        <Card className="border-dashed">
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            No projects are shared with you right now. Your project manager can invite you.
          </CardContent>
        </Card>
      ) : (
        <ul className="grid gap-3">
          {projects.map((p) => (
            <li key={p.id}>
              <Link
                to={`/portal/projects/${encodeURIComponent(projectRef(p))}`}
                className="group block rounded-xl focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                <Card className="flex-row items-center gap-4 p-4 transition-colors group-hover:border-div-blue/40 sm:p-5">
                  <div className="min-w-0 flex-1">
                    <div className="font-mono text-xs text-muted-foreground">{p.number}</div>
                    <h2 className="mt-0.5 font-display text-base font-semibold text-div-navy group-hover:text-link dark:text-white">{p.name}</h2>
                    <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      {p.clientName && <span>{p.clientName}</span>}
                      {p.siteAddress && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="size-3" /> {p.siteAddress}
                        </span>
                      )}
                      <span>
                        {p.openItems} open {p.openItems === 1 ? 'item' : 'items'}
                      </span>
                    </div>
                  </div>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
