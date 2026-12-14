import { describe, expect, it } from 'vitest'
import { readConfirmLink } from '@/data/api'

describe('readConfirmLink', () => {
  it('reads links from our email templates', () => {
    expect(readConfirmLink('https://beta.divprojmgmt.com/auth/confirm?token_hash=pkce_3f9a1c&type=email')).toEqual({ tokenHash: 'pkce_3f9a1c', type: 'email' })
    expect(readConfirmLink('https://beta.divprojmgmt.com/auth/confirm?token_hash=abcdef123&type=invite')?.type).toBe('invite')
  })

  it('ignores other pages, unknown types and odd hashes', () => {
    expect(readConfirmLink('https://beta.divprojmgmt.com/projects?token_hash=abcdef&type=email')).toBeNull()
    expect(readConfirmLink('https://beta.divprojmgmt.com/auth/confirm?token_hash=abcdef&type=recovery')).toBeNull()
    expect(readConfirmLink('https://beta.divprojmgmt.com/auth/confirm?token_hash=<x>&type=email')).toBeNull()
    expect(readConfirmLink('https://beta.divprojmgmt.com/auth/confirm?type=email')).toBeNull()
  })
})
