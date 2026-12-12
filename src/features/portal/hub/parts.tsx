import { X } from 'lucide-react'
import type { ReactNode } from 'react'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import type { PortalPhoto } from '@/data/api'
import type { MilestoneState } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'

/** A flat portal card with a title row. */
export function Section({
  title,
  count,
  action,
  children,
  className,
  id,
}: {
  title: string
  count?: number
  action?: ReactNode
  children: ReactNode
  className?: string
  id?: string
}) {
  return (
    <Card id={id} className={cn('min-w-0 gap-3 p-4 sm:p-5', className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-base font-semibold">
          {title}
          {count !== undefined && <span className="ml-1.5 text-sm font-normal text-muted-foreground">{count}</span>}
        </h2>
        {action}
      </div>
      {children}
    </Card>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-4 text-center text-sm text-muted-foreground">{children}</p>
}

const tag = 'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap'

/** Status tags in the brand's status colors. */
export const TONE = {
  waiting: cn(tag, 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange'),
  done: cn(tag, 'bg-div-capri/15 text-[#00776f] dark:text-div-capri'),
  late: cn(tag, 'bg-div-red/10 text-div-red'),
  info: cn(tag, 'bg-div-blue/10 text-div-blue-deep dark:text-div-blue'),
  muted: cn(tag, 'bg-muted text-muted-foreground'),
}

export function Tag({ tone, children, className }: { tone: keyof typeof TONE; children: ReactNode; className?: string }) {
  return <span className={cn(TONE[tone], className)}>{children}</span>
}

export const MILESTONE_TONE: Record<MilestoneState, keyof typeof TONE> = {
  Complete: 'done',
  'In progress': 'info',
  Behind: 'late',
  'Not started': 'muted',
}

/** A thin progress bar. Blue while running, capri when done. */
export function Bar({ value, className, tone }: { value: number; className?: string; tone?: 'late' }) {
  const v = Math.max(0, Math.min(100, value))
  return (
    <div className={cn('h-1.5 overflow-hidden rounded-full bg-muted', className)} role="progressbar" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100}>
      <div className={cn('h-full rounded-full', v >= 100 ? 'bg-div-capri' : tone === 'late' ? 'bg-div-red' : 'bg-div-blue')} style={{ width: `${v}%` }} />
    </div>
  )
}

/** A photo from the site, full size in a dialog. */
export function PhotoDialog({ photo, onClose }: { photo: PortalPhoto | null; onClose: () => void }) {
  return (
    <Dialog open={!!photo} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl gap-3 p-3 sm:p-4" showCloseButton={false}>
        {photo && (
          <>
            <img src={photo.url} alt={photo.caption} className="max-h-[70vh] w-full rounded-lg bg-muted object-contain" />
            <div className="flex items-start justify-between gap-3 px-1">
              <div>
                <DialogTitle className="text-sm font-medium">{photo.caption}</DialogTitle>
                <DialogDescription className="text-xs">From the daily log, {formatDate(photo.date)}</DialogDescription>
              </div>
              <button onClick={onClose} className="rounded-md p-1 text-muted-foreground hover:bg-muted" aria-label="Close photo">
                <X className="size-4" />
              </button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

/** A grid of photo tiles. */
export function PhotoGrid({ photos, onOpen, className }: { photos: PortalPhoto[]; onOpen: (p: PortalPhoto) => void; className?: string }) {
  return (
    <ul className={cn('grid grid-cols-3 gap-2 sm:grid-cols-4', className)}>
      {photos.map((p) => (
        <li key={`${p.id}-${p.date}`}>
          <button
            onClick={() => onOpen(p)}
            className="group block w-full overflow-hidden rounded-lg border bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
            aria-label={`Open photo: ${p.caption}`}
          >
            <img src={p.url} alt="" className="aspect-[4/3] w-full object-cover transition group-hover:opacity-90" loading="lazy" />
          </button>
        </li>
      ))}
    </ul>
  )
}

export const shortDate = (iso: string | null | undefined) => (iso ? formatDate(iso.slice(0, 10), 'MMM d') : '')
