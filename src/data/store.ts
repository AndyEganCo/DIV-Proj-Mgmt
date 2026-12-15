import type { DemoDatabase } from './types'
import { isBeta } from '@/lib/edition'
import { buildBetaSeed, buildSeed, DB_VERSION, emptyDatabase } from './seed'

/**
 * Demo data store. The whole database lives in memory and is saved to
 * localStorage, so the app runs with no backend for demos and Vercel previews.
 *
 * Only files in src/data/api may import this module. Pages and components go
 * through the api functions (via TanStack Query hooks) so the store can be
 * swapped for Supabase without touching UI code.
 */

// The beta keeps its own copy, so demo data never mixes into it
const STORAGE_KEY = isBeta() ? 'dph.beta.db' : 'dph.db'

/** A fresh database: demo data in the demo, an empty start on the beta. */
const fresh = () => (isBeta() ? buildBetaSeed() : buildSeed())

let db: DemoDatabase | null = null
const listeners = new Set<() => void>()

function load(): DemoDatabase {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null
    if (raw) {
      const parsed = JSON.parse(raw) as DemoDatabase
      if (parsed.version === DB_VERSION) return parsed
      // The beta never throws away what people entered: a newer build adds its new tables
      if (isBeta()) return upgradeBeta(parsed)
    }
  } catch {
    // fall through to a fresh seed
  }
  return fresh()
}

/** Keeps every row from an older beta database and adds any table this build introduced. */
export function upgradeBeta(old: DemoDatabase): DemoDatabase {
  return { ...emptyDatabase(), ...old, version: DB_VERSION }
}

/**
 * Where the data lives. `local`: this browser (demo and offline beta). `cloud`: Supabase, with
 * the in memory copy as a cache. In cloud mode nothing is written to localStorage, so real
 * project data never stays behind on a shared or lost device.
 */
let mode: 'local' | 'cloud' = 'local'
const writeHooks = new Set<() => void>()

/** Switch to cloud mode: start from an empty database until hydrate() fills it. */
export function switchToCloudStore() {
  mode = 'cloud'
  markStoreLoading()
  db = emptyDatabase()
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // nothing stored
  }
}

/** Replace the whole in memory database, for example with what the server returned. */
export function hydrate(next: DemoDatabase) {
  db = next
  listeners.forEach((l) => l())
}

/** Runs after every write, so the cloud sync can push the change. */
export function onWrite(hook: () => void) {
  writeHooks.add(hook)
  return () => writeHooks.delete(hook)
}

function persist() {
  if (mode === 'cloud') return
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
  writeHooks.forEach((h) => h())
  return result
}

/**
 * Another tab (say, a second persona) wrote to the store: pick up its copy so
 * this tab's bell and lists update live, with no reload.
 */
export function receiveExternalChange(raw: string | null) {
  if (!raw || mode === 'cloud') return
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
  db = fresh()
  persist()
  listeners.forEach((l) => l())
}

let idCounter = 0
export function newId(prefix: string) {
  idCounter += 1
  return `${prefix}-${Date.now().toString(36)}${idCounter.toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

/**
 * Cloud mode: the store fills in the background while pages already show. Until it has loaded,
 * every api call waits here, so screens show their loading placeholders instead of empty lists.
 */
let ready: Promise<void> = Promise.resolve()
let resolveReady: (() => void) | null = null
export function markStoreLoading() {
  if (resolveReady) return
  ready = new Promise((resolve) => {
    resolveReady = resolve
  })
}
export function markStoreLoaded() {
  resolveReady?.()
  resolveReady = null
}
/** Resolves once the cloud store has loaded (at once in the demo and in tests). */
export const storeReady = () => ready

/**
 * Simulated network latency so loading states get exercised in the demo. 0 in tests. In cloud
 * mode there is no fake delay: calls only wait for the store's first load.
 */
export async function latency(ms = import.meta.env.MODE === 'test' ? 0 : 120) {
  if (mode === 'cloud') return ready
  if (ms > 0) await new Promise((r) => setTimeout(r, ms))
}
