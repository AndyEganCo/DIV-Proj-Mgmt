import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { read } from '@/data/store'
import { renderApp } from '@/test/render'

describe('profile page', () => {
  it('lets a person change their own details but not their title', async () => {
    const user = userEvent.setup()
    await renderApp('/profile', 'u-marcus-bell')
    expect(await screen.findByRole('heading', { name: 'My profile' })).toBeInTheDocument()
    expect(screen.getByLabelText('Title')).toBeDisabled()
    expect(screen.getByLabelText('Email')).toBeDisabled()
    const phone = screen.getByLabelText('Phone')
    await user.clear(phone)
    await user.type(phone, '404 555 0199')
    await user.click(screen.getByRole('button', { name: 'Save profile' }))
    await waitFor(() => expect(read().users.find((u) => u.id === 'u-marcus-bell')!.phone).toBe('404 555 0199'))
  })

  it('lets an admin edit someone else, title included', async () => {
    const user = userEvent.setup()
    await renderApp('/profile/u-marcus-bell', 'u-andy-egan')
    const title = await screen.findByLabelText('Title')
    expect(title).toBeEnabled()
    await user.clear(title)
    await user.type(title, 'Senior Project Manager')
    await user.click(screen.getByRole('button', { name: 'Save profile' }))
    await waitFor(() => expect(read().users.find((u) => u.id === 'u-marcus-bell')!.title).toBe('Senior Project Manager'))
  })

  it('shows someone else read only to a non admin', async () => {
    await renderApp('/profile/u-jordan-pike', 'u-marcus-bell')
    expect(await screen.findByLabelText('Name')).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Save profile' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /photo/ })).not.toBeInTheDocument()
  })
})
