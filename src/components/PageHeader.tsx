import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * Page title: one calm Montserrat headline, optional eyebrow, description and actions.
 * `highlight` is accepted for older callers and ignored. Leave it off on new screens.
 */
export function PageHeader({
  title,
  highlight,
  eyebrow,
  description,
  actions,
  className,
}: {
  title: string
  highlight?: string
  eyebrow?: ReactNode
  description?: ReactNode
  actions?: ReactNode
  className?: string
}) {
  // `highlight` used to tint one word in brand blue. The calmer look keeps titles one color, so it is ignored.
  void highlight
  const content: ReactNode = title
  return (
    <div className={cn('flex flex-wrap items-end justify-between gap-3 pb-5', className)}>
      <div className="min-w-0">
        {eyebrow && <div className="mb-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{eyebrow}</div>}
        <h1 className="text-xl font-bold tracking-tight text-div-navy md:text-2xl dark:text-white">{content}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex max-w-full min-w-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}
