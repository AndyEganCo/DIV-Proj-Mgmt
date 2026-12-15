import { describe, expect, it } from 'vitest'
import { GATE_COOKIE, gateToken, handleGate, readCookie, safeNext } from './siteGate.ts'

const PW = 'test-password'
const base = 'https://example.com'

async function signedInCookie() {
  return `${GATE_COOKIE}=${await gateToken(PW)}`
}

describe('site gate', () => {
  it('shows the password page for any path without a cookie', async () => {
    for (const path of ['/', '/projects/p-1042', '/assets/index.js', '/index.html']) {
      const res = await handleGate(new Request(base + path), PW)
      expect(res?.status).toBe(401)
      const html = await res!.text()
      expect(html).toContain('name="password"')
      expect(html).not.toContain(PW)
    }
  })

  it('lets the beta host through without a cookie, and only that exact host', async () => {
    expect(await handleGate(new Request('https://beta.divprojecthub.com/tracker'), PW)).toBeNull()
    expect(await handleGate(new Request('https://beta.divprojecthub.com/'), undefined)).toBeNull()
    for (const host of ['divprojmgmt.com', 'divprojecthub.com', 'beta.divprojmgmt.com.evil.test', 'div-proj-mgmt.vercel.app', 'beta.divprojecthub.com.evil.test', 'xbeta.divprojecthub.com']) {
      expect((await handleGate(new Request(`https://${host}/tracker`), PW))?.status).toBe(401)
    }
  })

  it('sends old beta addresses to the same path on the new one', async () => {
    for (const host of ['beta.divprojmgmt.com', 'www.beta.divprojmgmt.com', 'WWW.beta.divprojecthub.com']) {
      const res = await handleGate(new Request(`https://${host}/projects/HOWATLAN-0020648/tasks/i-7?tab=updates`), PW)
      expect(res?.status).toBe(308)
      expect(res?.headers.get('Location')).toBe('https://beta.divprojecthub.com/projects/HOWATLAN-0020648/tasks/i-7?tab=updates')
    }
  })

  it('hands browsers on an old beta address a service worker that removes itself', async () => {
    const res = await handleGate(new Request('https://beta.divprojmgmt.com/sw.js'), PW)
    expect(res?.status).toBe(200)
    expect(res?.headers.get('Content-Type')).toContain('javascript')
    expect(await res!.text()).toContain('unregister()')
  })

  it('does not treat lookalike hosts as moved', async () => {
    for (const host of ['beta.divprojmgmt.com.evil.test', 'xbeta.divprojmgmt.com', 'constructor', '__proto__']) {
      const res = await handleGate(new Request(`https://${host}/x`), PW).catch(() => null)
      expect(res?.status ?? 401).not.toBe(308)
    }
  })

  it('lets requests through with a valid cookie', async () => {
    const res = await handleGate(new Request(base + '/projects', { headers: { cookie: await signedInCookie() } }), PW)
    expect(res).toBeNull()
  })

  it('rejects a cookie made from a different password', async () => {
    const res = await handleGate(new Request(base + '/', { headers: { cookie: `${GATE_COOKIE}=${await gateToken('old')}` } }), PW)
    expect(res?.status).toBe(401)
  })

  it('sets the cookie and redirects on the right password', async () => {
    const body = new URLSearchParams({ password: PW, next: '/schedule?week=2' })
    const res = await handleGate(new Request(base + '/__gate', { method: 'POST', body }), PW)
    expect(res?.status).toBe(303)
    expect(res?.headers.get('location')).toBe('/schedule?week=2')
    const cookie = res?.headers.get('set-cookie') ?? ''
    expect(cookie).toContain('HttpOnly')
    expect(cookie).toContain('Secure')
    expect(cookie).not.toContain(PW)
    expect(readCookie(cookie.split(';')[0], GATE_COOKIE)).toBe(await gateToken(PW))
  })

  it('shows an error on the wrong password', async () => {
    const body = new URLSearchParams({ password: 'nope', next: '/' })
    const res = await handleGate(new Request(base + '/__gate', { method: 'POST', body }), PW)
    expect(res?.status).toBe(401)
    expect(res?.headers.get('set-cookie')).toBeNull()
    expect(await res!.text()).toContain('not right')
  })

  it('stays locked when no password is configured', async () => {
    const res = await handleGate(new Request(base + '/'), undefined)
    expect(res?.status).toBe(503)
  })

  it('serves a self removing service worker to signed out browsers', async () => {
    const res = await handleGate(new Request(base + '/sw.js'), PW)
    expect(res?.status).toBe(200)
    expect(await res!.text()).toContain('unregister')
  })

  it('leaves the logo and favicon public', async () => {
    expect(await handleGate(new Request(base + '/favicon.png'), PW)).toBeNull()
    expect(await handleGate(new Request(base + '/brand/diversified-circle-d.png'), PW)).toBeNull()
  })

  it('signs out', async () => {
    const res = await handleGate(new Request(base + '/__gate/logout', { headers: { cookie: await signedInCookie() } }), PW)
    expect(res?.status).toBe(303)
    expect(res?.headers.get('set-cookie')).toContain('Max-Age=0')
  })

  it('only redirects to same site paths', () => {
    expect(safeNext('/issues')).toBe('/issues')
    expect(safeNext('//evil.com')).toBe('/')
    expect(safeNext('https://evil.com')).toBe('/')
    expect(safeNext('/\\evil.com')).toBe('/')
  })
})
