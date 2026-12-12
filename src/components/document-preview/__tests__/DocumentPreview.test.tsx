import { fireEvent, screen, within } from '@testing-library/react'
import { read, resetDemo } from '@/data/store'
import { renderApp } from '@/test/render'

describe('document previews', () => {
  it('shows the signed change order PDF inline with page, zoom, download and SharePoint controls', async () => {
    await renderApp('/projects/p-p-1042/documents/d-p-1042-co1')
    expect(await screen.findByText('Signed preview')).toBeInTheDocument()
    expect(screen.getByText(/CO-001 Add confidence monitor - signed\.pdf/)).toBeInTheDocument()
    expect(await screen.findByText('Page 1 of 3')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
    expect(screen.getByText('Page 2 of 3')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    expect(screen.getByRole('button', { name: 'Fit' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('link', { name: /Download CO-001/ })).toHaveAttribute('download', 'CO-001 Add confidence monitor - signed.pdf')
    expect(screen.getAllByRole('link', { name: /Open in SharePoint/ }).some((a) => a.getAttribute('href')?.includes('1600-CHANGE_ORDERS'))).toBe(true)
  })

  it('previews the revision picked in the history', async () => {
    await renderApp('/projects/p-p-1042/documents/d-p-1042-dwg?rev=d-p-1042-dwg-1')
    expect(await screen.findByText('IFC Rev 1 preview')).toBeInTheDocument()
    expect(await screen.findByText(/4290|IFC\.pdf/)).toBeInTheDocument()
  })

  it('falls back to SharePoint for a BOM, which has no PDF', async () => {
    await renderApp('/projects/p-p-1042/documents/d-p-1042-bom')
    expect(await screen.findByText('No PDF preview for this file')).toBeInTheDocument()
    expect(screen.queryByText(/Page \d of/)).not.toBeInTheDocument()
  })

  it('opens a document from its thumbnail in the register', async () => {
    await renderApp('/projects/p-p-1042/documents')
    fireEvent.click(await screen.findByRole('button', { name: /Preview CO-002/ }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/CO-002/, { selector: 'h2' })).toBeInTheDocument()
    expect(await within(dialog).findByText('Page 1 of 3')).toBeInTheDocument()
  })

  it('shows the drawing an RFI asks about and the package a submittal sent', async () => {
    resetDemo()
    const rfi = read().rfis.find((r) => r.projectId === 'p-p-1042' && r.documentId)!
    const sub = read().submittals.find((s) => s.projectId === 'p-p-1042' && s.documentId)!
    const view = await renderApp(`/projects/p-p-1042/rfis/${rfi.id}`)
    expect(await screen.findByText(rfi.drawingRef ? `Drawing, ${rfi.drawingRef}` : 'Drawing')).toBeInTheDocument()
    expect(await screen.findByText(/^Page 1 of/)).toBeInTheDocument()
    view.unmount()
    await renderApp(`/projects/p-p-1042/submittals/${sub.id}`)
    expect(await screen.findByText(`Package, Rev ${sub.revision}`)).toBeInTheDocument()
  })
})
