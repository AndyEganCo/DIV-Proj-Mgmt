import { selectOption } from '@/test/selectOption'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { read } from '@/data/store'
import { renderApp } from '@/test/render'
import { projectRefOf } from '@/lib/projectRef'

const GRACE = 'p-p-1042'

describe('RFI log and detail', () => {
  it('shows the log with stats, ball in court and filters', async () => {
    const user = userEvent.setup()
    await renderApp(`/projects/${projectRefOf(GRACE)}/rfis`)
    const table = await screen.findByRole('table', { name: 'RFI log' })
    expect(screen.getByRole('link', { name: 'RFIs' })).toBeInTheDocument()
    expect(screen.getByText('Ball in our court')).toBeInTheDocument()
    const open = read().rfis.filter((r) => r.projectId === GRACE && (r.status === 'Open' || r.status === 'Answered'))
    expect(within(table).getAllByRole('row')).toHaveLength(open.length + 1)
    expect(within(table).getAllByText(/d late/).length).toBeGreaterThan(0)

    await user.click(screen.getByRole('radio', { name: /All/ }))
    const all = read().rfis.filter((r) => r.projectId === GRACE)
    expect(within(screen.getByRole('table', { name: 'RFI log' })).getAllByRole('row')).toHaveLength(all.length + 1)
    expect(screen.getByRole('button', { name: /Export log/ })).toBeInTheDocument()
  })

  it('logs an answer from email and closes the RFI', async () => {
    const user = userEvent.setup()
    const rfi = read().rfis.find((r) => r.projectId === GRACE && r.status === 'Open')!
    await renderApp(`/projects/${GRACE}/rfis/${rfi.id}`)
    expect(await screen.findByRole('heading', { name: rfi.subject })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Log answer' }))
    const form = screen.getByRole('form', { name: 'Log the official answer' })
    await user.type(within(form).getByRole('textbox'), 'Confirmed as proposed.')
    await user.click(within(form).getByRole('button', { name: 'Save answer' }))
    await waitFor(() => expect(read().rfis.find((r) => r.id === rfi.id)!.status).toBe('Answered'))
    expect(await screen.findByText('Confirmed as proposed.')).toBeInTheDocument()
    expect(screen.getByText(/Received by email, logged by Marcus Bell/)).toBeInTheDocument()

    await user.click(await screen.findByRole('button', { name: 'Close RFI' }))
    await user.click(within(screen.getByRole('form', { name: 'Close the RFI' })).getByRole('button', { name: 'Close RFI' }))
    await waitFor(() => expect(read().rfis.find((r) => r.id === rfi.id)!.status).toBe('Closed'))
  })

  it('creates and sends a new RFI', async () => {
    const user = userEvent.setup()
    await renderApp(`/projects/${projectRefOf(GRACE)}/rfis`)
    await user.click(await screen.findByRole('button', { name: /New RFI/ }))
    await user.type(screen.getByLabelText('Subject'), 'Floor box finish')
    await user.type(screen.getByLabelText('Question'), 'Brushed steel or black covers in the sanctuary?')
    const to = screen.getByLabelText('To (must answer)')
    await selectOption(user, to, 'contact:c-renee-calloway')
    await user.click(screen.getByRole('button', { name: 'Send RFI' }))
    await waitFor(() => expect(read().rfis.some((r) => r.subject === 'Floor box finish' && r.status === 'Open')).toBe(true))
    expect(await screen.findByRole('heading', { name: 'Floor box finish' })).toBeInTheDocument()
  })
})

describe('submittal log and detail', () => {
  it('shows order risk and resubmits a returned submittal', async () => {
    const user = userEvent.setup()
    await renderApp(`/projects/${GRACE}/submittals`)
    const table = await screen.findByRole('table', { name: 'Submittal log' })
    expect(within(table).getAllByText('Order date passed').length).toBeGreaterThan(0)
    expect(screen.getByText('Holding up orders')).toBeInTheDocument()

    const returned = read().submittals.find((s) => s.projectId === GRACE && s.status === 'Returned')!
    await user.click(within(table).getByRole('link', { name: returned.title }))
    await user.click(await screen.findByRole('button', { name: 'Resubmit as Rev 1' }))
    const form = screen.getByRole('form', { name: 'Resubmit as Rev 1' })
    const file = new File(['pdf'], 'Rack elevations Rev 1.pdf', { type: 'application/pdf' })
    await user.upload(within(form).getByLabelText('Attach files'), file)
    expect(await within(form).findByText('Rack elevations Rev 1.pdf')).toBeInTheDocument()
    await user.click(within(form).getByRole('button', { name: 'Resubmit' }))
    await waitFor(() => expect(read().submittals.find((s) => s.id === returned.id)).toMatchObject({ status: 'Submitted', revision: 1 }))
  })
})

describe('status report', () => {
  it('lists open RFIs with the client action items on the project overview', async () => {
    await renderApp(`/projects/${GRACE}`)
    expect(await screen.findByText('Client action items and RFIs')).toBeInTheDocument()
    const rfi = read().rfis.find((r) => r.projectId === GRACE && r.clientVisible && r.status === 'Open')!
    expect(await screen.findByText(rfi.subject)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'RFI log' })).toHaveAttribute('href', `/projects/${projectRefOf(GRACE)}/rfis`)
  })
})
