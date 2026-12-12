import { screen } from '@testing-library/react'
import { renderApp } from '@/test/render'

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

describe('ServiceTab', () => {
  it('shows hypercare, warranty, handoff and tickets on the closed out job', async () => {
    await renderApp('/projects/p-p-1019/service')
    expect(await screen.findByText('In hypercare')).toBeInTheDocument()
    expect(screen.getByText('Warranty coverage')).toBeInTheDocument()
    expect(screen.getByText('Stream encoder drops audio on Sunday morning feed')).toBeInTheDocument()
    expect(screen.getByText(/Accepted/)).toBeInTheDocument()
  })
})
