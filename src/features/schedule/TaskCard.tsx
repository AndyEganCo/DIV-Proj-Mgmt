import { GripHorizontal, XIcon } from 'lucide-react'
import { Dialog as DialogPrimitive } from 'radix-ui'
import { useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * The open task, as a card that floats next to the bar you clicked. The board stays bright and
 * usable behind it. Drag the grip to move it aside; Escape or a click outside closes it.
 * On phones it fills the screen.
 */

export const CARD_W = 448
const GAP = 12
const EDGE = 8

/** Where the card goes for a bar at rect, in a window of vw by vh: beside the bar, never off screen. */
export function placeCard(rect: { left: number; right: number; top: number } | null, vw: number, vh: number) {
  if (!rect) return { x: Math.max(EDGE, (vw - CARD_W) / 2), y: Math.max(EDGE, vh * 0.1) }
  let x = rect.right + GAP
  if (x + CARD_W > vw - EDGE) x = rect.left - CARD_W - GAP
  if (x < EDGE) x = Math.max(EDGE, vw - CARD_W - EDGE)
  const y = Math.min(Math.max(EDGE, rect.top - 48), Math.max(EDGE, vh * 0.35))
  return { x, y }
}

function anchorRect(id: string | undefined) {
  if (!id || typeof document === 'undefined') return null
  const el = document.querySelector(`[data-item-id="${CSS.escape(id)}"]`)
  return el ? el.getBoundingClientRect() : null
}

export function TaskCard({
  open,
  anchorId,
  onClose,
  children,
}: {
  open: boolean
  /** The task's bar on the timeline, to open beside it */
  anchorId?: string
  onClose: () => void
  children: ReactNode
}) {
  const [pos, setPos] = useState<{ x: number; y: number; for?: string } | null>(null)
  const drag = useRef<{ dx: number; dy: number } | null>(null)

  // Place it beside the bar each time a different task opens. Moving it by hand sticks until then.
  useLayoutEffect(() => {
    if (!open) return
    setPos((p) => (p && p.for === anchorId ? p : { ...placeCard(anchorRect(anchorId), window.innerWidth, window.innerHeight), for: anchorId }))
  }, [open, anchorId])

  const startDrag = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !pos) return
    e.preventDefault()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    drag.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y }
  }
  const moveDrag = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return
    const x = Math.min(Math.max(EDGE - CARD_W + 80, e.clientX - drag.current.dx), window.innerWidth - 80)
    const y = Math.min(Math.max(EDGE, e.clientY - drag.current.dy), window.innerHeight - 48)
    setPos((p) => ({ x, y, for: p?.for }))
  }
  const endDrag = () => {
    drag.current = null
  }

  const style = { '--card-x': `${pos?.x ?? 0}px`, '--card-y': `${pos?.y ?? 0}px` } as CSSProperties

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(o) => !o && onClose()} modal={false}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          aria-describedby={undefined}
          style={style}
          // Escape in a field being edited puts the value back; it should not close the card
          onEscapeKeyDown={(e) => {
            if ((document.activeElement as HTMLElement | null)?.closest('[data-in-place]')) e.preventDefault()
          }}
          // Keep focus where it is when the card opens, so the board does not scroll
          onOpenAutoFocus={(e) => e.preventDefault()}
          className={cn(
            'fixed inset-0 z-50 flex flex-col overflow-hidden bg-background outline-none',
            'sm:inset-auto sm:top-(--card-y) sm:left-(--card-x) sm:max-h-[calc(100dvh-var(--card-y)-0.5rem)] sm:w-[28rem] sm:rounded-xl sm:border sm:shadow-xl',
            'data-[state=open]:animate-in data-[state=open]:fade-in-0',
          )}
        >
          <div
            data-testid="task-card-grip"
            onPointerDown={startDrag}
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            title="Drag to move"
            className="absolute inset-x-0 top-0 z-10 hidden h-5 cursor-grab touch-none items-center justify-center text-muted-foreground/60 active:cursor-grabbing sm:flex"
          >
            <GripHorizontal className="size-4" aria-hidden />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
          <DialogPrimitive.Close className="absolute top-4 right-3 z-10 rounded-md p-1 opacity-70 transition-opacity hover:bg-muted hover:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none">
            <XIcon className="size-4" />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
