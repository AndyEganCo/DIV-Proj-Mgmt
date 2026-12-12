import { Camera, ImagePlus } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { MAX_PHOTO_BYTES, type NewAttachment } from '@/data/api'
import { downscaleImage, photoName } from '@/lib/images'
import { cn } from '@/lib/utils'

/**
 * Camera and library buttons. Each picked image is downscaled in the browser
 * before it reaches onPhotos, so a 6 MB phone photo lands at about 200 KB.
 */
export function PhotoInput({
  onPhotos,
  startIndex = 0,
  className,
  size = 'default',
}: {
  onPhotos: (photos: NewAttachment[]) => void | Promise<void>
  startIndex?: number
  className?: string
  size?: 'default' | 'sm'
}) {
  const cameraRef = useRef<HTMLInputElement>(null)
  const libraryRef = useRef<HTMLInputElement>(null)
  const id = useId()
  const [busy, setBusy] = useState(0)

  async function handle(files: FileList | null) {
    const list = Array.from(files ?? [])
    if (!list.length) return
    setBusy(list.length)
    const photos: NewAttachment[] = []
    for (const [i, file] of list.entries()) {
      try {
        const url = await downscaleImage(file, { maxBytes: MAX_PHOTO_BYTES })
        photos.push({ name: photoName(file, startIndex + i), url, kind: 'photo' })
      } catch (e) {
        toast.error(`${file.name || 'Photo'} was not added`, { description: e instanceof Error ? e.message : undefined })
      }
    }
    setBusy(0)
    if (cameraRef.current) cameraRef.current.value = ''
    if (libraryRef.current) libraryRef.current.value = ''
    if (photos.length) await onPhotos(photos)
  }

  return (
    <div className={cn('flex flex-wrap items-center gap-2', className)}>
      <input
        ref={cameraRef}
        id={`${id}-camera`}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => void handle(e.target.files)}
        data-testid="photo-camera-input"
      />
      <input
        ref={libraryRef}
        id={`${id}-library`}
        type="file"
        accept="image/*"
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => void handle(e.target.files)}
        data-testid="photo-library-input"
      />
      <Button type="button" variant="outline" size={size} onClick={() => cameraRef.current?.click()} disabled={busy > 0}>
        <Camera /> Take photo
      </Button>
      <Button type="button" variant="ghost" size={size} onClick={() => libraryRef.current?.click()} disabled={busy > 0}>
        <ImagePlus /> From library
      </Button>
      {busy > 0 && (
        <span role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
          <Spinner className="size-3.5" role="presentation" aria-hidden /> Resizing {busy === 1 ? 'photo' : `${busy} photos`}
        </span>
      )}
    </div>
  )
}
