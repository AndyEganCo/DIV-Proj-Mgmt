import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { updateIssue } from '@/data/api'
import { read } from '@/data/store'
import { renderApp } from '@/test/render'

// Radix Checkbox measures itself; jsdom has no ResizeObserver
beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
})

describe('issue a new revision', () => {
  it('issues IFC Rev 3 on a drawing set and supersedes Rev 2', async () => {
    await renderApp('/projects/HOWATLAN-0021142/documents/d-p-1042-dwg')
    fireEvent.click(await screen.findByRole('button', { name: 'Issue new revision' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText('Label')).toHaveValue('IFC Rev 3')
    expect(within(dialog).getByText(/IFC Rev 2 becomes superseded/)).toBeInTheDocument()
    fireEvent.change(within(dialog).getByLabelText('What changed'), { target: { value: 'Moved the FOH rack to the booth' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Issue IFC Rev 3' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await screen.findByText('IFC Rev 3 issued for IFC')).toBeInTheDocument()
    expect(screen.getAllByText('Moved the FOH rack to the booth').length).toBeGreaterThan(0)
    const db = read()
    expect(db.revisions.find((r) => r.id === 'd-p-1042-dwg-2')!.status).toBe('superseded')
    expect(db.outbox.some((o) => o.event === 'document.revised' && o.subject === 'HOWATLAN-0021142-AV IFC Rev 3 issued')).toBe(true)
  })

  it('previews BOM changes before issuing', async () => {
    await renderApp('/projects/p-p-1042/documents/d-p-1042-bom')
    fireEvent.click(await screen.findByRole('button', { name: 'Issue new revision' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('button', { name: 'Review BOM changes' })).toBeDisabled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Start from Rev C' }))
    const bom = within(dialog).getByLabelText(/^BOM lines/) as HTMLTextAreaElement
    fireEvent.change(bom, { target: { value: `${bom.value}\nSHURE-ULXD4Q,Shure,Quad receiver,2,FOH` } })
    fireEvent.change(within(dialog).getByLabelText('What changed'), { target: { value: 'Added quad receivers for the choir' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Review BOM changes' }))

    expect(await within(dialog).findByText('Review BOM changes for Rev D')).toBeInTheDocument()
    expect(await within(dialog).findByText('SHURE-ULXD4Q')).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Issue Rev D' }))
    await waitFor(() => expect(read().documents.find((d) => d.id === 'd-p-1042-bom')!.currentRevisionId).not.toBe('d-p-1042-bom-c'))
  })

  it('flags bad BOM rows', async () => {
    await renderApp('/projects/p-p-1042/documents/d-p-1042-bom')
    fireEvent.click(await screen.findByRole('button', { name: 'Issue new revision' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('BOM lines'), { target: { value: 'X-1,Acme,Thing,two,Stage' } })
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Row 1: Qty for X-1 must be a whole number above 0')
  })

  it('shows a found on superseded rev hint on the issue page', async () => {
    const issue = read().issues.find((i) => i.projectId === 'p-p-1042')!
    await renderApp(`/projects/p-p-1042/issues/${issue.id}`)
    await updateIssue(issue.id, { documentRevisionId: 'd-p-1042-dwg-1' })
    expect(await screen.findByText(/Found on superseded rev\. HOWATLAN-0021142-AV IFC Rev 2 is current/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'check it there' })).toHaveAttribute('href', '/projects/HOWATLAN-0021142/documents/d-p-1042-dwg')
  })
})
