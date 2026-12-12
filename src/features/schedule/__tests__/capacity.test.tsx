import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { read } from '@/data/store'
import { renderApp } from '@/test/render'

describe('capacity page', () => {
  it('shows the heat map by sprint with load bands', async () => {
    await renderApp('/schedule/capacity', 'u-dana-whitfield')
    const map = await screen.findByRole('region', { name: 'Capacity heat map' })
    const scheduled = new Set(read().assignments.map((a) => a.userId))
    expect(within(map).getAllByTestId('heat-row')).toHaveLength(scheduled.size)
    expect(within(map).getAllByRole('columnheader', { name: /^Sprint \d+/ })).toHaveLength(8)
    const tones = within(map).getAllByTestId('heat-cell').map((c) => c.dataset.tone)
    expect(tones).toContain('over')
    expect(tones).toContain('light')
    expect(screen.getByRole('link', { name: 'Capacity' })).toHaveAttribute('aria-current', 'page')
  })

  it('filters the heat map by region', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule/capacity')
    await screen.findByRole('region', { name: 'Capacity heat map' })
    await user.selectOptions(screen.getByLabelText('Region'), 'GCC India')
    await waitFor(() => expect(screen.getAllByTestId('heat-row')).toHaveLength(6))
  })

  it('finds who is free for a skill', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule/capacity')
    const finder = await screen.findByRole('region', { name: 'Find who is free' })
    await user.selectOptions(within(finder).getByLabelText('Skill'), 'Redlines')
    await user.click(within(finder).getByRole('switch', { name: 'Show fully booked people' }))
    await waitFor(() => {
      const names = within(finder).queryAllByTestId('free-person').map((li) => li.textContent ?? '')
      expect(names).toHaveLength(read().users.filter((u) => u.skills.includes('Redlines') && read().assignments.some((a) => a.userId === u.id)).length)
      const cad = read().users.filter((u) => u.skills.includes('Redlines')).map((u) => u.name)
      expect(names.every((n) => cad.some((c) => n.includes(c)))).toBe(true)
    })
    expect(within(finder).getByText(/of \d+ Redlines people have room/)).toBeInTheDocument()
  })
})
