import { renderSVG } from 'uqr'
import { useMemo } from 'react'
import { cn } from '@/lib/utils'

/** Black on white QR code as inline SVG, so it prints sharp at any size */
export function QrCode({ value, className }: { value: string; className?: string }) {
  const svg = useMemo(() => renderSVG(value, { border: 1 }), [value])
  return (
    <span
      role="img"
      aria-label={`QR code for ${value}`}
      className={cn('block [&>svg]:size-full', className)}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  )
}
