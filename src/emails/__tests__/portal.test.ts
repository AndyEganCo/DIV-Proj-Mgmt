import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { portalInviteEmail, portalSignInUrl, PORTAL_URL } from '../portal'

const base = {
  inviter: 'Marcus Bell',
  projectLabel: 'HOWATLAN-0020648 The Village Phase 2',
  audience: 'client' as const,
  email: 'owner@example.com',
}

describe('portal invite email', () => {
  it('says who invited whom to what, and links to the hub with no sign in token', () => {
    const e = portalInviteEmail(base)
    expect(e.subject).toBe('Marcus Bell invited you to HOWATLAN-0020648 The Village Phase 2')
    expect(e.html).toContain(PORTAL_URL)
    expect(e.html).toContain('owner@example.com')
    expect(e.text).toContain(`Open the project hub: ${PORTAL_URL}?email=owner%40example.com`)
    expect(portalSignInUrl('a+b@x.com')).toBe(`${PORTAL_URL}?email=a%2Bb%40x.com`)
    expect(e.html).not.toMatch(/token|code=/i)
  })

  it('tells a contractor they see their own work', () => {
    expect(portalInviteEmail({ ...base, audience: 'contractor' }).text).toContain('assigned to your company')
  })

  it('escapes what people typed', () => {
    const e = portalInviteEmail({
      ...base,
      inviter: '<b>Eve</b>',
      note: '<script>x</script>',
    })
    expect(e.html).not.toContain('<script>')
    expect(e.html).not.toContain('<b>Eve</b>')
    expect(e.text).toContain('"<script>x</script>"')
  })

  it('the Edge Function has the same email code (run npm run emails:build)', () => {
    for (const f of ['layout.ts', 'portal.ts']) {
      const src = new TextDecoder().decode(readFileSync(path.resolve(process.cwd(), 'src/emails', f)))
      const copy = new TextDecoder().decode(readFileSync(path.resolve(process.cwd(), 'supabase/functions/portal-access/emails', f)))
      expect(copy, f).toBe(src)
    }
  })
})
