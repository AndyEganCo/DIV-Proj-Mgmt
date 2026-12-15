import { describe, expect, it } from 'vitest'
import { readConfirmLink } from '@/data/api'

describe('readConfirmLink', () => {
  it('reads links from our email templates', () => {
    expect(readConfirmLink('https://beta.divprojecthub.com/auth/confirm?token_hash=pkce_3f9a1c&type=email')).toEqual({ tokenHash: 'pkce_3f9a1c', type: 'email' })
    expect(readConfirmLink('https://beta.divprojecthub.com/auth/confirm?token_hash=abcdef123&type=invite')?.type).toBe('invite')
    expect(readConfirmLink('https://beta.divprojecthub.com/auth/confirm?token_hash=abcdef123&type=recovery')?.type).toBe('recovery')
  })

  it('ignores other pages, unknown types and odd hashes', () => {
    expect(readConfirmLink('https://beta.divprojecthub.com/projects?token_hash=abcdef&type=email')).toBeNull()
    expect(readConfirmLink('https://beta.divprojecthub.com/auth/confirm?token_hash=abcdef&type=signup')).toBeNull()
    expect(readConfirmLink('https://beta.divprojecthub.com/auth/confirm?token_hash=<x>&type=email')).toBeNull()
    expect(readConfirmLink('https://beta.divprojecthub.com/auth/confirm?type=email')).toBeNull()
  })
})
