import { describe, expect, it } from 'vitest'
import { appLink, digestDate, groupDigest, NOTIFICATIONS_URL, renderDigest, type DigestJob } from '../digest'
import { SAMPLE_DIGEST } from '../samples'

const job = (over: Partial<DigestJob> = {}): DigestJob => ({ ...SAMPLE_DIGEST, ...over })

describe('morning digest email', () => {
  it('says how many are unread and lists each one with its link', () => {
    const e = renderDigest(job())!
    expect(e.subject).toBe('Your morning digest: 5 unread notifications')
    expect(e.to).toBe('jordan.pike@onediversified.com')
    expect(e.html).toContain('Marcus Bell replied to your update')
    expect(e.html).toContain('https://beta.divprojecthub.com/projects/p-1042/tasks/i-0042')
    expect(e.html).toContain('https://beta.divprojecthub.com/schedule?assignment=as-1')
    expect(e.html).toContain('And 1 more in Project Hub.')
    expect(e.html).toContain('/settings/email')
    expect(e.text).toContain('Tuesday, December 15')
    expect(e.text).toContain('"EC says Thursday. I will walk it with them."')
    // Dates on a booking are not quoted like something a person wrote
    expect(e.text).toContain('  Jan 5 to Jan 16')
  })

  it('sends nothing with no notices or a bad address', () => {
    expect(renderDigest(job({ items: [] }))).toBeNull()
    expect(renderDigest(job({ to: 'not an address' }))).toBeNull()
    expect(renderDigest(job({ to: 'a@b.com\r\nBcc: x@y.com' }))).toBeNull()
  })

  it('escapes what people typed', () => {
    const e = renderDigest(job({ total: 1, items: [{ kind: 'mentioned', title: '<b>Eve</b> mentioned you', detail: '<script>x</script>', link: '/home' }] }))!
    expect(e.html).not.toContain('<script>x')
    expect(e.html).toContain('&lt;b&gt;Eve&lt;/b&gt;')
    expect(e.subject).toBe('Your morning digest: 1 unread notification')
  })

  it('only links into the app', () => {
    expect(appLink('/projects/p-1/tasks/i-2')).toBe('https://beta.divprojecthub.com/projects/p-1/tasks/i-2')
    expect(appLink('javascript:alert(1)')).toBe(NOTIFICATIONS_URL)
    expect(appLink('//evil.example.com')).toBe(NOTIFICATIONS_URL)
    expect(appLink('https://evil.example.com')).toBe(NOTIFICATIONS_URL)
  })

  it('groups by project and formats the date', () => {
    expect(groupDigest(SAMPLE_DIGEST.items).map((g) => [g.label, g.items.length])).toEqual([
      ['HOWATLAN-0020648 The Village Phase 2', 2],
      ['HOWATLAN-0020511 Riverside Community Chapel', 2],
    ])
    expect(digestDate('2026-12-15')).toBe('Tuesday, December 15')
  })
})
