import { Bell, CheckCheck } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useMarkAllRead, useMyNotifications } from './hooks'
import { NotificationItem } from './NotificationItem'

/** Top bar bell: unread count and the latest 8 notices. */
export function NotificationBell() {
  const [open, setOpen] = useState(false)
  const { data: notifications = [] } = useMyNotifications()
  const markAll = useMarkAllRead()
  const unread = notifications.filter((n) => !n.read).length
  const latest = notifications.slice(0, 8)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}>
          <Bell />
          {unread > 0 && (
            <span className="absolute -top-0.5 -right-0.5 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-div-blue px-1 text-[10px] font-bold text-div-navy ring-2 ring-background">
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} className="w-[min(24rem,calc(100vw-1.5rem))] rounded-2xl p-0">
        <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
          <div>
            <div className="font-display text-sm font-bold">Notifications</div>
            <div className="text-xs text-muted-foreground">{unread ? `${unread} unread` : 'You are all caught up'}</div>
          </div>
          {unread > 0 && (
            <Button variant="ghost" size="sm" onClick={() => markAll.mutate()}>
              <CheckCheck /> Mark all read
            </Button>
          )}
        </div>
        <div className="max-h-[min(28rem,70dvh)] space-y-0.5 overflow-y-auto p-1.5">
          {latest.length === 0 && <p className="px-3 py-8 text-center text-sm text-muted-foreground">Nothing yet. Updates on your issues land here.</p>}
          {latest.map((n) => (
            <NotificationItem key={n.id} n={n} compact onOpen={() => setOpen(false)} />
          ))}
        </div>
        <div className="border-t p-2">
          <Button asChild variant="ghost" size="sm" className="w-full text-link">
            <Link to="/notifications" onClick={() => setOpen(false)}>
              See all notifications
            </Link>
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
