import { selectOption } from '@/test/selectOption'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { read } from '@/data/store'
import { todayISO } from '@/lib/dates'
import { renderApp } from '@/test/render'

describe('daily site logs', () => {
  it('shows the timeline on the project tab', async () => {
    await renderApp('/projects/p-p-1042/logs')
    expect(await screen.findAllByRole('link', { name: /Daily log for/ })).toHaveLength(10)
    expect(screen.getByRole('button', { name: /Today's log/ })).toBeInTheDocument()
  })

  it('shows the weekly rollup', async () => {
    const last = read().siteLogs.filter((l) => l.projectId === 'p-p-1042').sort((a, b) => b.date.localeCompare(a.date))[0]
    await renderApp(`/projects/p-p-1042/logs?view=week&week=${last.date}`)
    expect(await screen.findByText('Delays by cause')).toBeInTheDocument()
    expect(screen.getByText('Work completed by area')).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Days this week' })).toBeInTheDocument()
  })

  it('lets the install lead write and sign today from the home page', async () => {
    const user = userEvent.setup()
    await renderApp('/home', 'u-wes-harlan')
    const card = (await screen.findByText("Today's daily logs")).closest('[data-slot="card"]') as HTMLElement
    await user.click(within(card).getAllByRole('button', { name: /Start log/ })[0])
    expect(await screen.findByRole('heading', { name: /Daily log,/ })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Sign and submit/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/work completed/)

    await user.click(screen.getByRole('radio', { name: 'Clear' }))
    await user.click(screen.getByRole('button', { name: /Add work/ }))
    await selectOption(user, screen.getByLabelText('Room or system'), 'Stage')
    await user.type(screen.getByLabelText('What got done'), 'Set stage boxes')
    await user.click(screen.getByRole('button', { name: /Sign and submit/ }))
    await waitFor(() => expect(read().siteLogs.find((l) => l.date === todayISO() && l.status === 'signed')).toBeTruthy())
    const log = read().siteLogs.find((l) => l.date === todayISO())!
    expect(log.weather).toBe('Clear')
    expect(log.work[0].area).toBe('Stage')
  })

  it('shows site activity on a new status report', async () => {
    const user = userEvent.setup()
    await renderApp('/projects/p-p-1042/status')
    await user.click(await screen.findByRole('button', { name: /New report/ }))
    await screen.findByLabelText('Status summary')
    await user.click(screen.getByRole('tab', { name: 'Preview' }))
    const section = await screen.findByRole('region', { name: 'Site activity this week' })
    expect(within(section).getByText('Crew hours')).toBeInTheDocument()
  })
})
