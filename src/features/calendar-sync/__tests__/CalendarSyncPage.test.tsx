import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderApp } from '@/test/render'

describe('my calendars page', () => {
  it('shows categories and the default work and travel calendars', async () => {
    await renderApp('/settings/calendars')
    expect(await screen.findByRole('heading', { name: /My calendars/ })).toBeInTheDocument()
    expect(screen.getAllByTestId('calendar-category')).toHaveLength(5)
    expect(await screen.findByRole('article', { name: 'Div work' })).toBeInTheDocument()
    const travel = screen.getByRole('article', { name: 'Div travel' })
    expect(within(travel).getByLabelText('Div travel subscribe link')).toHaveDisplayValue(/\/cal\/.+\.ics$/)
  })

  it('makes a new calendar from picked categories', async () => {
    const user = userEvent.setup()
    await renderApp('/settings/calendars')
    await screen.findByRole('article', { name: 'Div work' })
    await user.click(screen.getByRole('button', { name: /New calendar/ }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: /Save calendar/ }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Give the calendar a name')
    await user.type(within(dialog).getByLabelText('Name'), 'Sprints only')
    await user.click(within(dialog).getByRole('checkbox', { name: 'Sprints' }))
    await user.click(within(dialog).getByRole('button', { name: /Save calendar/ }))
    expect(await screen.findByRole('article', { name: 'Sprints only' })).toBeInTheDocument()
  })

  it('links from the team schedule', async () => {
    await renderApp('/schedule')
    expect(await screen.findByRole('link', { name: /Add to my calendar/ })).toHaveAttribute('href', '/settings/calendars')
  })
})
