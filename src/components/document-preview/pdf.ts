import { useEffect, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'

/**
 * pdf.js, loaded on first use so it stays out of the main bundle. The legacy build
 * carries the polyfills older iPad and iPhone Safari need in the field.
 */
type PdfJs = typeof import('pdfjs-dist/legacy/build/pdf.mjs')
let lib: Promise<PdfJs> | null = null

export function loadPdfJs(): Promise<PdfJs> {
  lib ??= Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')]).then(([pdfjs, worker]) => {
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default
    return pdfjs
  })
  return lib
}

/** What pdf.js can open: bytes (demo, or a fetched Graph download) or a URL. */
export interface PdfSource {
  data?: Uint8Array
  url?: string
  /** Stable identity, so refetched bytes for the same file do not reload the viewer */
  key?: string
}

export type { PDFDocumentProxy }

/** Open a PDF. The bytes are copied because pdf.js hands its buffer to the worker. */
export async function openPdf(source: PdfSource): Promise<{ pdf: PDFDocumentProxy; close: () => void }> {
  const pdfjs = await loadPdfJs()
  const task = pdfjs.getDocument(source.data ? { data: source.data.slice() } : { url: source.url! })
  const pdf = await task.promise
  return { pdf, close: () => void task.destroy() }
}

/** Load a PDF for as long as the component is mounted. */
export function usePdfDocument(source: PdfSource | null) {
  const [state, setState] = useState<{ pdf: PDFDocumentProxy | null; error: boolean; key: unknown }>({ pdf: null, error: false, key: null })
  const key = source?.key ?? source?.url ?? source?.data ?? null
  useEffect(() => {
    if (!key) return
    let closed = false
    let close = () => {}
    openPdf(source!)
      .then((r) => {
        close = r.close
        if (closed) r.close()
        else setState({ pdf: r.pdf, error: false, key })
      })
      .catch(() => !closed && setState({ pdf: null, error: true, key }))
    return () => {
      closed = true
      close()
    }
    // source is identified by its bytes or URL
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  const current = state.key === key
  return { pdf: current ? state.pdf : null, error: current && state.error, loading: Boolean(key) && !(current && (state.pdf || state.error)) }
}
