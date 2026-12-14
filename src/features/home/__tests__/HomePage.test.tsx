import { screen, within } from '@testing-library/react'
import { setEditionForTests } from '@/lib/edition'
import { projectPagesOn } from '@/features/schedule/parts'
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
    const days = within(calendar).getAllByRole('link', { name: /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday) / })
    expect(days).toHaveLength(21)
    for (const d of days) expect(d.getAttribute('href')).toMatch(/^\/schedule\?sprint=\d{4}-\d{2}-\d{2}&person=u-jordan-pike$/)
    const bars = within(calendar).getAllByRole('link').filter((a) => a.getAttribute('href')?.startsWith('/schedule?assignment='))
    expect(bars.length).toBeGreaterThan(0)
  })

  it('links projects on the beta too, where the project pages are the list and Overview', () => {
    setEditionForTests('beta')
    try {
      expect(projectPagesOn()).toBe(true)
    } finally {
      setEditionForTests('demo')
    }
  })
})
