import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { read } from '@/data/store'
import { renderApp } from '@/test/render'

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

describe('Weekly client email', () => {
  it('opens a prefilled email and sends it', async () => {
    await renderApp('/projects/p-p-1042/status')
    await userEvent.click(await screen.findByRole('button', { name: /Weekly client email/ }))
    const dialog = await screen.findByRole('dialog')
    const subject = (await within(dialog).findByLabelText('Subject')) as HTMLInputElement
    expect(subject.value).toMatch(/weekly update/)
    await userEvent.click(within(dialog).getByRole('button', { name: /Send to/ }))
    expect(await screen.findByText(/Weekly update sent/)).toBeInTheDocument()
    expect(read().outbox.some((o) => o.event === 'client.weeklyUpdate')).toBe(true)
  })
})
