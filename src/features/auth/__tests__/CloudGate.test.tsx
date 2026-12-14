import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/render'

const confirmEmailLink = vi.fn()
const verifySignInCode = vi.fn()
const signInWithPassword = vi.fn()
const sendSignInLink = vi.fn()
vi.mock('@/data/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/data/api')>()),
  signInWithPassword: (...a: unknown[]) => signInWithPassword(...a),
  sendSignInLink: (...a: unknown[]) => sendSignInLink(...a),
  confirmEmailLink: (...a: unknown[]) => confirmEmailLink(...a),
  verifySignInCode: (...a: unknown[]) => verifySignInCode(...a),
}))

const { CheckEmail, ConfirmLink, SignInForm } = await import('../CloudGate')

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

describe('password sign in', () => {
  beforeEach(() => {
    signInWithPassword.mockReset()
    sendSignInLink.mockReset()
  })

  it('signs in with email and password', async () => {
    signInWithPassword.mockResolvedValue(undefined)
    renderWithProviders(<SignInForm />)
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'andy@onediversified.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Secret-Pass-2026' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    await waitFor(() => expect(signInWithPassword).toHaveBeenCalledWith('andy@onediversified.com', 'Secret-Pass-2026'))
    expect(sendSignInLink).not.toHaveBeenCalled()
  })

  it('shows one answer for a wrong password', async () => {
    signInWithPassword.mockRejectedValue(new Error('That email and password do not match. Ask your admin if you need a password.'))
    renderWithProviders(<SignInForm />)
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'andy@onediversified.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'nope' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('do not match')
  })

  it('still offers an email link', async () => {
    sendSignInLink.mockResolvedValue(undefined)
    renderWithProviders(<SignInForm />)
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'andy@onediversified.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Email me a sign in link instead' }))
    expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeInTheDocument()
    expect(signInWithPassword).not.toHaveBeenCalled()
  })
})

describe('password field', () => {
  it('shows and hides what was typed', async () => {
    const { PasswordInput } = await import('@/components/PasswordInput')
    renderWithProviders(<PasswordInput aria-label="Secret" defaultValue="Rack7-Stage!" />)
    const input = screen.getByLabelText('Secret')
    expect(input).toHaveAttribute('type', 'password')
    fireEvent.click(screen.getByRole('button', { name: 'Show password' }))
    expect(input).toHaveAttribute('type', 'text')
    fireEvent.click(screen.getByRole('button', { name: 'Hide password' }))
    expect(input).toHaveAttribute('type', 'password')
  })
})
