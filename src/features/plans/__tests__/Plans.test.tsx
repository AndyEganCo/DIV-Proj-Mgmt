import { fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { read } from '@/data/store'
import { renderApp } from '@/test/render'

describe('Floor plans tab', () => {
  it('shows pins on the sheet and opens one', async () => {
    await renderApp('/projects/p-p-1042/plans')
    const pin = await screen.findByRole('button', { name: /^T-0002:/ })
    await userEvent.click(pin)
    expect(await screen.findByRole('link', { name: 'Open issue' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Move pin/ })).toBeInTheDocument()
  })

  it('drops a pin and logs an issue at that spot', async () => {
    await renderApp('/projects/p-p-1042/plans')
    await userEvent.click(await screen.findByRole('button', { name: /Drop a pin/ }))
    expect(screen.getByRole('status')).toHaveTextContent('Tap the sheet')
    fireEvent.click(screen.getByTestId('plan-sheet'), { clientX: 0, clientY: 0 })
    const dialog = await screen.findByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('What is wrong'), 'Wall plate cover missing')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Log issue' }))
    expect(await screen.findByRole('button', { name: /Wall plate cover missing/ })).toBeInTheDocument()
    const issue = read().issues.find((i) => i.title === 'Wall plate cover missing')!
    expect(read().issuePins.some((p) => p.issueId === issue.id)).toBe(true)
  })
})
