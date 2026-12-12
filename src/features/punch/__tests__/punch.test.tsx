import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { read } from '@/data/store'
import { renderApp } from '@/test/render'

// Radix Switch and Checkbox measure themselves; jsdom has no ResizeObserver
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

vi.mock('@/lib/images', async (orig) => ({
  ...(await orig<typeof import('@/lib/images')>()),
  downscaleImage: vi.fn(async () => 'data:image/jpeg;base64,' + 'B'.repeat(2000)),
}))

const P = 'p-p-1057'

describe('punch walk', () => {
  it('logs ten items with Enter, carries the room over, and lands on the list with them selected', async () => {
    const user = userEvent.setup()
    await renderApp(`/projects/${P}/punch/walk`, 'u-wes-harlan')
    const title = await screen.findByLabelText('What needs fixing')
    await waitFor(() => expect(title).toHaveFocus())

    const rooms = screen.getByRole('radiogroup', { name: 'Room' })
    await user.click(within(rooms).getByRole('radio', { name: 'Control Booth' }))

    // First item with a photo, the rest with just a title and Enter
    await user.type(title, 'Booth patch bay row D unlabeled')
    await user.upload(screen.getByTestId('photo-camera-input'), new File(['x'], 'IMG_1.jpg', { type: 'image/jpeg' }))
    expect(await screen.findByAltText('Photo for this item')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save and next' }))
    for (let n = 2; n <= 10; n++) await user.type(title, `Walk item ${n}{Enter}`)

    await waitFor(() => expect(screen.getAllByLabelText('Saved')).toHaveLength(10))
    expect(title).toHaveValue('')
    expect(title).toHaveFocus()

    const db = read()
    const logged = db.issues.filter((i) => i.projectId === P && (i.title.startsWith('Walk item') || i.title.startsWith('Booth patch bay row D')))
    expect(logged).toHaveLength(10)
    const booth = db.locations.find((l) => l.projectId === P && l.room === 'Control Booth')!.id
    expect(logged.every((i) => i.locationId === booth && i.tags.includes('punch'))).toBe(true)
    expect(db.attachments.filter((a) => logged.some((i) => i.id === a.issueId))).toHaveLength(1)

    await user.click(screen.getByRole('button', { name: 'Finish' }))
    expect(await screen.findByText(/10 items from your walk are selected/)).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Bulk edit' })).toHaveTextContent('10 selected')
    const pm = db.projects.find((p) => p.id === P)!.pmId
    expect(read().notifications.filter((n) => n.userId === pm && n.title === 'Wes Harlan logged 10 punch items on HOWATLAN-0021157')).toHaveLength(1)
  })

  it('asks for a title before saving', async () => {
    const user = userEvent.setup()
    await renderApp(`/projects/${P}/punch/walk`, 'u-wes-harlan')
    await screen.findByLabelText('What needs fixing')
    await user.click(screen.getByRole('button', { name: 'Save and next' }))
    expect(screen.getByText('Type a short title first')).toBeInTheDocument()
  })
})

describe('punch list review', () => {
  it('groups by room and bulk assigns, notifying the assignee once', async () => {
    const user = userEvent.setup()
    await renderApp(`/projects/${P}/punch?assignee=none`, 'u-marcus-bell')
    expect(await screen.findByRole('region', { name: 'Main Hall · Proscenium Theater' })).toBeInTheDocument()

    await user.click(screen.getByLabelText(/^Select all \d+/))
    const bar = screen.getByRole('region', { name: 'Bulk edit' })
    const count = Number(within(bar).getByText(/selected$/).textContent!.split(' ')[0])
    expect(count).toBeGreaterThan(3)

    const assignee = within(bar).getByLabelText('Assign to') as HTMLSelectElement
    const target = Array.from(assignee.options).find((o) => o.value && o.value !== 'none' && o.value !== 'u-marcus-bell')!.value
    await user.selectOptions(assignee, target)
    await user.selectOptions(within(bar).getByLabelText('Client visible'), 'show')
    await user.click(within(bar).getByRole('button', { name: `Apply to ${count}` }))

    expect(await screen.findByText(`Updated ${count} items`)).toBeInTheDocument()
    const assigned = read().notifications.filter((n) => n.userId === target && n.title === `${count} punch items on HOWATLAN-0021157 assigned to you`)
    expect(assigned).toHaveLength(1)
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Bulk edit' })).not.toBeInTheDocument())
  })

  it('shows the Start punch walk button and tab on a project in install', async () => {
    // The install lead gets Punch list in the main tab strip; PMs find it under More.
    await renderApp('/projects/p-p-1042', 'u-wes-harlan')
    expect(await screen.findByRole('link', { name: /start punch walk/i })).toHaveAttribute('href', '/projects/p-p-1042/punch/walk')
    expect(await screen.findByRole('link', { name: 'Punch list' })).toBeInTheDocument()
  })
})

describe('punch report', () => {
  it('renders open items grouped by room with a client copy toggle', async () => {
    const user = userEvent.setup()
    await renderApp(`/projects/${P}/punch/report`, 'u-marcus-bell')
    expect(await screen.findByRole('heading', { name: 'Punch list' })).toBeInTheDocument()
    const rooms = screen.getAllByRole('region')
    expect(rooms.length).toBeGreaterThan(2)
    expect(screen.queryByText('Program monitor speaker grille dented')).not.toBeInTheDocument()

    await user.click(screen.getByLabelText('Client copy'))
    await waitFor(() => expect(screen.getByText(/Client visible items, open only/)).toBeInTheDocument())
    expect(screen.queryByText('Booth patch bay row C unlabeled')).not.toBeInTheDocument()
    expect(screen.getByText('Touch panel home page shows test button')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Print or save PDF' })).toBeInTheDocument()
  })
})
