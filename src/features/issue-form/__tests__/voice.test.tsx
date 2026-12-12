import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderApp } from '@/test/render'

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

describe('voice to issue', () => {
  it('plays the sample where there is no speech api and fills the form', async () => {
    const user = userEvent.setup()
    await renderApp('/projects/p-p-1042/issues', 'u-marcus-bell')
    await user.click(await screen.findByRole('button', { name: /new issue/i }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: /speak it/i }))
    expect(within(dialog).getByText(/Playing a sample/)).toBeInTheDocument()
    const fill = within(dialog).getByRole('button', { name: /fill the form/i })
    await waitFor(() => expect(fill).toBeEnabled(), { timeout: 5000 })
    await user.click(fill)
    const title = within(dialog).getByLabelText('Title') as HTMLInputElement
    expect(title.value).toMatch(/^Buzz on the left main speakers/)
    expect(within(dialog).getByText(/Filled from what you said/)).toBeInTheDocument()
    expect((within(dialog).getByRole('radio', { name: 'High' }) as HTMLInputElement).checked).toBe(true)
  })
})
