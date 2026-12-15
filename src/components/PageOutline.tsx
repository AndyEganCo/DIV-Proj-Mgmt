import { Suspense, type ReactNode } from 'react'
import { Skeleton } from '@/components/ui/skeleton'

/** Placeholder blocks in the shape of a page: title, a row of numbers, two columns of cards. */
export function PageOutline({ header = true }: { header?: boolean }) {
  return (
    <div className="grid gap-4" role="status" aria-label="Loading">
      {header && (
        <div className="grid gap-2">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-4 w-72 max-w-full" />
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-[4.5rem] rounded-xl" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Skeleton className="h-64 rounded-xl" />
        <Skeleton className="h-64 rounded-xl" />
      </div>
    </div>
  )
}

/** Shows the page outline while a screen's code downloads (screens load on first open). */
export function PageSuspense({ children }: { children: ReactNode }) {
  return <Suspense fallback={<PageOutline />}>{children}</Suspense>
}
