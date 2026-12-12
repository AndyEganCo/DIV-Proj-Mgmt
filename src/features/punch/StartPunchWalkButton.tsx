import { Footprints } from 'lucide-react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/** The gradient entry point to the full screen punch walk. */
export function StartPunchWalkButton({ projectId, className, compact = false }: { projectId: string; className?: string; compact?: boolean }) {
  return (
    <Button asChild className={className}>
      <Link to={`/projects/${projectId}/punch/walk`}>
        <Footprints />
        <span className={cn(compact && 'max-sm:sr-only')}>Start punch walk</span>
      </Link>
    </Button>
  )
}
