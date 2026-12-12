import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { read } from '@/data/store'
import { renderApp } from '@/test/render'

describe('QR labels', () => {
  it('prints a sheet of labels for rooms and racks', async () => {
    await renderApp('/projects/p-p-1042/labels')
    const sheet = await screen.findByTestId('label-sheet')
    expect(within(sheet).getAllByRole('img').length).toBeGreaterThan(3)
    await userEvent.click(screen.getByRole('button', { name: 'Racks' }))
    expect(within(sheet).getAllByText('AR-1').length).toBe(1)
  })

  it('the scan page shows the room and offers to log an issue there', async () => {
    await renderApp('/projects/p-p-1042')
    const room = read().locations.find((l) => l.projectId === 'p-p-1042')!
    await renderApp(`/scan/room/${room.id}`)
    expect(await screen.findByRole('heading', { name: room.room })).toBeInTheDocument()
    expect(screen.getByText('Gear for this room')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: `Log an issue in ${room.room}` })).toBeInTheDocument()
  })
})
