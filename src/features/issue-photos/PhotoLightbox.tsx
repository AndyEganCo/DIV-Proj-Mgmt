import { ChevronLeft, ChevronRight, PenLine, Trash2 } from 'lucide-react'
import { useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { userName } from '@/data/api'
import type { Attachment } from '@/data/types'
import { formatDate } from '@/lib/dates'

/** Photo viewer: full screen on a phone, large dialog on desktop. Previous and next by button or arrow key. */
export function PhotoLightbox({
  photos,
  index,
  onIndexChange,
  onClose,
  onRemove,
  canRemove = () => true,
  onMarkup,
}: {
  photos: Attachment[]
  index: number | null
  onIndexChange: (i: number) => void
  onClose: () => void
  onRemove?: (photo: Attachment) => void
  canRemove?: (photo: Attachment) => boolean
  /** Opens the markup tool for this photo */
  onMarkup?: (photo: Attachment) => void
}) {
  const open = index !== null && index >= 0 && index < photos.length
  const photo = open ? photos[index] : null
  const count = photos.length

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') onIndexChange(((index ?? 0) + 1) % count)
      if (e.key === 'ArrowLeft') onIndexChange(((index ?? 0) - 1 + count) % count)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, index, count, onIndexChange])

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-dvh flex-col gap-0 overflow-hidden border-none bg-div-midnight p-0 text-white sm:max-w-4xl sm:rounded-3xl max-sm:h-dvh max-sm:max-w-none max-sm:rounded-none [&>[data-slot=dialog-close]]:text-white">
        {photo && (
          <>
            <div className="relative flex min-h-0 flex-1 items-center justify-center bg-black">
              <img src={photo.url} alt={photo.name} className="max-h-[75dvh] w-auto max-w-full object-contain max-sm:max-h-full" />
              {count > 1 && (
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    size="icon"
                    className="absolute top-1/2 left-3 -translate-y-1/2 bg-white/15 text-white backdrop-blur hover:bg-white/25"
                    onClick={() => onIndexChange((index! - 1 + count) % count)}
                    aria-label="Previous photo"
                  >
                    <ChevronLeft />
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="icon"
                    className="absolute top-1/2 right-3 -translate-y-1/2 bg-white/15 text-white backdrop-blur hover:bg-white/25"
                    onClick={() => onIndexChange((index! + 1) % count)}
                    aria-label="Next photo"
                  >
                    <ChevronRight />
                  </Button>
                </>
              )}
            </div>
            <div className="flex items-center gap-3 px-5 py-4">
              <div className="min-w-0 flex-1">
                <DialogTitle className="truncate text-sm font-semibold">{photo.name}</DialogTitle>
                <DialogDescription className="text-xs text-white/60">
                  {userName(photo.uploadedById)} · {formatDate(photo.uploadedAt.slice(0, 10))}
                  {count > 1 && ` · ${index! + 1} of ${count}`}
                </DialogDescription>
              </div>
              {onMarkup && (
                <Button type="button" variant="ghost" size="sm" className="text-white/80 hover:bg-white/10 hover:text-white" onClick={() => onMarkup(photo)}>
                  <PenLine /> Mark up
                </Button>
              )}
              {onRemove && canRemove(photo) && (
                <Button type="button" variant="ghost" size="sm" className="text-white/80 hover:bg-white/10 hover:text-white" onClick={() => onRemove(photo)}>
                  <Trash2 /> Remove
                </Button>
              )}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
