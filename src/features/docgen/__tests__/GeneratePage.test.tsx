import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { read } from '@/data/store'
import { renderApp } from '@/test/render'

describe('generate documents', () => {
  it('lists the Div templates and what was generated on the project', async () => {
    await renderApp('/projects/p-p-1042/generate')
    expect(await screen.findByRole('heading', { name: 'Generate documents' })).toBeInTheDocument()
    for (const name of [/Generate change order/, /Generate RFI/, /Generate submittal transmittal/, /Generate kickoff and turnover/]) expect(screen.getByRole('button', { name })).toBeInTheDocument()
    const list = await screen.findByRole('list', { name: 'Generated documents' })
    expect(within(list).getByText('RFI-04')).toBeInTheDocument()
    expect(within(list).getByText('CO-004')).toBeInTheDocument()
  })

  it('generates an RFI from an issue, edits it and files it', async () => {
    const user = userEvent.setup()
    await renderApp('/projects/p-p-1042/generate')
    await user.click(await screen.findByRole('button', { name: /Generate RFI/ }))
    const source = await screen.findByLabelText('Start from')
    const issueOption = within(source).getAllByRole<HTMLOptionElement>('option').find((o) => o.value.startsWith('issue:'))!
    await user.selectOptions(source, issueOption)
    await user.click(screen.getByRole('button', { name: 'Generate draft' }))
    expect(await screen.findByRole('heading', { name: 'RFI-08' })).toBeInTheDocument()
    expect(screen.getAllByText('REQUEST FOR INFORMATION (RFI)').length).toBeGreaterThan(0)
    const title = screen.getByLabelText('Title')
    await user.clear(title)
    await user.type(title, 'Lobby display backing')
    await user.click(screen.getByRole('button', { name: /File to SharePoint/ }))
    await waitFor(() => expect(read().generatedDocuments.find((d) => d.number === 'RFI-08')?.status).toBe('filed'))
    const doc = read().generatedDocuments.find((d) => d.number === 'RFI-08')!
    expect(doc.title).toBe('Lobby display backing')
    expect(doc.folderPath).toBe('1000-PROJECT_MANAGE/1400-COMMUNICATIONS/1450-RFI/RFI-08 Lobby display backing')
    expect(await screen.findByText(/Filed v1/)).toBeInTheDocument()
  })

  it('shows the change order with its approval flag and how we do it', async () => {
    const doc = () => read().generatedDocuments.find((d) => d.number === 'CO-004')!
    await renderApp('/projects/p-p-1042/generate')
    await userEvent.setup().click(await screen.findByText('CO-004'))
    expect(await screen.findByRole('heading', { name: 'Change order CO-004' })).toBeInTheDocument()
    expect(screen.getByText('How we do it')).toBeInTheDocument()
    expect(screen.getByText('CONTRACT MODIFICATION')).toBeInTheDocument()
    expect(screen.getByLabelText('Modification title')).toHaveValue(doc().title)
  })
})
