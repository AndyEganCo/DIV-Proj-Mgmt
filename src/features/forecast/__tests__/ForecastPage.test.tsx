import { screen } from '@testing-library/react'
import { renderApp } from '@/test/render'

describe('ForecastPage', () => {
  it('shows capacity by skill and projects by forecast for a director', async () => {
    await renderApp('/forecast', 'u-dana-whitfield')
    expect(await screen.findByText('Free capacity by skill, next 13 weeks')).toBeInTheDocument()
    expect(screen.getByText('Programming')).toBeInTheDocument()
    expect(screen.getByText('Projects by forecast completion')).toBeInTheDocument()
  })

  it('is closed to a PM', async () => {
    await renderApp('/forecast', 'u-marcus-bell')
    expect(await screen.findByText(/for directors and admins/)).toBeInTheDocument()
  })
})
