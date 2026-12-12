import { screen } from '@testing-library/react'
import { renderApp } from '@/test/render'

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

describe('CloseoutTab', () => {
  it('shows the checklist, blocking punch, training and package on a job in closeout', async () => {
    await renderApp('/projects/p-p-1057/closeout')
    expect(await screen.findByText('Closeout checklist')).toBeInTheDocument()
    expect(screen.getByText('High priority punch blocks final acceptance.')).toBeInTheDocument()
    expect(screen.getByText('Lighting console and DMX network')).toBeInTheDocument()
    expect(screen.getByText(/Waiting on Steve Park/)).toBeInTheDocument()
    expect(screen.getByText('Closeout package')).toBeInTheDocument()
  })

  it('shows the certificate on a closed out job', async () => {
    await renderApp('/projects/p-p-1019/closeout')
    expect(await screen.findByText(/Closed out/)).toBeInTheDocument()
    expect(screen.getByText(/Certificate of Completion\.pdf/)).toBeInTheDocument()
  })
})
