import { Send } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { EmailPreview } from '@/features/outbox/EmailPreview'
import { useMeetingDigest, useSendMeetingDigest } from './hooks'

/** Preview of the weekly email the project team gets before the meeting, with a mock send. */
export function DigestSheet({ projectId, open, onOpenChange }: { projectId: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { data: message, isLoading } = useMeetingDigest(projectId, open)
  const send = useSendMeetingDigest(projectId)
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-xl print:hidden">
        <SheetHeader className="border-b">
          <SheetTitle className="font-display">Team digest</SheetTitle>
          <SheetDescription>What the project team gets by email the morning before the weekly meeting. Clients are left off.</SheetDescription>
        </SheetHeader>
        <div className="space-y-4 p-4">{isLoading || !message ? <Skeleton className="h-96 rounded-2xl" /> : <EmailPreview message={message} />}</div>
        <div className="sticky bottom-0 mt-auto flex items-center justify-end gap-2 border-t bg-background p-4">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button
            disabled={send.isPending || !message?.to.length}
            onClick={async () => {
              const sent = await send.mutateAsync()
              toast.success(sent ? `Digest sent to ${sent} ${sent === 1 ? 'person' : 'people'}` : 'No one else on the team to send to', {
                description: sent ? 'It is in the Email and Teams outbox.' : undefined,
              })
              onOpenChange(false)
            }}
          >
            {send.isPending ? <Spinner /> : <Send />} Send to team now
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  )
}
