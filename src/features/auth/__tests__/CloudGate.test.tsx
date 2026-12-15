import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/render'

const confirmEmailLink = vi.fn()
const verifySignInCode = vi.fn()
const signInWithPassword = vi.fn()
const sendSignInLink = vi.fn()
const sendPasswordSetupLink = vi.fn()
const verifyPasswordSetupCode = vi.fn()
const changeMyPassword = vi.fn()
vi.mock('@/data/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/data/api')>()),
  sendPasswordSetupLink: (...a: unknown[]) => sendPasswordSetupLink(...a),
  verifyPasswordSetupCode: (...a: unknown[]) => verifyPasswordSetupCode(...a),
  changeMyPassword: (...a: unknown[]) => changeMyPassword(...a),
  signInWithPassword: (...a: unknown[]) => signInWithPassword(...a),
  sendSignInLink: (...a: unknown[]) => sendSignInLink(...a),
  confirmEmailLink: (...a: unknown[]) => confirmEmailLink(...a),
  verifySignInCode: (...a: unknown[]) => verifySignInCode(...a),
}))

const { CheckEmail, ConfirmLink, emailFromLink, PortalSignIn, portalPath, SetNewPassword, SignInForm } = await import('../CloudGate')
const { isSettingPassword, markSettingPassword } = await import('@/data/api')

describe('client and contractor sign in', () => {
  it('opens from the invite link with the address filled in and asks for a code, not a password', async () => {
    sendSignInLink.mockResolvedValue(undefined)
    expect(portalPath('/portal')).toBe(true)
    expect(portalPath('/portal/projects/p-1')).toBe(true)
    expect(portalPath('/portals')).toBe(false)
    expect(emailFromLink('?email=Owner%40Example.com')).toBe('owner@example.com')
    expect(emailFromLink('?email=not-an-email')).toBe('')
    renderWithProviders(<PortalSignIn initialEmail="owner@example.com" />)
    expect(screen.getByLabelText('Email')).toHaveValue('owner@example.com')
    expect(screen.queryByLabelText('Password')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Email me a code' }))
    await waitFor(() => expect(sendSignInLink).toHaveBeenCalledWith('owner@example.com'))
    expect(await screen.findByLabelText('Code')).toBeInTheDocument()
  })

  it('lets Diversified staff switch to the password sign in', () => {
    renderWithProviders(<PortalSignIn />)
    fireEvent.click(screen.getByRole('button', { name: 'Diversified staff sign in' }))
    expect(screen.getByLabelText('Password')).toBeInTheDocument()
  })
})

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
    fireEvent.click(screen.getByRole('button', { name: 'Email me a sign in code instead' }))
    expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeInTheDocument()
    expect(signInWithPassword).not.toHaveBeenCalled()
  })
})

describe('set or reset password', () => {
  beforeEach(() => {
    sendPasswordSetupLink.mockReset()
    verifyPasswordSetupCode.mockReset()
    changeMyPassword.mockReset()
  })

  it('emails a set password link from the sign in page, with the same answer for any address', async () => {
    sendPasswordSetupLink.mockResolvedValue(undefined)
    renderWithProviders(<SignInForm />)
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'New.Person@onediversified.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Set or reset password' }))
    expect(screen.getByRole('heading', { name: 'Set or reset your password' })).toBeInTheDocument()
    expect(screen.getByLabelText('Email')).toHaveValue('New.Person@onediversified.com')
    fireEvent.click(screen.getByRole('button', { name: 'Email me a link' }))
    await waitFor(() => expect(sendPasswordSetupLink).toHaveBeenCalledWith('New.Person@onediversified.com'))
    expect(await screen.findByText(/If new.person@onediversified.com has access/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Code'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue with code' }))
    await waitFor(() => expect(verifyPasswordSetupCode).toHaveBeenCalledWith('new.person@onediversified.com', '123456'))
  })

  it('continues from the email link only when the button is pressed', async () => {
    confirmEmailLink.mockReset()
    confirmEmailLink.mockResolvedValue(undefined)
    renderWithProviders(<ConfirmLink tokenHash="pkce_abc123" type="recovery" />)
    expect(confirmEmailLink).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await waitFor(() => expect(confirmEmailLink).toHaveBeenCalledWith('pkce_abc123', 'recovery'))
  })

  it('checks the new password before saving, then opens the app', async () => {
    changeMyPassword.mockResolvedValue(undefined)
    markSettingPassword(true)
    renderWithProviders(<SetNewPassword email="new.person@onediversified.com" />)
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'short' } })
    fireEvent.change(screen.getByLabelText('Type it again'), { target: { value: 'short' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save password' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('at least 12')
    expect(changeMyPassword).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'Rack7-Stage!Lift' } })
    fireEvent.change(screen.getByLabelText('Type it again'), { target: { value: 'Rack7-Stage!Lift' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save password' }))
    await waitFor(() => expect(changeMyPassword).toHaveBeenCalledWith('Rack7-Stage!Lift'))
    await waitFor(() => expect(isSettingPassword()).toBe(false))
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
