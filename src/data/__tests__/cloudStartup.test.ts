import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { setEditionForTests } from '@/lib/edition'

// A fake Supabase: profiles answer at once, every other table waits until the test lets it go
let authCallback: ((event: string, session: unknown) => void) | null = null
let releaseTables: () => void = () => undefined
let tablesGate = new Promise<void>((r) => (releaseTables = r))
const fetched: string[] = []
let staff = true

const table = (name: string) => ({
  select: () => ({
    order: () => ({
      limit: async () => ({ data: [], error: null }),
      range: async () => {
        fetched.push(name)
        if (name === 'profiles') return { data: [{ id: 'u1', email: 'pat@onediversified.com', app_role: 'member', data: { name: 'Pat Lee' } }], error: null }
        await tablesGate
        if (name === 'projects') return { data: [{ id: 'p1', data: { id: 'p1', name: 'Arena', number: 'HOWATLAN-0000001' } }], error: null }
        return { data: [], error: null }
      },
    }),
  }),
})

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    auth: {
      onAuthStateChange: (cb: (event: string, session: unknown) => void) => {
        authCallback = cb
        return { data: { subscription: { unsubscribe: () => undefined } } }
      },
    },
    rpc: async () => ({ data: { staff }, error: null }),
    from: table,
  }),
}))
vi.stubEnv('VITE_SUPABASE_URL', 'https://api.example.test')
vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test')

const sync = await import('../cloud/sync')
const store = await import('../store')

const flushTimers = () => new Promise((r) => setTimeout(r, 0))
const waitFor = async (check: () => boolean) => {
  for (let i = 0; i < 50 && !check(); i++) await flushTimers()
  expect(check()).toBe(true)
}

describe('starting the beta on Supabase', () => {
  beforeAll(() => setEditionForTests('beta'))
  afterAll(() => setEditionForTests('demo'))

  it('shows the app as soon as the person is known, and pages wait for the rest', async () => {
    sync.startCloud()
    const session = { user: { id: 'u1', email: 'pat@onediversified.com' } }
    // Supabase reports the same session twice on start
    authCallback?.('INITIAL_SESSION', session)
    authCallback?.('SIGNED_IN', session)
    await waitFor(() => sync.getCloudState().status === 'ready')
    expect(sync.getCloudState().loaded).toBe(false)
    expect(store.read().users.map((u) => u.name)).toEqual(['Pat Lee'])

    // An api call made now waits for the tables instead of answering with empty lists
    let answered = false
    void store.latency().then(() => (answered = true))
    await flushTimers()
    expect(answered).toBe(false)

    releaseTables()
    await waitFor(() => sync.getCloudState().loaded)
    await flushTimers()
    expect(answered).toBe(true)
    expect(store.read().projects.map((p) => p.id)).toEqual(['p1'])
    // Loaded once, not once per auth event
    expect(fetched.filter((t) => t === 'projects')).toHaveLength(1)
    expect(fetched.filter((t) => t === 'profiles')).toHaveLength(1)
  })

  it('gives people outside Diversified the portal only, with an empty store', async () => {
    staff = false
    tablesGate = new Promise<void>((r) => (releaseTables = r))
    authCallback?.('SIGNED_OUT', null)
    await waitFor(() => sync.getCloudState().status === 'signed-out')
    authCallback?.('SIGNED_IN', { user: { id: 'u2', email: 'client@example.com' } })
    await waitFor(() => sync.getCloudState().status === 'ready')
    expect(sync.getCloudState().outside).toBe(true)
    expect(store.read().users).toEqual([])
    expect(store.read().projects).toEqual([])
    // Pages never hang waiting for tables an outsider cannot read
    await expect(store.latency()).resolves.toBeUndefined()
    releaseTables()
  })
})
