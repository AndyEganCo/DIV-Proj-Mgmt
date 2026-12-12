import type { DemoDatabase } from './types'
import { buildSeed, DB_VERSION } from './seed'

/**
 * Demo data store. The whole database lives in memory and is saved to
 * localStorage, so the app runs with no backend for demos and Vercel previews.
 *
 * Only files in src/data/api may import this module. Pages and components go
 * through the api functions (via TanStack Query hooks) so the store can be
 * swapped for Supabase without touching UI code.
 */

const STORAGE_KEY = 'dph.db'

let db: DemoDatabase | null = null
const listeners = new Set<() => void>()

function load(): DemoDatabase {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null
    if (raw) {
      const parsed = JSON.parse(raw) as DemoDatabase
      if (parsed.version === DB_VERSION) return parsed
    }
  } catch {
    // fall through to a fresh seed
  }
  return buildSeed()
}

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db))
  } catch {
    // storage full or unavailable: keep working in memory
  }
}

/** Read only access. Do not mutate the result; use write(). */
export function read(): DemoDatabase {
  if (!db) db = load()
  return db
}

/** Mutate the database, then persist and notify subscribers. */
export function write<T>(fn: (db: DemoDatabase) => T): T {
  const d = read()
  const result = fn(d)
  persist()
  listeners.forEach((l) => l())
  return result
}

/**
 * Another tab (say, a second persona) wrote to the store: pick up its copy so
 * this tab's bell and lists update live, with no reload.
 */
export function receiveExternalChange(raw: string | null) {
  if (!raw) return
  try {
    const parsed = JSON.parse(raw) as DemoDatabase
    if (parsed.version !== DB_VERSION) return
    db = parsed
    listeners.forEach((l) => l())
  } catch {
    // ignore a partial or foreign write
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY) receiveExternalChange(e.newValue)
  })
}

export function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Throw away all changes and reseed. Used by the demo reset button and tests. */
export function resetDemo() {
  db = buildSeed()
  persist()
  listeners.forEach((l) => l())
}

let idCounter = 0
export function newId(prefix: string) {
  idCounter += 1
  return `${prefix}-${Date.now().toString(36)}${idCounter.toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

/** Simulated network latency so loading states get exercised. 0 in tests. */
export async function latency(ms = import.meta.env.MODE === 'test' ? 0 : 120) {
  if (ms > 0) await new Promise((r) => setTimeout(r, ms))
}
