import { ArrowRight, MapPin } from 'lucide-react'
import { Link } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { getCurrentUser } from '@/data/api'
import { formatDate } from '@/lib/dates'
import { STAGE_LABEL } from '@/features/projects/stage'
import { usePortalProjects } from './hooks'

/** /portal: the client's projects. */
export function PortalHomePage() {
  const user = getCurrentUser()!
  const first = user.name.split(' ')[0]
  const { data: projects, isLoading } = usePortalProjects()

  return (
    <div>
      <PageHeader
        title={`Welcome, ${first}`}
        highlight={first}
        eyebrow={projects?.[0]?.clientName}
        description="Your projects with Diversified, and anything waiting on you."
      />
      {isLoading ? (
        <Skeleton className="h-40 rounded-3xl" />
      ) : !projects?.length ? (
        <Card className="rounded-3xl border-dashed">
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            No projects are shared with you yet. Your project manager will invite you.
          </CardContent>
        </Card>
      ) : (
        <ul className="grid gap-4">
          {projects.map((p) => (
            <li key={p.id}>
              <Link
                to={`/portal/projects/${p.id}`}
                className="group block rounded-3xl focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                <Card className="gap-4 rounded-3xl p-6 transition group-hover:shadow-md">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">{STAGE_LABEL[p.stage]}</div>
                      <h2 className="mt-1 font-display text-xl font-bold text-div-navy group-hover:text-link dark:text-white">{p.name}</h2>
                      <p className="mt-1 inline-flex items-center gap-1 text-sm text-muted-foreground">
                        <MapPin className="size-3.5" /> {p.siteAddress}
                      </p>
                    </div>
                    <ArrowRight className="mt-1 size-5 shrink-0 text-muted-foreground transition group-hover:translate-x-1 group-hover:text-div-blue" />
                  </div>
                  <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <Stat label="Needs your sign off" value={p.counts.needsSignOff} tone={p.counts.needsSignOff > 0 ? 'warn' : undefined} />
                    <Stat label="Open items" value={p.counts.open} />
                    <Stat label="Closed items" value={p.counts.closed} />
                    <Stat label="Substantial completion" text={formatDate(p.substantialCompletion, 'MMM d')} />
                  </dl>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Stat({ label, value, text, tone }: { label: string; value?: number; text?: string; tone?: 'warn' }) {
  return (
    <div className="rounded-2xl bg-muted/60 px-3 py-2.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={`font-display text-xl font-bold ${tone === 'warn' ? 'text-[#a35a00] dark:text-div-orange' : ''}`}>{text ?? value}</dd>
    </div>
  )
}
