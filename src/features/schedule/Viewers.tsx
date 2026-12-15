import { useEffect, useSyncExternalStore } from 'react'
import { useQuery } from '@tanstack/react-query'
import { joinSchedule, listUsers, scheduleViewers, subscribeViewers } from '@/data/api'
import { UserAvatar } from '@/components/UserAvatar'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import type { User } from '@/data/types'

/** Keeps this person on the live schedule channel while a schedule page is open */
export function useLiveSchedule() {
  useEffect(() => joinSchedule(), [])
}

/** Faces shown before a +N: fewer on a phone, where the title row is tight */
const SHOWN = 3
const SHOWN_PHONE = 1

/**
 * Who else has the team schedule open right now, as small overlapping faces in the
 * header corner (like a shared spreadsheet). Hover or focus a face for the name.
 * Shows nothing when nobody else is here.
 */
export function ScheduleViewers({ className }: { className?: string }) {
  const ids = useSyncExternalStore(subscribeViewers, scheduleViewers)
  const { data: users = [] } = useQuery({ queryKey: ['users'], queryFn: listUsers })
  const byId = new Map(users.map((u) => [u.id, u]))
  // Only people this person can already see in the app
  const people = ids.map((id) => byId.get(id)).filter((u): u is User => !!u)
  if (!people.length) return null
  const label = people.length === 1 ? `${people[0].name} is also viewing the schedule` : `Also viewing the schedule: ${people.map((u) => u.name).join(', ')}`
  return (
    <div role="group" aria-label={label} data-testid="schedule-viewers" className={cn('shrink-0', className)}>
      <Faces people={people} limit={SHOWN_PHONE} className="flex sm:hidden" />
      <Faces people={people} limit={SHOWN} className="hidden sm:flex" />
    </div>
  )
}

const RING = 'rounded-full ring-2 ring-background outline-none focus-visible:ring-div-blue'

function Faces({ people, limit, className }: { people: User[]; limit: number; className: string }) {
  const shown = people.slice(0, limit)
  const rest = people.slice(limit)
  return (
    <div className={cn('items-center -space-x-1.5', className)}>
      {shown.map((u) => (
        <Tooltip key={u.id}>
          <TooltipTrigger asChild>
            <span tabIndex={0} aria-label={u.name} className={RING}>
              <UserAvatar user={u} className="size-7 text-[10px]" />
            </span>
          </TooltipTrigger>
          <TooltipContent>{u.name} is viewing</TooltipContent>
        </Tooltip>
      ))}
      {rest.length > 0 && (
        <Tooltip>
          <TooltipTrigger asChild>
            <span
              tabIndex={0}
              aria-label={`${rest.length} more`}
              className={cn('inline-flex size-7 items-center justify-center bg-muted text-[10px] font-semibold text-muted-foreground', RING)}
            >
              +{rest.length}
            </span>
          </TooltipTrigger>
          <TooltipContent>{rest.map((u) => u.name).join(', ')}</TooltipContent>
        </Tooltip>
      )}
    </div>
  )
}
