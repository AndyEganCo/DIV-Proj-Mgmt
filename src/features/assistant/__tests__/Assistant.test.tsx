import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { read } from '@/data/store'
import { renderApp } from '@/test/render'

describe('Assistant card', () => {
  it('summarizes the project and checks the BOM', async () => {
    await renderApp('/projects/p-p-1042')
    await userEvent.click(await screen.findByRole('button', { name: 'Summarize this project' }))
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText(/Grace Fellowship Worship Center is/)).toBeInTheDocument()
    expect(within(dialog).getByText('Next steps')).toBeInTheDocument()
  })

  it('drafts an RFI from an issue and saves it', async () => {
    await renderApp('/projects/p-p-1042')
    await userEvent.click(await screen.findByRole('button', { name: 'Draft an RFI from an issue' }))
    const dialog = await screen.findByRole('dialog')
    const save = await within(dialog).findByRole('button', { name: 'Save as RFI draft' })
    const before = read().rfis.length
    await userEvent.click(save)
    expect(await screen.findByText('RFI saved as a draft')).toBeInTheDocument()
    expect(read().rfis.length).toBe(before + 1)
  })
})
