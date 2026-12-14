import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/render'

const confirmEmailLink = vi.fn()
const verifySignInCode = vi.fn()
vi.mock('@/data/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/data/api')>()),
  confirmEmailLink: (...a: unknown[]) => confirmEmailLink(...a),
  verifySignInCode: (...a: unknown[]) => verifySignInCode(...a),
}))

const { CheckEmail, ConfirmLink } = await import('../CloudGate')

describe('email sign in screens', () => {
  beforeEach(() => {
    confirmEmailLink.mockReset()
    verifySignInCode.mockReset()
  })

  it('signs in from an email link only when the button is pressed', async () => {
    confirmEmailLink.mockResolvedValue(undefined)
    renderWithProviders(<ConfirmLink tokenHash="pkce_abc123" type="email" />)
    expect(confirmEmailLink).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    await waitFor(() => expect(confirmEmailLink).toHaveBeenCalledWith('pkce_abc123', 'email'))
  })

  it('says when a link is used up', async () => {
    confirmEmailLink.mockRejectedValue(new Error('This link has expired or was already used. Ask for a new sign in email.'))
    renderWithProviders(<ConfirmLink tokenHash="pkce_abc123" type="invite" />)
    fireEvent.click(screen.getByRole('button', { name: 'Accept invite' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('already used')
    expect(screen.getByRole('button', { name: 'Send a new link' })).toBeInTheDocument()
  })

  it('signs in with the code from the email', async () => {
    verifySignInCode.mockResolvedValue(undefined)
    renderWithProviders(<CheckEmail email="marcus.bell@onediversified.com" onBack={() => undefined} />)
    fireEvent.change(screen.getByLabelText('Code'), { target: { value: '482 913' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with code' }))
    await waitFor(() => expect(verifySignInCode).toHaveBeenCalledWith('marcus.bell@onediversified.com', '482 913'))
  })
})
