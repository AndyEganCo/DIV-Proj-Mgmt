import { selectOptionSync } from '@/test/selectOption'
import { fireEvent, screen, within } from '@testing-library/react'
import { renderApp } from '@/test/render'

describe('documents screens', () => {
  it('groups the project register by type with current revisions', async () => {
    await renderApp('/projects/p-p-1042/documents')
    expect(await screen.findByText('Drawing sets')).toBeInTheDocument()
    expect(screen.getByText('BOMs')).toBeInTheDocument()
    expect(screen.getByText('Change orders', { selector: '[data-slot=card-title] *, [data-slot=card-title]' })).toBeInTheDocument()
    expect(screen.getAllByText('Submittals').length).toBeGreaterThanOrEqual(1) // register group, plus the tab for people who see it
    expect(screen.getByText('AV Drawing Set')).toBeInTheDocument()
    expect(screen.getAllByText('IFC Rev 2').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Linked to D365')).toHaveLength(2)
    expect(screen.getAllByLabelText(/in SharePoint$/).length).toBe(7)
  })

  it('shows the drawing set history, transmittals and linked issues', async () => {
    await renderApp('/projects/p-p-1042/documents/d-p-1042-dwg')
    expect(await screen.findByText('Revision history')).toBeInTheDocument()
    expect(screen.getByText('Transmittal log')).toBeInTheDocument()
    expect(screen.getByText('IFC Rev 2 for coordination')).toBeInTheDocument()
    expect(screen.getByText('Issues found on this document')).toBeInTheDocument()
    expect(screen.queryByText(/^Superseded, see/)).not.toBeInTheDocument()
  })

  it('warns when a superseded revision is opened', async () => {
    await renderApp('/projects/p-p-1042/documents/d-p-1042-dwg?rev=d-p-1042-dwg-1')
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText('Superseded, see IFC Rev 2')).toBeInTheDocument()
    fireEvent.click(within(alert).getByRole('button', { name: 'Open IFC Rev 2' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('compares BOM revisions', async () => {
    await renderApp('/projects/p-p-1042/documents/d-p-1042-bom')
    expect(await screen.findByText('BOM compare')).toBeInTheDocument()
    expect(await screen.findByText('Lines added')).toBeInTheDocument()
    await selectOptionSync(screen.getByLabelText('From'), 'd-p-1042-bom-a')
    expect((await screen.findAllByText('Removed')).length).toBeGreaterThan(0)
    expect(screen.getAllByText('Added').length).toBeGreaterThan(0)
  })

  it('shows change order value and D365 link', async () => {
    await renderApp('/projects/p-p-1042/documents/d-p-1042-co1')
    expect(await screen.findByText('Change order value')).toBeInTheDocument()
    expect(screen.getByText('D365 record')).toBeInTheDocument()
    expect(screen.getByText('Approved')).toBeInTheDocument()
  })
})
