import { ChevronLeft, ChevronRight, Download, ExternalLink, FileSpreadsheet, FileText, Maximize2, Minus, Plus, TriangleAlert } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { type PDFDocumentProxy, usePdfDocument } from './pdf'

/**
 * A file in SharePoint that the app can preview. SharePointDocumentFile from '@/data/api' fits;
 * so does any file with a URL (a static sample, a Graph download URL).
 */
export interface PreviewFile {
  /** File name as stored, e.g. "CO-001 Add confidence monitor - signed.pdf" */
  name: string
  /** Opens the file in SharePoint */
  webUrl: string
  /** False for files the app cannot draw inline (Excel, DWG). The fallback offers SharePoint. */
  previewable: boolean
  data?: Uint8Array
  url?: string
  /** SharePoint version label */
  version?: string
  /** Folder path in the project library */
  path?: string
}

const fileKey = (f: PreviewFile) => `${f.path ?? ''}/${f.name}@${f.version ?? ''}:${f.data?.length ?? f.url ?? ''}`
const sourceOf = (file: PreviewFile | null | undefined) => (file?.previewable && (file.data || file.url) ? { data: file.data, url: file.url, key: fileKey(file) } : null)

// ---------- One page on a canvas ----------

function PageCanvas({ pdf, pageNumber, width, scale, className, label }: { pdf: PDFDocumentProxy; pageNumber: number; width?: number; scale?: number; className?: string; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  useEffect(() => {
    let cancelled = false
    let task: { cancel: () => void; promise: Promise<void> } | null = null
    pdf.getPage(pageNumber).then((page) => {
      if (cancelled || !ref.current) return
      const base = page.getViewport({ scale: 1 })
      const s = width ? width / base.width : (scale ?? 1)
      const viewport = page.getViewport({ scale: s })
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const canvas = ref.current
      canvas.width = Math.floor(viewport.width * dpr)
      canvas.height = Math.floor(viewport.height * dpr)
      setSize({ w: viewport.width, h: viewport.height })
      task = page.render({ canvas, viewport, transform: dpr === 1 ? undefined : [dpr, 0, 0, dpr, 0, 0] })
      task.promise.catch(() => {})
    })
    return () => {
      cancelled = true
      task?.cancel()
    }
  }, [pdf, pageNumber, width, scale])
  return <canvas ref={ref} role="img" aria-label={label} className={cn('block bg-white', className)} style={size ? { width: size.w, height: size.h } : { width: width ?? 0, height: 0 }} />
}

// ---------- Thumbnail ----------

/** Rendered first pages, so lists do not redraw them on every visit. */
const thumbCache = new Map<string, string>()

function ThumbImage({ file, width }: { file: PreviewFile; width: number }) {
  const key = fileKey(file)
  const [src, setSrc] = useState(() => thumbCache.get(key) ?? null)
  const source = src ? null : sourceOf(file)
  const { pdf, error } = usePdfDocument(source)
  useEffect(() => {
    if (!pdf || src) return
    let cancelled = false
    pdf.getPage(1).then(async (page) => {
      const base = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: (width * 2) / base.width })
      const canvas = document.createElement('canvas')
      canvas.width = Math.floor(viewport.width)
      canvas.height = Math.floor(viewport.height)
      await page.render({ canvas, viewport }).promise
      if (cancelled) return
      const url = canvas.toDataURL('image/png')
      thumbCache.set(key, url)
      setSrc(url)
    }).catch(() => {})
    return () => {
      cancelled = true
    }
  }, [pdf, src, key, width])
  if (src) return <img src={src} alt="" className="block h-full w-full object-contain" />
  if (error) return <TriangleAlert className="size-4 text-muted-foreground" />
  return <Skeleton className="h-full w-full rounded-none" />
}

/**
 * Small first page preview for list rows. Click opens the viewer. Files with no PDF show
 * a plain file icon instead, so every row keeps the same shape.
 */
export function DocumentThumbnail({ file, loading, onOpen, className, label }: { file: PreviewFile | null | undefined; loading?: boolean; onOpen?: () => void; className?: string; label?: string }) {
  const box = cn('flex h-14 w-11 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-white dark:border-white/15', className)
  if (loading) return <Skeleton className={cn('h-14 w-11 shrink-0 rounded-md', className)} />
  if (!file?.previewable) {
    const Icon = file?.name.toLowerCase().endsWith('.xlsx') ? FileSpreadsheet : FileText
    return (
      <span className={cn(box, 'bg-muted dark:bg-muted')} title={file ? `${file.name}, no preview` : 'No file in SharePoint'}>
        <Icon className="size-4 text-muted-foreground" />
      </span>
    )
  }
  return (
    <button type="button" onClick={onOpen} className={cn(box, 'cursor-zoom-in transition-shadow hover:ring-2 hover:ring-div-blue/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none')} aria-label={label ?? `Preview ${file.name}`}>
      <ThumbImage file={file} width={44} />
    </button>
  )
}

// ---------- File actions ----------

/** Download and "Open in SharePoint". Download uses the bytes when the app has them. */
export function FileActions({ file, size = 'sm', compact }: { file: PreviewFile; size?: 'sm' | 'xs'; compact?: boolean }) {
  const href = useMemo(() => (file.data ? URL.createObjectURL(new Blob([file.data.slice()], { type: 'application/pdf' })) : (file.url ?? null)), [file])
  useEffect(() => () => void (href?.startsWith('blob:') && URL.revokeObjectURL(href)), [href])
  return (
    <>
      {href && (
        <Button variant="outline" size={size} asChild>
          <a href={href} download={file.name} aria-label={`Download ${file.name}`}>
            <Download />
            {!compact && <span className="hidden sm:inline">Download</span>}
          </a>
        </Button>
      )}
      <Button variant="outline" size={size} asChild>
        <a href={file.webUrl} target="_blank" rel="noreferrer">
          {compact ? <span className="sr-only">Open in SharePoint</span> : 'Open in SharePoint'}
          <ExternalLink />
        </a>
      </Button>
    </>
  )
}

// ---------- Viewer ----------

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3]

/** pdf.js viewer: one page at a time, page buttons, zoom and fit to width. */
export function PdfViewer({ file, className }: { file: PreviewFile; className?: string }) {
  const source = sourceOf(file)
  const { pdf, error, loading } = usePdfDocument(source)
  const [page, setPage] = useState(1)
  const [zoom, setZoom] = useState<'fit' | number>('fit')
  const [fitWidth, setFitWidth] = useState(0)
  const [pageWidth, setPageWidth] = useState(612)
  const scroller = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!pdf) return
    pdf.getPage(page).then((p) => setPageWidth(p.getViewport({ scale: 1 }).width))
  }, [pdf, page])
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const measure = () => setFitWidth(Math.max(120, el.clientWidth - 32))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const pages = pdf?.numPages ?? 0
  const fitScale = fitWidth / pageWidth
  const scale = zoom === 'fit' ? fitScale : zoom
  const step = (dir: 1 | -1) => {
    const next = dir === 1 ? ZOOMS.find((z) => z > scale + 0.01) : [...ZOOMS].reverse().find((z) => z < scale - 0.01)
    if (next) setZoom(next)
  }
  const go = (p: number) => {
    setPage(Math.min(Math.max(1, p), pages))
    if (scroller.current) scroller.current.scrollTop = 0
  }

  return (
    <div
      className={cn('flex min-h-0 flex-col overflow-hidden rounded-lg border', className)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight' || e.key === 'PageDown') go(page + 1)
        if (e.key === 'ArrowLeft' || e.key === 'PageUp') go(page - 1)
      }}
    >
      <div className="flex flex-wrap items-center gap-1 border-b bg-card px-2 py-1.5">
        <Button variant="ghost" size="icon-sm" onClick={() => go(page - 1)} disabled={page <= 1} aria-label="Previous page">
          <ChevronLeft />
        </Button>
        <span className="min-w-20 text-center text-xs tabular-nums text-muted-foreground" aria-live="polite">
          {pages ? `Page ${page} of ${pages}` : 'Loading'}
        </span>
        <Button variant="ghost" size="icon-sm" onClick={() => go(page + 1)} disabled={page >= pages} aria-label="Next page">
          <ChevronRight />
        </Button>
        <div className="ml-auto flex items-center gap-1">
          <Button variant="ghost" size="icon-sm" onClick={() => step(-1)} disabled={scale <= ZOOMS[0] + 0.01} aria-label="Zoom out">
            <Minus />
          </Button>
          <span className="w-11 text-center text-xs tabular-nums text-muted-foreground">{Math.round(scale * 100)}%</span>
          <Button variant="ghost" size="icon-sm" onClick={() => step(1)} disabled={scale >= ZOOMS[ZOOMS.length - 1] - 0.01} aria-label="Zoom in">
            <Plus />
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setZoom('fit')} aria-pressed={zoom === 'fit'} className={cn('text-xs', zoom === 'fit' && 'text-div-blue-deep dark:text-div-blue')}>
            Fit
          </Button>
        </div>
      </div>
      <div ref={scroller} tabIndex={0} aria-label={`${file.name} preview`} className="min-h-0 flex-1 overflow-auto bg-muted p-4 focus-visible:outline-none">
        {error ? (
          <p className="py-10 text-center text-sm text-muted-foreground">This PDF could not be opened here. Open it in SharePoint instead.</p>
        ) : loading || !pdf || !fitWidth ? (
          <Skeleton className="mx-auto aspect-[17/22] w-full max-w-xl rounded-none" />
        ) : (
          <PageCanvas pdf={pdf} pageNumber={page} scale={scale} label={`Page ${page} of ${file.name}`} className="mx-auto shadow-sm ring-1 ring-black/10" />
        )}
      </div>
    </div>
  )
}

// ---------- Panel, drawer and fallback ----------

function Fallback({ file }: { file: PreviewFile | null }) {
  const sheet = file?.name.toLowerCase().endsWith('.xlsx')
  return (
    <div className="flex items-start gap-3 rounded-lg border border-dashed px-4 py-3">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-div-blue/10 text-div-blue-deep dark:text-div-blue">{sheet ? <FileSpreadsheet className="size-4" /> : <FileText className="size-4" />}</span>
      <div className="min-w-0 text-sm">
        <div className="font-medium">{file ? 'No PDF preview for this file' : 'No file in SharePoint yet'}</div>
        <div className="text-xs text-muted-foreground">
          {file ? `${file.name} is ${sheet ? 'an Excel workbook' : 'not a PDF'}. Open it in SharePoint to view it.` : 'Upload the PDF with the next revision and it will show here.'}
        </div>
      </div>
    </div>
  )
}

/**
 * Inline preview card for a detail page: the file, a viewer with page and zoom, and
 * buttons to expand, download and open in SharePoint. Falls back quietly when the
 * revision has no PDF.
 */
export function DocumentPreviewPanel({ file, isLoading, title = 'Preview', className }: { file: PreviewFile | null | undefined; isLoading?: boolean; title?: string; className?: string }) {
  const [expanded, setExpanded] = useState(false)
  return (
    <Card className={cn('gap-3 rounded-2xl py-5', className)}>
      <CardHeader className="px-5">
        <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1 basis-48">
            <CardTitle className="font-display">{title}</CardTitle>
            {file && (
              <p className="mt-1 truncate text-xs text-muted-foreground" title={file.path}>
                {file.name}
                {file.version && ` · v${file.version}`}
              </p>
            )}
          </div>
          {file && (
            <div className="flex flex-wrap gap-2">
              {file.previewable && (
                <Button variant="outline" size="sm" onClick={() => setExpanded(true)} aria-label="Expand preview">
                  <Maximize2 />
                  <span className="hidden sm:inline">Expand</span>
                </Button>
              )}
              <FileActions file={file} />
            </div>
          )}
        </div>
      </CardHeader>
      <CardContent className="px-5">
        {isLoading || file === undefined ? (
          <Skeleton className="h-96 rounded-lg" />
        ) : file?.previewable ? (
          <PdfViewer key={fileKey(file)} file={file} className="h-[26rem] md:h-[34rem]" />
        ) : (
          <Fallback file={file} />
        )}
      </CardContent>
      {file?.previewable && <DocumentPreviewSheet file={file} open={expanded} onOpenChange={setExpanded} />}
    </Card>
  )
}

/** Wide centered modal with the viewer, opened from a thumbnail or the Expand button. */
export function DocumentPreviewSheet({ file, open, onOpenChange, title, description }: { file: PreviewFile | null | undefined; open: boolean; onOpenChange: (open: boolean) => void; title?: string; description?: string }) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full gap-0 overflow-hidden sm:h-[90dvh] sm:max-w-3xl lg:max-w-5xl">
        <SheetHeader className="border-b pr-12">
          <SheetTitle className="truncate font-display">{title ?? file?.name ?? 'Preview'}</SheetTitle>
          <SheetDescription className="truncate">{description ?? file?.path ?? 'SharePoint file'}</SheetDescription>
          {file && (
            <div className="flex flex-wrap gap-2 pt-1">
              <FileActions file={file} />
            </div>
          )}
        </SheetHeader>
        <div className="flex min-h-0 flex-1 flex-col p-4">{file?.previewable ? <PdfViewer key={fileKey(file)} file={file} className="flex-1" /> : <Fallback file={file ?? null} />}</div>
      </SheetContent>
    </Sheet>
  )
}
