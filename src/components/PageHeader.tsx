import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * Page title in the Diversified style: navy headline with one word in electric blue.
 * <PageHeader title="Punch List" highlight="Punch" />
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
  let content: ReactNode = title
  if (highlight && title.includes(highlight)) {
    const [before, ...rest] = title.split(highlight)
    content = (
      <>
        {before}
        <span className="text-div-blue">{highlight}</span>
        {rest.join(highlight)}
      </>
    )
  }
  return (
    <div className={cn('flex flex-wrap items-end justify-between gap-4 pb-6', className)}>
      <div className="min-w-0">
        {eyebrow && <div className="mb-1 text-xs font-semibold tracking-wider text-muted-foreground uppercase">{eyebrow}</div>}
        <h1 className="text-2xl font-bold tracking-tight text-div-navy md:text-3xl dark:text-white">{content}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}
