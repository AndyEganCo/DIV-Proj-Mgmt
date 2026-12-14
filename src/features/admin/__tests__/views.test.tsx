import { selectOption } from '@/test/selectOption'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { resolveViewScope } from '@/data/api'
import { read } from '@/data/store'
import { renderApp } from '@/test/render'

describe('admin views tab', () => {
  it('sets what a role sees and gives one person their own view', async () => {
    const user = userEvent.setup()
    await renderApp('/admin?tab=views', 'u-andy-egan')
    const roles = await screen.findByRole('table', { name: 'Views by role' })
    await selectOption(user, within(roles).getByLabelText('Project managers see'), 'justMe')
    await vi.waitFor(() => expect(resolveViewScope(read(), read().users.find((u) => u.id === 'u-erin-castillo')!).scope).toBe('justMe'))

    await selectOption(user, screen.getByLabelText('Person to give their own view'), 'u-marcus-bell')
    await user.click(screen.getByRole('button', { name: /Add person/ }))
    const people = await screen.findByRole('table', { name: 'People with their own view' })
    expect(within(people).getByText('Marcus Bell')).toBeInTheDocument()
    await selectOption(user, within(people).getByLabelText('Marcus Bell sees'), 'everyone')
    await vi.waitFor(() => expect(resolveViewScope(read(), read().users.find((u) => u.id === 'u-marcus-bell')!)).toMatchObject({ scope: 'everyone', source: 'person' }))
  })
})
