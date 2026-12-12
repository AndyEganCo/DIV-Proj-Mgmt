import { cn } from '@/lib/utils'

/** Placeholder brand mark: a gradient ring with a D, echoing the Circle D. Swap for official logo files from marketing. */
export function DivMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" className={cn('size-8', className)} aria-hidden="true">
      <defs>
        <linearGradient id="div-ring" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#00ABFA" />
          <stop offset="60%" stopColor="#0762C8" />
          <stop offset="100%" stopColor="#E4002B" />
        </linearGradient>
      </defs>
      <circle cx="20" cy="20" r="17" fill="none" stroke="url(#div-ring)" strokeWidth="4" />
      <text x="20" y="26" textAnchor="middle" fontFamily="Montserrat Variable, sans-serif" fontWeight="700" fontSize="17" fill="currentColor">
        D
      </text>
    </svg>
  )
}
