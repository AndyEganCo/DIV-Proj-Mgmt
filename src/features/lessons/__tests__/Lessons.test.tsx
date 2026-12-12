import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderApp } from '@/test/render'

describe('Lessons', () => {
  it('shows the library, filters by search, and lists templates', async () => {
    await renderApp('/lessons')
    expect(await screen.findByText('Stage racks off site and drop them in finished')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Search lessons'), 'multicast')
    expect(await screen.findByText('Get owner IT sign off on multicast before rough in')).toBeInTheDocument()
    expect(screen.queryByText('Stage racks off site and drop them in finished')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('tab', { name: 'Project templates' }))
    expect(await screen.findByText('Mid size worship center')).toBeInTheDocument()
  })

  it('shows lessons that fit the project', async () => {
    await renderApp('/projects/p-p-1042/lessons')
    expect(await screen.findByText('Worth knowing for this job')).toBeInTheDocument()
    expect(screen.getByText('Choir mic approach needs a stage plot at DI')).toBeInTheDocument()
  })
})
