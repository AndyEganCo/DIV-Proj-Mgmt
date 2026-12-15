import { NotebookPen } from 'lucide-react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import type { SiteLog } from '@/data/types'
import { cn } from '@/lib/utils'
import { useStartSiteLog } from './hooks'
import { projectRefOf } from '@/lib/projectRef'

const pill = 'inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap'

export function LogStatusBadge({ status, className }: { status: SiteLog['status'] | null; className?: string }) {
  if (status === 'signed') return <span className={cn(pill, 'bg-div-capri/15 text-[#00776f] dark:text-div-capri', className)}>Signed</span>
  if (status === 'draft') return <span className={cn(pill, 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange', className)}>Draft</span>
  return <span className={cn(pill, 'bg-muted text-muted-foreground', className)}>No log</span>
}

/** Hours the crew lost. Orange: time lost is a warning, not a failure. */
export function LostHours({ hours, className }: { hours: number; className?: string }) {
  if (hours <= 0) return null
  return <span className={cn(pill, 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange', className)}>{hours} h lost</span>
}

/** Opens today's log for a project, starting a draft if there is none */
export function TodayLogButton({
  projectId,
  label = "Today's log",
  variant = 'default',
  size = 'default',
}: {
  projectId: string
  label?: string
  variant?: 'default' | 'outline'
  size?: 'default' | 'sm'
}) {
  const start = useStartSiteLog()
  const navigate = useNavigate()
  return (
    <Button
      variant={variant}
      size={size}
      disabled={start.isPending}
      onClick={async () => {
        try {
          const log = await start.mutateAsync({ projectId })
          navigate(`/projects/${projectRefOf(projectId)}/logs/${log.id}`)
        } catch (e) {
          toast.error(e instanceof Error ? e.message : 'Could not open the log')
        }
      }}
    >
      <NotebookPen /> {label}
    </Button>
  )
}
