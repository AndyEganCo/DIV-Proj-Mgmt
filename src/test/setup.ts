import '@testing-library/jest-dom/vitest'
import { afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'

afterEach(() => {
  cleanup()
  localStorage.clear()
})

// Radix Switch and friends measure themselves; jsdom has no ResizeObserver
if (!('ResizeObserver' in globalThis)) {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
}

// pdf.js needs a real canvas and a worker, which jsdom lacks. Screens get a fake
// document with the page count; the PDFs themselves are tested in data/__tests__.
vi.mock('@/components/document-preview/pdf', async () => {
  const { useMemo } = await import('react')
  const fakePage = {
    getViewport: ({ scale }: { scale: number }) => ({ width: 612 * scale, height: 792 * scale }),
    render: () => ({ promise: Promise.resolve(), cancel() {} }),
  }
  const fakePdf = { numPages: 3, getPage: async () => fakePage }
  return {
    loadPdfJs: async () => ({}),
    openPdf: async () => ({ pdf: fakePdf, close() {} }),
    usePdfDocument: (source: unknown) => useMemo(() => ({ pdf: source ? fakePdf : null, error: false, loading: false }), [source]),
  }
})
HTMLCanvasElement.prototype.getContext = (() => null) as unknown as typeof HTMLCanvasElement.prototype.getContext
HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,'

// cmdk scrolls the active option into view; jsdom has no layout
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {}
