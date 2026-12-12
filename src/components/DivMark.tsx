import circleD from '@/assets/circle-d.png'
import { cn } from '@/lib/utils'

/** The Diversified Circle D symbol (official RGB artwork). Decorative: pair it with visible text or an aria-label. */
export function DivMark({ className }: { className?: string }) {
  return <img src={circleD} alt="" aria-hidden="true" draggable={false} className={cn('size-8 shrink-0 select-none', className)} />
}

/**
 * Symbol plus the lowercase "diversified" wordmark, as on onediversified.com.
 * The wordmark takes the current text color: white on navy, navy on light.
 */
export function DivLogo({ className, markClassName, product }: { className?: string; markClassName?: string; product?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <DivMark className={cn('size-7', markClassName)} />
      <span className="font-display text-lg leading-none font-bold tracking-tight whitespace-nowrap">diversified</span>
      {product && <span className="border-l border-current/25 pl-2 text-sm leading-none font-medium whitespace-nowrap opacity-70">{product}</span>}
    </span>
  )
}
