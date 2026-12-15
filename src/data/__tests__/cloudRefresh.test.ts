import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { setEditionForTests } from '@/lib/edition'

// A fake Supabase holding rows per table, with the delete log, answering the queries sync.ts makes
type Row = Record<string, unknown>
const tables: Record<string, Row[]> = {}
let deletes: { id: number; table_name: string; row_id: string }[] = []
const asked: { table: string; since?: string }[] = []
let authCallback: ((event: string, session: unknown) => void) | null = null

function query(table: string) {
  let since: string | undefined
  let after: number | undefined
  const q = {
    select: () => q,
    gte: (_col: string, v: string) => ((since = v), q),
    gt: (_col: string, v: number) => ((after = v), q),
    order: () => q,
    limit: async (n: number) => {
      if (table !== 'sync_deletes') return { data: [], error: null }
      const rows = after === undefined ? [...deletes].reverse() : deletes.filter((d) => d.id > after!)
      return { data: rows.slice(0, n), error: null }
    },
    range: async () => {
      asked.push({ table, since })
      const rows = (tables[table] ?? []).filter((r) => !since || String(r.updated_at) >= since)
      return { data: rows, error: null }
    },
  }
  return q
}

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    auth: {
      onAuthStateChange: (cb: (event: string, session: unknown) => void) => {
        authCallback = cb
        return { data: { subscription: { unsubscribe: () => undefined } } }
      },
    },
    rpc: async () => ({ data: { staff: true }, error: null }),
    from: query,
  }),
}))
vi.stubEnv('VITE_SUPABASE_URL', 'https://api.example.test')
vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test')

const sync = await import('../cloud/sync')
const store = await import('../store')

const tick = () => new Promise((r) => setTimeout(r, 0))
const waitFor = async (check: () => boolean) => {
  for (let i = 0; i < 50 && !check(); i++) await tick()
  expect(check()).toBe(true)
}
const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString()
const issue = (id: string, title: string, updated: string) => ({ id, data: { id, projectId: 'p1', seq: 1, title }, created_at: updated, updated_at: updated })

describe('refreshing from Supabase', () => {
  beforeAll(() => setEditionForTests('beta'))
  afterAll(() => setEditionForTests('demo'))

  it('asks only for rows changed since the last load, and drops deleted ones', async () => {
    tables.profiles = [{ id: 'u1', email: 'pat@onediversified.com', app_role: 'member', data: { name: 'Pat Lee' } }]
    tables.projects = [{ id: 'p1', data: { id: 'p1', name: 'Arena' }, updated_at: at(60) }]
    tables.issues = [issue('i1', 'Rack power', at(60)), issue('i2', 'FOH snake', at(60))]
    tables.issue_comments = [{ id: 'c2', data: { id: 'c2', issueId: 'i2', body: 'On order' }, created_at: at(60), updated_at: at(60) }]
    deletes = [{ id: 7, table_name: 'issues', row_id: 'old' }]

    sync.startCloud()
    authCallback?.('SIGNED_IN', { user: { id: 'u1', email: 'pat@onediversified.com' } })
    await waitFor(() => sync.getCloudState().loaded)
    expect(store.read().issues.map((i) => i.title)).toEqual(['Rack power', 'FOH snake'])

    // A teammate renames one task and deletes the other; a new project appears
    tables.issues = [issue('i1', 'Rack power, second circuit', at(0)), issue('i2', 'FOH snake', at(60))]
    tables.projects.push({ id: 'p2', data: { id: 'p2', name: 'Chapel' }, updated_at: at(0) })
    deletes.push({ id: 8, table_name: 'issues', row_id: 'i2' })
    asked.length = 0

    await sync.refreshChanges()
    const db = store.read()
    expect(db.issues.map((i) => i.title)).toEqual(['Rack power, second circuit'])
    expect(db.projects.map((p) => p.id).sort()).toEqual(['p1', 'p2'])
    // The deleted task's updates go with it
    expect(db.comments).toEqual([])
    // Tables were asked for changes since the last load, not in full
    const issuesAsk = asked.find((a) => a.table === 'issues')
    expect(issuesAsk?.since).toBeTruthy()
    expect(asked.filter((a) => a.table !== 'profiles' && a.table !== 'project_directory').every((a) => a.since)).toBe(true)

    // Nothing changed: the next refresh asks again from the newest row it has
    asked.length = 0
    await sync.refreshChanges()
    expect(store.read().issues.map((i) => i.title)).toEqual(['Rack power, second circuit'])
    expect(asked.find((a) => a.table === 'issues')?.since).toBeTruthy()
  })
})
