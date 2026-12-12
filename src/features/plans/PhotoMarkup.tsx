import { MoveUpRight, PenLine, Square, Type, Undo2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { MAX_DATA_URL_LENGTH } from '@/data/api'
import { fitWithin } from '@/lib/images'
import { cn } from '@/lib/utils'
import { drawShapes, isTooSmall, MARKUP_COLORS, markupName, strokeFor, toImagePoint, type MarkupShape, type MarkupTool } from './markup'

const TOOLS: { key: MarkupTool; label: string; icon: typeof Square }[] = [
  { key: 'arrow', label: 'Arrow', icon: MoveUpRight },
  { key: 'box', label: 'Box', icon: Square },
  { key: 'pen', label: 'Pen', icon: PenLine },
  { key: 'text', label: 'Text', icon: Type },
]

/** Export as JPEG, stepping quality down until it fits the photo limit */
function exportJpeg(canvas: HTMLCanvasElement) {
  for (const q of [0.85, 0.75, 0.65, 0.5, 0.4]) {
    const url = canvas.toDataURL('image/jpeg', q)
    if (url.length <= MAX_DATA_URL_LENGTH) return url
  }
  return null
}

/**
 * Mark up a photo with arrows, boxes, pen and text. Saving makes a new
 * marked up copy; the original photo stays as it was.
 */
export function PhotoMarkup({
  photo,
  onOpenChange,
  onSave,
}: {
  photo: { name: string; url: string } | null
  onOpenChange: (open: boolean) => void
  onSave: (copy: { name: string; url: string }) => Promise<void> | void
}) {
  return (
    <Dialog open={!!photo} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-dvh flex-col gap-3 p-4 sm:max-w-4xl max-sm:h-dvh max-sm:max-w-none max-sm:rounded-none">
        {photo && <Editor key={photo.url} photo={photo} onCancel={() => onOpenChange(false)} onSave={onSave} />}
      </DialogContent>
    </Dialog>
  )
}

function Editor({
  photo,
  onCancel,
  onSave,
}: {
  photo: { name: string; url: string }
  onCancel: () => void
  onSave: (copy: { name: string; url: string }) => Promise<void> | void
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const imgRef = useRef<HTMLImageElement | null>(null)
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  const [tool, setTool] = useState<MarkupTool>('arrow')
  const [color, setColor] = useState<string>(MARKUP_COLORS[0].value)
  const [label, setLabel] = useState('Check this')
  const [shapes, setShapes] = useState<MarkupShape[]>([])
  const [draft, setDraft] = useState<MarkupShape | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const img = new Image()
    img.onload = () => {
      imgRef.current = img
      const fit = fitWithin(img.naturalWidth || 1200, img.naturalHeight || 900, 1600)
      setSize({ w: fit.width, h: fit.height })
    }
    img.onerror = () => setError('That photo could not be opened.')
    img.src = photo.url
  }, [photo.url])

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx || !size || !imgRef.current) return
    ctx.clearRect(0, 0, size.w, size.h)
    ctx.drawImage(imgRef.current, 0, 0, size.w, size.h)
    drawShapes(ctx, draft ? [...shapes, draft] : shapes, strokeFor(size.w, size.h))
  }, [shapes, draft, size])

  function point(e: React.PointerEvent<HTMLCanvasElement>) {
    return toImagePoint(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect(), size!.w, size!.h)
  }

  function onDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!size) return
    const p = point(e)
    if (tool === 'text') {
      if (label.trim()) setShapes((s) => [...s, { kind: 'text', at: p, text: label.trim(), color }])
      return
    }
    e.currentTarget.setPointerCapture?.(e.pointerId)
    setDraft(tool === 'pen' ? { kind: 'pen', points: [p], color } : { kind: tool, from: p, to: p, color })
  }

  function onMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!draft || !size) return
    const p = point(e)
    setDraft(draft.kind === 'pen' ? { ...draft, points: [...draft.points, p] } : draft.kind === 'text' ? draft : { ...draft, to: p })
  }

  function onUp() {
    if (draft && !isTooSmall(draft)) setShapes((s) => [...s, draft])
    setDraft(null)
  }

  async function save() {
    const canvas = canvasRef.current
    if (!canvas) return
    const url = exportJpeg(canvas)
    if (!url) return setError('The marked up copy is too large to save.')
    setSaving(true)
    try {
      await onSave({ name: markupName(photo.name), url })
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle className="font-display">Mark up photo</DialogTitle>
        <DialogDescription>Draw on the photo, then save a marked up copy. The original stays as it was.</DialogDescription>
      </DialogHeader>

      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border p-0.5" role="group" aria-label="Markup tool">
          {TOOLS.map((t) => (
            <button
              key={t.key}
              type="button"
              aria-pressed={tool === t.key}
              onClick={() => setTool(t.key)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-sm font-medium',
                tool === t.key ? 'bg-div-blue/10 text-div-blue-deep dark:text-div-blue' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <t.icon className="size-4" />
              <span className="max-sm:sr-only">{t.label}</span>
            </button>
          ))}
        </div>
        <div className="inline-flex items-center gap-1" role="group" aria-label="Color">
          {MARKUP_COLORS.map((c) => (
            <button
              key={c.value}
              type="button"
              aria-label={c.name}
              aria-pressed={color === c.value}
              onClick={() => setColor(c.value)}
              className={cn('size-7 rounded-full border-2', color === c.value ? 'border-div-navy dark:border-white' : 'border-border')}
              style={{ backgroundColor: c.value }}
            />
          ))}
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={() => setShapes((s) => s.slice(0, -1))} disabled={shapes.length === 0}>
          <Undo2 /> Undo
        </Button>
        {tool === 'text' && (
          <Input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            aria-label="Label text"
            className="h-8 w-full sm:w-48"
            placeholder="Label, then tap the photo"
          />
        )}
      </div>

      <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-lg bg-black">
        {error ? (
          <p className="p-6 text-sm text-white/80">{error}</p>
        ) : size ? (
          <canvas
            ref={canvasRef}
            width={size.w}
            height={size.h}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            aria-label="Photo to mark up"
            className="max-h-[65dvh] max-w-full touch-none"
            style={{ cursor: tool === 'text' ? 'text' : 'crosshair' }}
          />
        ) : (
          <p className="p-6 text-sm text-white/80">Opening photo</p>
        )}
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="button" onClick={save} disabled={saving || shapes.length === 0 || !!error}>
          Save marked up copy
        </Button>
      </DialogFooter>
    </>
  )
}
