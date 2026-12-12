import { Compass } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTourNavigation } from './useTour'

export function StartTourButton({ variant = 'default', className }: { variant?: 'default' | 'outline' | 'secondary'; className?: string }) {
  const go = useTourNavigation()
  return (
    <Button variant={variant} className={className} onClick={() => void go(0)}>
      <Compass /> Take the guided tour
    </Button>
  )
}
