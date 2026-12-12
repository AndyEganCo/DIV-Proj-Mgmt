import { ImageOff } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { canRemoveAttachment, getCurrentUserId } from '@/data/api'
import type { Attachment, Id } from '@/data/types'
import { useAddAttachment, useAttachments, useRemoveAttachment } from '../issue-form/hooks'
import { PhotoInput } from './PhotoInput'
import { PhotoMarkup } from '@/features/plans/PhotoMarkup'
import { PhotoLightbox } from './PhotoLightbox'

/** Thumbnail strip. Used by the issue form preview and the issue detail page. */
export function PhotoStrip({
  photos,
  onOpen,
  onRemove,
}: {
  photos: { name: string; url: string }[]
  onOpen?: (i: number) => void
  onRemove?: (i: number) => void
}) {
  return (
    <ul className="-mt-2 flex gap-2 overflow-x-auto pt-2 pr-2 pb-1" aria-label="Photos">
      {photos.map((p, i) => (
        <li key={`${p.name}-${i}`} className="relative shrink-0">
          <button
            type="button"
            onClick={() => onOpen?.(i)}
            className="block size-20 overflow-hidden rounded-xl border bg-muted outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:size-24"
            aria-label={`Open ${p.name}`}
          >
            <img src={p.url} alt="" className="size-full object-cover" />
          </button>
          {onRemove && (
            <button
              type="button"
              onClick={() => onRemove(i)}
              className="absolute -top-1.5 -right-1.5 flex size-6 items-center justify-center rounded-full bg-div-navy text-xs font-bold text-white shadow ring-2 ring-background"
              aria-label={`Remove ${p.name}`}
            >
              ×
            </button>
          )}
        </li>
      ))}
    </ul>
  )
}

/**
 * Photos card for the issue detail page: strip, lightbox and add photo.
 * <IssuePhotos issueId={issue.id} />
 */
export function IssuePhotos({ issueId }: { issueId: Id }) {
  const { data: photos = [], isLoading } = useAttachments(issueId)
  const add = useAddAttachment()
  const remove = useRemoveAttachment()
  const [open, setOpen] = useState<number | null>(null)
  const [markup, setMarkup] = useState<Attachment | null>(null)
  const me = getCurrentUserId()
  const shown = photos.filter((p) => p.kind === 'photo')

  async function onRemove(photo: Attachment) {
    try {
      await remove.mutateAsync(photo.id)
      setOpen(null)
      toast.success('Photo removed')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Photo was not removed')
    }
  }

  return (
    <Card className="rounded-2xl">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="font-display text-base">Photos {shown.length > 0 && <span className="text-muted-foreground">({shown.length})</span>}</CardTitle>
        <PhotoInput
          size="sm"
          startIndex={shown.length}
          onPhotos={async (list) => {
            let added = 0
            for (const photo of list) {
              try {
                await add.mutateAsync({ issueId, photo })
                added += 1
              } catch (e) {
                toast.error(e instanceof Error ? e.message : 'Photo was not added')
              }
            }
            if (added) toast.success(added === 1 ? 'Photo added' : `${added} photos added`)
          }}
        />
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="flex gap-2">
            <Skeleton className="size-20 rounded-xl" />
            <Skeleton className="size-20 rounded-xl" />
          </div>
        ) : shown.length ? (
          <PhotoStrip photos={shown} onOpen={setOpen} />
        ) : (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <ImageOff className="size-4" /> No photos yet. A photo of the rack or wall plate saves a site visit.
          </p>
        )}
      </CardContent>
      <PhotoLightbox
        photos={shown}
        index={open}
        onIndexChange={setOpen}
        onClose={() => setOpen(null)}
        onRemove={(p) => void onRemove(p)}
        canRemove={(p) => !!me && canRemoveAttachment(me, p)}
        onMarkup={(p) => {
          setOpen(null)
          setMarkup(p)
        }}
      />
      <PhotoMarkup
        photo={markup}
        onOpenChange={(o) => !o && setMarkup(null)}
        onSave={async (copy) => {
          try {
            await add.mutateAsync({ issueId, photo: copy })
            setMarkup(null)
            toast.success('Marked up copy saved')
          } catch (e) {
            toast.error(e instanceof Error ? e.message : 'The marked up copy was not saved')
          }
        }}
      />
    </Card>
  )
}
