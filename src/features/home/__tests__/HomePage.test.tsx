import { screen, within } from '@testing-library/react'
import { renderApp } from '@/test/render'

describe('My work', () => {
  it('shows my projects with number and client, and a three week calendar that opens the schedule', async () => {
    await renderApp('/home', 'u-jordan-pike')
    expect(await screen.findByRole('heading', { name: 'My work' })).toBeInTheDocument()

    const projects = (await screen.findByText('My projects')).closest('[data-slot="card"]') as HTMLElement
    const projectLinks = within(projects).getAllByRole('link').filter((a) => /^\/projects\/[^/]+$/.test(a.getAttribute('href') ?? ''))
    expect(projectLinks.length).toBeGreaterThan(0)
    expect(projectLinks[0].textContent).toMatch(/HOWATLAN-\d{7}/)

    const calendar = screen.getByText('Next 3 weeks').closest('[data-slot="card"]') as HTMLElement
    const grid = within(calendar).getByRole('grid', { name: /next 3 weeks/i })
    const days = within(grid).getAllByRole('link')
    expect(days).toHaveLength(15)
    for (const d of days) expect(d.getAttribute('href')).toMatch(/^\/schedule\?sprint=\d{4}-\d{2}-\d{2}&person=u-jordan-pike$/)
    const agenda = within(calendar).getAllByRole('link').filter((a) => !days.includes(a))
    expect(agenda.every((a) => a.getAttribute('href')?.startsWith('/schedule'))).toBe(true)
  })
})
