import { CalendarMinus, Pencil, UserRound } from 'lucide-react'
import { Link } from 'react-router'
import { featureOn } from '@/app/features'
import { UserAvatar } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import type { ScheduleBoard, Utilization } from '@/data/api'
import type { ISODate, User } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { UtilPill } from './parts'

const span = (start: ISODate, end: ISODate) => (start === end ? formatDate(start, 'MMM d') : `${formatDate(start, 'MMM d')} to ${formatDate(end, 'MMM d')}`)

/**
 * A person on the team schedule: who they are, how booked they are for the time frame in view,
 * what they are on now and next, and their time off. Opens as a centered modal, full screen on phones.
 */
export function PersonSheet({
  person,
  board,
  util,
  rangeLabel,
  today,
  canAddTimeOff,
  isAdmin,
  onClose,
  onOpenBooking,
  onAddTimeOff,
}: {
  person: User | null
  board: ScheduleBoard | undefined
  util: Utilization | undefined
  rangeLabel: string
  today: ISODate
  canAddTimeOff: boolean
  isAdmin: boolean
  onClose: () => void
  onOpenBooking: (id: string) => void
  onAddTimeOff: (userId: string) => void
}) {
  const team = person && board?.teams.find((t) => t.id === person.teamId)
  const lead = team?.leadId ? board?.everyone.find((u) => u.id === team.leadId) : undefined
  const bookings = person && board ? board.assignments.filter((a) => a.userId === person.id && a.end >= today).sort((a, b) => a.start.localeCompare(b.start)) : []
  const off = person && board ? board.timeOff.filter((t) => t.userId === person.id && t.end >= today).sort((a, b) => a.start.localeCompare(b.start)) : []
  const teamLine = team ? (lead?.id === person?.id ? `Leads ${team.name}` : [team.name, lead && `lead ${lead.name}`].filter(Boolean).join(', ')) : 'Not on a team'

  return (
    <Sheet open={!!person} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        {person && (
          <>
            <SheetHeader className="border-b">
              <div className="flex items-center gap-3">
                <UserAvatar user={person} className="size-11" />
                <div className="min-w-0">
                  <SheetTitle className="font-display text-lg">{person.name}</SheetTitle>
                  <SheetDescription className="truncate">{[person.title, teamLine].filter(Boolean).join(' · ')}</SheetDescription>
                  <p className="truncate text-xs text-muted-foreground">{person.email || 'No email yet'}</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                {featureOn('profile') && (
                  <Button variant="outline" size="sm" asChild>
                    <Link to={`/profile/${person.id}`}>
                      <UserRound /> Profile
                    </Link>
                  </Button>
                )}
                {isAdmin && featureOn('schedule') && (
                  <Button variant="outline" size="sm" asChild>
                    <Link to="/schedule/setup">
                      <Pencil /> Edit in Setup
                    </Link>
                  </Button>
                )}
                {canAddTimeOff && (
                  <Button variant="outline" size="sm" onClick={() => onAddTimeOff(person.id)}>
                    <CalendarMinus /> Add time off
                  </Button>
                )}
              </div>
            </SheetHeader>

            <div className="grid gap-5 px-4 pb-6">
              <section aria-label="Capacity" className="rounded-lg border p-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-medium">Capacity, {rangeLabel}</h3>
                  <UtilPill util={util} />
                </div>
                {util && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {util.bookedDays} of {util.availableDays} days booked
                    {util.openDays ? `, ${util.openDays} open` : ''}
                    {util.daysOff ? `, ${util.daysOff} out` : ''}
                    {util.overDays.length ? `, over booked ${util.overDays.length} ${util.overDays.length === 1 ? 'day' : 'days'}` : ''}.
                  </p>
                )}
              </section>

              <section aria-label="Bookings" className="space-y-2">
                <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Now and next</h3>
                {bookings.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Nothing booked from today on.</p>
                ) : (
                  <ul className="divide-y rounded-lg border">
                    {bookings.slice(0, 12).map((a) => {
                      const now = a.start <= today
                      return (
                        <li key={a.id}>
                          <button type="button" onClick={() => onOpenBooking(a.id)} className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-accent">
                            <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: a.project?.color ?? '#6B7A99' }} aria-hidden />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate font-medium">{a.title}</span>
                              <span className="block truncate text-xs text-muted-foreground">
                                {[a.workType, span(a.start, a.end), a.allocation < 100 ? `${a.allocation}%` : ''].filter(Boolean).join(', ')}
                              </span>
                            </span>
                            {now && <span className={cn('shrink-0 rounded-md bg-div-blue/10 px-1.5 py-0.5 text-[11px] font-semibold text-div-blue-deep dark:text-div-blue')}>Now</span>}
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                )}
                {bookings.length > 12 && <p className="text-xs text-muted-foreground">And {bookings.length - 12} more on the schedule.</p>}
              </section>

              <section aria-label="Time off" className="space-y-2">
                <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Time off</h3>
                {off.length === 0 ? (
                  <p className="text-sm text-muted-foreground">None coming up.</p>
                ) : (
                  <ul className="divide-y rounded-lg border text-sm">
                    {off.slice(0, 10).map((t) => (
                      <li key={t.id} className="flex items-center justify-between gap-2 px-3 py-2">
                        <span className="truncate">{t.label}</span>
                        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{span(t.start, t.end)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}
