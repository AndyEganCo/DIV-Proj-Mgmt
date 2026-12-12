import { Bell, Mail, MessagesSquare, Settings2, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import type { NotificationPrefs } from '@/data/api'
import type { NotificationChannel, NotificationFrequency } from '@/data/types'
import { cn } from '@/lib/utils'
import { useMyNotificationPrefs, useUpdateNotificationPrefs } from './hooks'

const CHANNELS: { channel: NotificationChannel; label: string; hint: string; icon: LucideIcon; options: NotificationFrequency[] }[] = [
  { channel: 'inApp', label: 'In the app', hint: 'The bell and this page', icon: Bell, options: ['instant', 'off'] },
  { channel: 'email', label: 'Email', hint: 'Sent to your Diversified inbox', icon: Mail, options: ['instant', 'daily', 'off'] },
  { channel: 'teams', label: 'Microsoft Teams', hint: 'A chat from the Project Hub app', icon: MessagesSquare, options: ['instant', 'daily', 'off'] },
]

const OPTION_LABEL: Record<NotificationFrequency, string> = { instant: 'Instant', daily: 'Daily digest', off: 'Off' }

export function NotificationSettingsDialog() {
  const [open, setOpen] = useState(false)
  const { data: saved } = useMyNotificationPrefs()
  const update = useUpdateNotificationPrefs()
  const [edits, setEdits] = useState<Partial<NotificationPrefs>>({})
  const draft: NotificationPrefs | null = saved ? { ...saved, ...edits } : null

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) setEdits({})
        setOpen(o)
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">
          <Settings2 /> Settings
        </Button>
      </DialogTrigger>
      <DialogContent className="rounded-3xl sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display">My notification settings</DialogTitle>
          <DialogDescription>Choose how you hear about issues, bookings, revisions and shipments. Daily digests go out at 7 AM.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {CHANNELS.map(({ channel, label, hint, icon: Icon, options }) => (
            <div key={channel} className="flex flex-col gap-3 rounded-2xl border p-4 sm:flex-row sm:items-center">
              <div className="flex flex-1 items-center gap-3">
                <span className="flex size-9 items-center justify-center rounded-full bg-div-blue/15 text-div-blue-deep dark:text-div-blue">
                  <Icon className="size-4" />
                </span>
                <div>
                  <div className="text-sm font-semibold">{label}</div>
                  <div className="text-xs text-muted-foreground">{hint}</div>
                </div>
              </div>
              <div role="radiogroup" aria-label={label} className="inline-flex self-start rounded-full bg-muted p-1 sm:self-auto">
                {options.map((opt) => {
                  const active = draft?.[channel] === opt
                  return (
                    <button
                      key={opt}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setEdits((e) => ({ ...e, [channel]: opt }))}
                      className={cn(
                        'rounded-full px-3 py-1 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                        active ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {OPTION_LABEL[opt]}
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            disabled={!draft || update.isPending}
            onClick={async () => {
              if (!draft) return
              await update.mutateAsync(draft)
              toast.success('Notification settings saved')
              setOpen(false)
            }}
          >
            Save settings
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
