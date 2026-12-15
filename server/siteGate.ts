// Site wide password gate, run by Vercel Routing Middleware (see /middleware.ts).
// The password lives only in the SITE_PASSWORD env var on the server. The browser gets an
// HttpOnly cookie holding an HMAC derived from it, so changing the password signs everyone out.

export const GATE_COOKIE = 'div_site_gate'
export const GATE_LOGIN_PATH = '/__gate'
export const GATE_LOGOUT_PATH = '/__gate/logout'
const COOKIE_MAX_AGE = 60 * 60 * 24 * 30 // 30 days
const TOKEN_MESSAGE = 'div-site-gate-v1'

// Served without the cookie so the sign in page can show the logo and favicon.
const PUBLIC_PATHS = new Set(['/favicon.ico', '/favicon.png', '/brand/diversified-circle-d.png'])

// Hosts that skip the gate. The beta runs open until real sign in ships (Andy, Dec 14), and
// sign in will then be its lock. Exact host match only, so the demo and preview URLs stay gated.
export const OPEN_HOSTS = new Set(['beta.divprojecthub.com'])

// Old beta addresses (Dec 15 move to divprojecthub.com). Vercel serves them from the beta branch
// so this code runs there: a domain redirect in Vercel would also redirect /sw.js, the browser
// refuses a redirected service worker update, and people who opened the old address keep its
// cached app forever. Here /sw.js gets the kill switch (clears the cache, unregisters, reloads)
// and every other path goes to the same path on the new address.
export const MOVED_HOSTS: Record<string, string> = {
  'beta.divprojmgmt.com': 'beta.divprojecthub.com',
  'www.beta.divprojmgmt.com': 'beta.divprojecthub.com',
  'www.beta.divprojecthub.com': 'beta.divprojecthub.com',
}

/** What the middleware should do with a request. `null` means let it through. */
export async function handleGate(request: Request, password: string | undefined): Promise<Response | null> {
  const url = new URL(request.url)
  const path = url.pathname
  const host = url.hostname.toLowerCase()

  const movedTo = Object.hasOwn(MOVED_HOSTS, host) ? MOVED_HOSTS[host] : undefined
  if (movedTo) {
    if (path === '/sw.js') return killSwitchResponse()
    return new Response(null, { status: 308, headers: { Location: `https://${movedTo}${path}${url.search}`, 'Cache-Control': 'no-store' } })
  }

  if (OPEN_HOSTS.has(url.hostname.toLowerCase())) return null
  if (PUBLIC_PATHS.has(path) || path.startsWith('/_vercel/')) return null

  if (!password) return htmlResponse(gatePage({ error: 'This site is locked and has no password set yet.', next: '/' }), 503)

  const expected = await gateToken(password)

  if (path === GATE_LOGOUT_PATH) {
    return new Response(null, { status: 303, headers: { Location: '/', 'Set-Cookie': clearCookie(), 'Cache-Control': 'no-store' } })
  }

  if (path === GATE_LOGIN_PATH && request.method === 'POST') {
    const form = await request.formData().catch(() => null)
    const submitted = String(form?.get('password') ?? '')
    const next = safeNext(String(form?.get('next') ?? '/'))
    if (submitted && timingSafeEqual(await gateToken(submitted), expected)) {
      return new Response(null, { status: 303, headers: { Location: next, 'Set-Cookie': sessionCookie(expected), 'Cache-Control': 'no-store' } })
    }
    return htmlResponse(gatePage({ error: 'That password is not right. Try again.', next }), 401)
  }

  const cookie = readCookie(request.headers.get('cookie'), GATE_COOKIE)
  if (cookie && timingSafeEqual(cookie, expected)) {
    if (path === GATE_LOGIN_PATH) return new Response(null, { status: 303, headers: { Location: '/' } })
    return null
  }

  // Browsers that installed the app before the gate keep serving the cached shell from the
  // service worker. Their next update check fetches /sw.js, so hand them one that removes itself.
  if (path === '/sw.js') return killSwitchResponse()

  const next = path === GATE_LOGIN_PATH ? '/' : safeNext(path + url.search)
  return htmlResponse(gatePage({ next }), 401)
}

function killSwitchResponse(): Response {
  return new Response(KILL_SWITCH_SW, {
    status: 200,
    headers: { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}

export async function gateToken(password: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(TOKEN_MESSAGE))
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('')
}

export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

export function readCookie(header: string | null, name: string): string | null {
  if (!header) return null
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=')
    if (k === name) return decodeURIComponent(v.join('='))
  }
  return null
}

/** Only same site paths, so the form cannot bounce people to another domain. */
export function safeNext(value: string): string {
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\') || value.startsWith(GATE_LOGIN_PATH)) return '/'
  return value
}

function sessionCookie(token: string) {
  return `${GATE_COOKIE}=${token}; Path=/; Max-Age=${COOKIE_MAX_AGE}; HttpOnly; Secure; SameSite=Lax`
}

function clearCookie() {
  return `${GATE_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`
}

function htmlResponse(html: string, status: number) {
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
      'X-Frame-Options': 'DENY',
    },
  })
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)
}

const KILL_SWITCH_SW = `self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.map((k) => caches.delete(k)))
    await self.registration.unregister()
    const clients = await self.clients.matchAll({ type: 'window' })
    for (const client of clients) client.navigate(client.url)
  })())
})
`

export function gatePage({ error, next }: { error?: string; next: string }): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="theme-color" content="#141A55">
<title>Diversified Project Hub</title>
<link rel="icon" href="/favicon.png" type="image/png">
<style>
  :root { color-scheme: light dark; --bg:#F5F6FB; --card:#FFFFFF; --text:#141A55; --muted:#5B6180; --border:#D8DEF8; --input:#FFFFFF; --link:#0762C8; }
  @media (prefers-color-scheme: dark) { :root { --bg:#0F1230; --card:#141A55; --text:#FFFFFF; --muted:#B4BADB; --border:#2A3170; --input:#0F1230; --link:#00ABFA; } }
  * { box-sizing: border-box; }
  body { margin:0; min-height:100vh; display:flex; align-items:center; justify-content:center; padding:24px 16px;
    background:var(--bg); color:var(--text); font-family: Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  main { width:100%; max-width:380px; background:var(--card); border:1px solid var(--border); border-radius:10px; padding:28px 24px; }
  .brand { display:flex; align-items:center; gap:10px; margin-bottom:20px; }
  .brand img { width:32px; height:32px; }
  .brand span { font-family: Montserrat, ui-sans-serif, system-ui, sans-serif; font-weight:600; font-size:18px; letter-spacing:-0.01em; }
  h1 { font-family: Montserrat, ui-sans-serif, system-ui, sans-serif; font-size:20px; margin:0 0 6px; }
  p { margin:0 0 20px; color:var(--muted); font-size:14px; line-height:1.45; }
  label { display:block; font-size:13px; font-weight:500; margin-bottom:6px; }
  input { width:100%; height:40px; padding:0 12px; font-size:16px; color:var(--text); background:var(--input);
    border:1px solid var(--border); border-radius:8px; outline:none; }
  input:focus { border-color:#00ABFA; box-shadow:0 0 0 3px rgba(0,171,250,0.25); }
  button { margin-top:16px; width:100%; height:40px; border:0; border-radius:9999px; color:#FFFFFF; font-size:14px; font-weight:600;
    background:linear-gradient(90deg,#00ABFA,#0046D0); cursor:pointer; }
  button:focus-visible { outline:2px solid #00ABFA; outline-offset:2px; }
  .error { margin:0 0 14px; padding:8px 10px; border-radius:8px; font-size:13px; color:#E4002B; border:1px solid rgba(228,0,43,0.35); background:rgba(228,0,43,0.06); }
</style>
</head>
<body>
<main>
  <div class="brand"><img src="/brand/diversified-circle-d.png" alt=""><span>diversified</span></div>
  <h1>Project Hub</h1>
  <p>This preview is private. Enter the password to continue.</p>
  ${error ? `<div class="error" role="alert">${escapeHtml(error)}</div>` : ''}
  <form method="post" action="${GATE_LOGIN_PATH}">
    <input type="hidden" name="next" value="${escapeHtml(next)}">
    <label for="password">Password</label>
    <input id="password" name="password" type="password" autocomplete="current-password" required autofocus>
    <button type="submit">Continue</button>
  </form>
</main>
</body>
</html>`
}
