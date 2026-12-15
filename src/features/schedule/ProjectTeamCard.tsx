import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router'
import { UserAvatar } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import type { RoleBooking, RoleTimeline } from '@/data/api'
import type { ProjectRole } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { projectRefOf } from '@/lib/projectRef'
import { projectPagesOn } from './parts'

const ROLE: Partial<Record<ProjectRole, string>> = {
  pm: 'Project manager',
  pc: 'Project coordinator',
  de: 'Design engineer',
  programmer: 'Programmer',
  lead: 'Onsite lead',
  installer: 'Installer',
  contractor: 'Contractor',
}
const ORDER: ProjectRole[] = ['pm', 'pc', 'de', 'programmer', 'lead', 'installer', 'contractor']

/**
 * What opens from a bar on Project teams: the project at a glance, the person's dates on it,
 * the team, and a way into the project page. A centered modal, full screen on phones.
 */
export function ProjectTeamCard({
  project,
  booking,
  personName,
  onClose,
}: {
  project: RoleTimeline['projects'][number] | null
  booking: RoleBooking | null
  personName: string
  onClose: () => void
}) {
  const team = [...(project?.team ?? [])].sort((a, b) => ORDER.indexOf(a.role) - ORDER.indexOf(b.role) || a.name.localeCompare(b.name))
  return (
    <Sheet open={!!project} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="sm:max-w-lg">
        {project && (
          <>
            <SheetHeader>
              <p className="text-xs font-semibold text-muted-foreground tabular-nums">{project.number}</p>
              <SheetTitle className="font-display text-lg">{project.name}</SheetTitle>
              {project.client && <SheetDescription>{project.client}</SheetDescription>}
            </SheetHeader>
            <div className="space-y-4 px-4 pb-2 text-sm">
              <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1.5">
                {project.d365Status && (
                  <>
                    <dt className="text-muted-foreground">D365 status</dt>
                    <dd>{project.d365Status}</dd>
                  </>
                )}
                {project.d365Stage && (
                  <>
                    <dt className="text-muted-foreground">D365 stage</dt>
                    <dd>{project.d365Stage}</dd>
                  </>
                )}
                {booking && (
                  <>
                    <dt className="text-muted-foreground">{personName}</dt>
                    <dd>{booking.undated ? 'No dates yet' : `${formatDate(booking.start, 'MMM d, yyyy')} to ${formatDate(booking.end, 'MMM d, yyyy')}`}</dd>
                  </>
                )}
              </dl>
              <section aria-label="Project team">
                <h3 className="mb-2 font-display text-sm font-semibold text-div-navy dark:text-white">Team</h3>
                {team.length === 0 ? (
                  <p className="text-muted-foreground">No one on the team yet.</p>
                ) : (
                  <ul className="divide-y rounded-lg border">
                    {team.map((m) => (
                      <li key={`${m.userId}:${m.role}`} className="flex items-center gap-2 px-3 py-2">
                        <UserAvatar user={m.user} className="size-6 text-[10px]" />
                        <span className="min-w-0 flex-1 truncate">{m.name}</span>
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {m.eor ? 'EOR' : (ROLE[m.role] ?? m.role)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
            {projectPagesOn() && (
              <SheetFooter>
                <Button asChild>
                  <Link to={`/projects/${projectRefOf(project.id)}`} onClick={onClose}>
                    Open project <ArrowRight />
                  </Link>
                </Button>
              </SheetFooter>
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}
