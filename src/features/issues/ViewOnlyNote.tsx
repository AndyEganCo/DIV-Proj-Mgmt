import { Eye } from 'lucide-react'
import { VIEW_ONLY_NOTE } from '@/data/api'
import { cn } from '@/lib/utils'

/** Shown on a project the person can see but not change (Diversified staff off the team). */
export function ViewOnlyNote({ className }: { className?: string }) {
  return (
    <p role="note" className={cn('flex items-center gap-2 rounded-lg border px-3 py-2 text-sm text-muted-foreground', className)}>
      <Eye className="size-4 shrink-0" aria-hidden />
      {VIEW_ONLY_NOTE}
    </p>
  )
}
