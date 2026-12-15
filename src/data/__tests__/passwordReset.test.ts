import { beforeEach, describe, expect, it, vi } from 'vitest'

const resetPasswordForEmail = vi.fn()
const verifyOtp = vi.fn()
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ auth: { resetPasswordForEmail, verifyOtp } }),
}))
vi.stubEnv('VITE_SUPABASE_URL', 'https://api.example.test')
vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test')

const { sendPasswordSetupLink, verifyPasswordSetupCode, confirmEmailLink, isSettingPassword, markSettingPassword } = await import('../cloud/sync')

describe('set or reset password', () => {
  beforeEach(() => {
    resetPasswordForEmail.mockReset()
    verifyOtp.mockReset()
    markSettingPassword(false)
  })

  it('asks Supabase for a recovery email for the cleaned address', async () => {
    resetPasswordForEmail.mockResolvedValue({ error: null })
    await sendPasswordSetupLink('  Pat.Lee@OneDiversified.com ')
    expect(resetPasswordForEmail).toHaveBeenCalledWith('pat.lee@onediversified.com', { redirectTo: window.location.origin })
  })

  it('answers the same when the address has no account, so nobody can probe who has access', async () => {
    resetPasswordForEmail.mockResolvedValue({ error: { status: 400, message: 'User not found' } })
    await expect(sendPasswordSetupLink('nobody@onediversified.com')).resolves.toBeUndefined()
    resetPasswordForEmail.mockResolvedValue({ error: { status: 403, message: 'User is banned' } })
    await expect(sendPasswordSetupLink('gone@onediversified.com')).resolves.toBeUndefined()
  })

  it('says when there were too many emails or no connection', async () => {
    resetPasswordForEmail.mockResolvedValue({ error: { status: 429, message: 'rate limit' } })
    await expect(sendPasswordSetupLink('pat.lee@onediversified.com')).rejects.toThrow('Too many emails')
    resetPasswordForEmail.mockResolvedValue({ error: { status: 0, message: 'fetch failed' } })
    await expect(sendPasswordSetupLink('pat.lee@onediversified.com')).rejects.toThrow('Could not reach')
    await expect(sendPasswordSetupLink('not an email')).rejects.toThrow('full email')
  })

  it('opens the choose a password screen only after Supabase accepts the code or link', async () => {
    verifyOtp.mockResolvedValue({ error: { status: 403, message: 'User is banned' } })
    await expect(verifyPasswordSetupCode('gone@onediversified.com', '123456')).rejects.toThrow('wrong or has expired')
    await expect(confirmEmailLink('pkce_abc123', 'recovery')).rejects.toThrow('expired or was already used')
    expect(isSettingPassword()).toBe(false)

    verifyOtp.mockResolvedValue({ error: null })
    await verifyPasswordSetupCode('Pat.Lee@onediversified.com', '123 456')
    expect(verifyOtp).toHaveBeenLastCalledWith({ email: 'pat.lee@onediversified.com', token: '123456', type: 'recovery' })
    expect(isSettingPassword()).toBe(true)

    markSettingPassword(false)
    await confirmEmailLink('pkce_abc123', 'recovery')
    expect(verifyOtp).toHaveBeenLastCalledWith({ token_hash: 'pkce_abc123', type: 'recovery' })
    expect(isSettingPassword()).toBe(true)

    markSettingPassword(false)
    await confirmEmailLink('pkce_abc123', 'email')
    expect(isSettingPassword()).toBe(false)
  })
})
