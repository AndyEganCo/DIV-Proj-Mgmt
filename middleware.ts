import { next } from '@vercel/functions'
import { handleGate } from './server/siteGate.ts'

// Vercel Routing Middleware: every request passes the password gate before any file or route is served.
export default async function middleware(request: Request) {
  const blocked = await handleGate(request, process.env.SITE_PASSWORD)
  return blocked ?? next()
}
