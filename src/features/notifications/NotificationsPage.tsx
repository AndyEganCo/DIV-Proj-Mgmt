import { BellOff, CheckCheck, Mail } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { featureOn } from '@/app/features'
import { isBeta } from '@/lib/edition'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { groupByDay } from './events'
import { useMarkAllRead, useMyNotifications } from './hooks'
import { NotificationItem } from './NotificationItem'
import { NotificationSettingsDialog } from './NotificationSettingsDialog'

export function NotificationsPage() {
  const [show, setShow] = useState<'unread' | 'all'>('all')
  const { data: notifications = [], isLoading } = useMyNotifications()
  const markAll = useMarkAllRead()
  const unread = notifications.filter((n) => !n.read).length
  const visible = show === 'unread' ? notifications.filter((n) => !n.read) : notifications
  const groups = groupByDay(visible)

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Notifications"
        description={unread ? `${unread} unread across your projects.` : 'You are all caught up.'}
        actions={
          <>
            {isBeta() ? (
              featureOn('emailSettings') && (
                <Button asChild variant="ghost">
                  <Link to="/settings/email">
                    <Mail /> Email settings
                  </Link>
                </Button>
              )
            ) : (
              <NotificationSettingsDialog />
            )}
            <Button variant="outline" disabled={!unread || markAll.isPending} onClick={() => markAll.mutate()}>
              <CheckCheck /> Mark all read
            </Button>
          </>
        }
      />

      <Tabs value={show} onValueChange={(v) => setShow(v as 'unread' | 'all')} className="mb-4">
        <TabsList>
          <TabsTrigger value="all">All</TabsTrigger>
          <TabsTrigger value="unread">Unread{unread ? ` (${unread})` : ''}</TabsTrigger>
        </TabsList>
      </Tabs>

      {isLoading && (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-20 rounded-2xl" />
          ))}
        </div>
      )}

      {!isLoading && groups.length === 0 && (
        <Card className="rounded-3xl border-dashed">
          <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
            <span className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <BellOff className="size-5" />
            </span>
            <div className="font-display font-bold">{show === 'unread' ? 'No unread notifications' : 'No notifications yet'}</div>
            <p className="max-w-sm text-sm text-muted-foreground">
              {isBeta()
                ? 'When someone assigns you, mentions you, replies to your update, changes an issue you are on or books you, it shows up here.'
                : 'When someone logs, assigns, updates or closes an issue you are on, it shows up here and in your email and Teams.'}
            </p>
          </CardContent>
        </Card>
      )}

      <div className="space-y-6">
        {groups.map((g) => (
          <section key={g.label} aria-label={g.label}>
            <h2 className="mb-2 px-1 text-xs font-semibold tracking-wider text-muted-foreground uppercase">{g.label}</h2>
            <Card className="gap-0 rounded-3xl p-2">
              <div className="space-y-0.5">
                {g.items.map((n) => (
                  <NotificationItem key={n.id} n={n} />
                ))}
              </div>
            </Card>
          </section>
        ))}
      </div>
    </div>
  )
}
