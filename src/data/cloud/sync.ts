import { passwordProblem } from '@/lib/password'
import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js'
import { isBeta } from '@/lib/edition'
import { emptyDatabase } from '../seed'
import { hydrate, markStoreLoaded, markStoreLoading, onWrite, read, switchToCloudStore } from '../store'
import type { DemoDatabase, User } from '../types'
import { sprintsAround } from '../api/scheduleMath'
import { todayISO } from '@/lib/dates'
import { NORMALIZED_TABLES, normalizeRow } from './normalize'
import { CLOUD_TABLES, cloudTableOn, diff, snapshotOf, type CloudRow, type Snapshot } from './tables'
import { featureOn } from '@/app/features'
import { announceSaved, configureLive, LIVE_TABLES, type LiveTable } from './live'
import { CHECKLIST_TEMPLATES } from '../seed/checklists'

/**
 * Supabase for the beta. Only the URL and the publishable (anon) key reach the browser:
 * they identify the project, and row level security on the server decides what each signed
 * in person can read or change. Never put a service role or secret key here.
 */
const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

/** True on the beta when Supabase is configured. The demo and tests never use it. */
export const cloudConfigured = () => isBeta() && !!url && !!key

let client: SupabaseClient | null = null
export function supabase(): SupabaseClient {
  if (!client) {
    if (!url || !key) throw new Error('Supabase is not configured')
    client = createClient(url, key, { auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } })
  }
  return client
}

// ---------------------------------------------------------------- state the UI follows

export type CloudStatus = 'starting' | 'signed-out' | 'loading' | 'ready' | 'error'
interface CloudState {
  status: CloudStatus
  userId: string | null
  email: string | null
  /** A save the server refused, shown once */
  error: string | null
  /**
   * Signed in from outside Diversified (a client or contractor). They get only the portal, which
   * reads through database functions; the staff app and its store never load.
   */
  outside: boolean
  /**
   * Everything has loaded. The app shows as soon as the person is known (status ready); pages
   * then wait for this (see storeReady) and show their loading placeholders meanwhile.
   */
  loaded: boolean
}
let state: CloudState = { status: 'starting', userId: null, email: null, error: null, outside: false, loaded: false }
const listeners = new Set<() => void>()
const set = (next: Partial<CloudState>) => {
  state = { ...state, ...next }
  listeners.forEach((l) => l())
}
export const getCloudState = () => state
export function subscribeCloud(l: () => void) {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

// ---------------------------------------------------------------- loading

const PAGE = 1000

async function fetchAll(table: string, columns: string, changedSince?: string): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = []
  for (let from = 0; ; from += PAGE) {
    let q = supabase().from(table).select(columns)
    if (changedSince) q = q.gte('updated_at', changedSince)
    const { data, error } = await q.order('id').range(from, from + PAGE - 1)
    if (error) throw error
    out.push(...(data as unknown as Record<string, unknown>[]))
    if (!data || data.length < PAGE) return out
  }
}

/** A person as the app sees them, from their profile row. */
export function profileToUser(row: { id: string; email: string; app_role: string; data: Record<string, unknown> }): User {
  return {
    name: row.email,
    title: '',
    region: 'Faith & Performance',
    orgId: 'org-div',
    holidaySet: 'US',
    skills: [],
    avatarColor: '#141A55',
    ...(row.data as Partial<User>),
    id: row.id,
    email: row.email,
    appRole: row.app_role === 'admin' ? 'admin' : 'member',
  }
}

const PROFILE_COLUMNS = 'id, email, app_role, data'

/** Everyone the app shows, from their profile rows. Row level security decides who that is. */
async function loadPeople(): Promise<User[]> {
  const profiles = await fetchAll('profiles', PROFILE_COLUMNS)
  return profiles.map((p) => profileToUser(p as never))
}

/** The tables the store keeps, in this build. */
const syncedTables = () => CLOUD_TABLES.filter((t) => !t.updateOnly && cloudTableOn(t))
const columnsOf = (table: string) => (NORMALIZED_TABLES.has(table) ? 'id, data, created_at, updated_at' : 'id, data, updated_at')
const directoryEntry = (r: Record<string, unknown>) => ({ id: String(r.id), number: String(r.number), name: String(r.name), clientName: (r.client_name as string | null) ?? null })

/**
 * Where the last load got to, so a refresh asks only for what changed since: the newest
 * updated_at the store holds, and the last entry of the delete log (public.sync_deletes) it has
 * seen. null when the server has no delete log yet: refreshes then load everything.
 */
let syncedAt: string | null = null
let deleteCursor: number | null = null
let fullLoadAt = 0
/** A full load at least this often, which also catches rows that became hidden from this person. */
const FULL_EVERY_MS = 30 * 60_000
/** Rows saved in a transaction that started earlier can show up late: ask again for a margin. */
const CHANGE_MARGIN_MS = 2 * 60_000

const newest = (a: string | null, b: unknown) => (typeof b === 'string' && (!a || b > a) ? b : a)

async function lastDelete(): Promise<number | null> {
  const { data, error } = await supabase().from('sync_deletes').select('id').order('id', { ascending: false }).limit(1)
  if (error) return null
  return Number((data as { id: number }[])[0]?.id ?? 0)
}

/**
 * Every other table this person may see, fetched in parallel. Resolves to a function that fills
 * them into a database, so the caller decides when the screen changes.
 */
async function loadTables(): Promise<(db: DemoDatabase) => void> {
  const [cursor, directory, ...tables] = await Promise.all([
    lastDelete(),
    fetchAll('project_directory', 'id, number, name, client_name'),
    ...syncedTables().map(async (t) => ({ t, rows: await fetchAll(t.table, columnsOf(t.table)) })),
  ])
  return (db) => {
    db.projectDirectory = directory.map(directoryEntry)
    let at: string | null = null
    for (const { t, rows } of tables) {
      ;(db[t.key] as unknown[]) = rows.map((r) => normalizeRow(t.table, r.data, r))
      for (const r of rows) at = newest(at, r.updated_at)
    }
    syncedAt = at
    deleteCursor = cursor
    fullLoadAt = Date.now()
  }
}

/**
 * What changed since the last load: rows saved since then, rows deleted since then, and the
 * people and project directory in full (both small). Resolves to a function that applies the
 * changes to a database, or null when only a full load will do.
 */
export async function loadChanges(): Promise<((db: DemoDatabase) => void) | null> {
  if (deleteCursor === null || !syncedAt || Date.now() - fullLoadAt > FULL_EVERY_MS) return null
  const since = new Date(Date.parse(syncedAt) - CHANGE_MARGIN_MS).toISOString()
  const fromCursor = deleteCursor
  const [deletes, people, directory, ...tables] = await Promise.all([
    supabase().from('sync_deletes').select('id, table_name, row_id').gt('id', fromCursor).order('id').limit(5000),
    loadPeople(),
    fetchAll('project_directory', 'id, number, name, client_name'),
    ...syncedTables().map(async (t) => ({ t, rows: await fetchAll(t.table, columnsOf(t.table), since) })),
  ])
  // An error, or more deletes than one page: load everything instead
  if (deletes.error || (deletes.data?.length ?? 0) >= 5000) return null
  const gone = (deletes.data ?? []) as { id: number; table_name: string; row_id: string }[]
  return (db) => {
    db.users = people
    db.projectDirectory = directory.map(directoryEntry)
    let at = syncedAt
    for (const { t, rows } of tables) {
      const removed = new Set(gone.filter((d) => d.table_name === t.table).map((d) => d.row_id))
      if (!rows.length && !removed.size) continue
      const byId = new Map((db[t.key] as unknown[]).map((r) => [t.id(r), r]))
      for (const r of rows) {
        byId.set(String(r.id), normalizeRow(t.table, r.data, r))
        at = newest(at, r.updated_at)
      }
      for (const id of removed) byId.delete(id)
      ;(db[t.key] as unknown[]) = [...byId.values()]
    }
    // A task that was deleted takes its updates, people and photos with it
    if (gone.some((d) => d.table_name === 'issues')) {
      const issues = new Set(db.issues.map((i) => i.id))
      db.comments = db.comments.filter((c) => issues.has(c.issueId))
      db.issuePeople = db.issuePeople.filter((p) => issues.has(p.issueId))
      db.attachments = db.attachments.filter((a) => issues.has(a.issueId))
    }
    syncedAt = at
    deleteCursor = gone.length ? gone[gone.length - 1].id : fromCursor
  }
}

/** A database with only what ships with the app, ready for the loaded rows. */
function cloudDatabase(users: User[]): DemoDatabase {
  const db = emptyDatabase()
  db.organizations = []
  db.lookups = []
  db.users = users
  db.sprints = sprintsAround(todayISO())
  // Div's standard commissioning templates ship with the app; checklists made from them are stored
  if (featureOn('checklists')) db.checklistTemplates = CHECKLIST_TEMPLATES.map((t) => structuredClone(t))
  return db
}

/** Everything this person may see, as one database. Row level security does the filtering. */
export async function loadFromCloud(): Promise<DemoDatabase> {
  const [users, fill] = await Promise.all([loadPeople(), loadTables()])
  const db = cloudDatabase(users)
  fill(db)
  return db
}

// ---------------------------------------------------------------- saving

const UPSERT_CHUNK = 500
let snapshot: Snapshot = new Map()
let flushing: Promise<void> | null = null
let again = false

/** Pushes what changed since the server last confirmed, one batch at a time, in order. */
async function flush(): Promise<void> {
  if (flushing) {
    again = true
    return flushing
  }
  flushing = (async () => {
    do {
      again = false
      const db = read()
      const changes = diff(db, snapshot)
      if (!changes.length) break
      // Count the change as sent now, so a write during the save is not sent twice
      const sent = snapshotOf(db)
      const prev = snapshot
      snapshot = sent
      try {
        const returned = new Map<string, CloudRow[]>()
        for (const c of changes) {
          if (!c.upserts.length) continue
          if (c.table.updateOnly) {
            const rows: CloudRow[] = []
            for (const u of c.upserts) {
              const { data, error } = await supabase().from(c.table.table).update({ data: u.data }).eq('id', u.id).select('id, data')
              if (error) throw error
              if (!data?.length) throw new Error('Only an admin can change people')
              rows.push(...(data as CloudRow[]))
            }
            returned.set(c.table.key, rows)
            continue
          }
          // Large changes (a schedule import) go in parts, so no single request gets too big
          const rows: CloudRow[] = []
          for (let i = 0; i < c.upserts.length; i += UPSERT_CHUNK) {
            const part = c.upserts.slice(i, i + UPSERT_CHUNK)
            const q = c.table.appendOnly || c.table.insertOnly ? supabase().from(c.table.table).insert(part) : supabase().from(c.table.table).upsert(part)
            const { data, error } = await q.select('id, data')
            if (error) throw error
            rows.push(...(data as CloudRow[]))
          }
          returned.set(c.table.key, rows)
        }
        for (const c of [...changes].reverse()) {
          if (!c.deletes.length) continue
          const { error } = await supabase().from(c.table.table).delete().in('id', c.deletes)
          if (error) throw error
        }
        mergeServerRows(returned, sent)
        // Everyone else with the schedule open reads the bookings or time off again
        announceSaved(LIVE_TABLES.filter((k) => changes.some((c) => c.table.key === k)) as LiveTable[])
      } catch (e) {
        snapshot = prev
        await recover(e)
        break
      }
    } while (again)
  })()
  try {
    await flushing
  } finally {
    flushing = null
  }
}

/**
 * The server stamps authors, ids and projects: keep its version of each saved row. A record that
 * changed again while the save was in flight keeps those newer changes (see CloudTable.rebase) and
 * stays marked as changed, so the next round sends them.
 */
function mergeServerRows(returned: Map<string, CloudRow[]>, sent: Snapshot) {
  if (!returned.size) return
  const db = read()
  const pending = new Map<string, Map<string, string>>()
  for (const t of CLOUD_TABLES) {
    const rows = returned.get(t.key)
    if (!rows?.length) continue
    const list = db[t.key] as unknown[]
    const byId = new Map(rows.map((r) => [r.id, r.data]))
    const sentRows = sent.get(t.key)
    for (let i = 0; i < list.length; i++) {
      const id = t.id(list[i])
      const server = byId.get(id)
      if (!server) continue
      const sentJson = sentRows?.get(id)
      if (t.rebase && sentJson !== undefined && JSON.stringify(list[i]) !== sentJson) {
        const serverView = { ...(list[i] as object), ...server }
        list[i] = t.rebase(list[i], serverView, JSON.parse(sentJson))
        const marks = pending.get(t.key) ?? new Map<string, string>()
        marks.set(id, JSON.stringify(serverView))
        pending.set(t.key, marks)
        continue
      }
      Object.assign(list[i] as object, server)
    }
  }
  snapshot = snapshotOf(db)
  for (const [key, marks] of pending) for (const [id, json] of marks) snapshot.get(key)?.set(id, json)
  hydrate(db)
}

/** A save failed: tell the person and reload what the server has, so the screen shows the truth. */
async function recover(e: unknown) {
  const raw = e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : 'Save failed'
  // Staff see every project but only the team and leads change it: say so plainly
  const message = raw.includes('row-level security') ? 'only the project team and leads can change this project.' : raw
  set({ error: `That change was not saved: ${message}` })
  try {
    const db = await loadFromCloud()
    snapshot = snapshotOf(db)
    hydrate(db)
  } catch {
    set({ status: 'error' })
  }
}

export const clearCloudError = () => set({ error: null })

/** Wait for any save in flight. Sign out uses it so nothing is lost. */
export const flushNow = () => flush()

/**
 * Saves what is pending, then loads everything again. For changes made on the server by a
 * database function (deleting and restoring issues), which the row by row sync cannot send.
 */
export async function reloadFromCloud(): Promise<void> {
  await flush()
  const db = await loadFromCloud()
  snapshot = snapshotOf(db)
  hydrate(db)
}

/** Calls a database function as the signed in person. Row level security and the function itself check rights. */
export async function callCloudRpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase().rpc(name, args)
  if (error) throw new Error(error.code === '42501' ? error.message : `That did not work: ${error.message}`)
  return data as T
}

// ---------------------------------------------------------------- sign in

async function enter(session: Session | null) {
  if (!session) {
    snapshot = new Map()
    hydrate(emptyDatabase())
    markStoreLoaded()
    if (isSettingPassword()) markSettingPassword(false)
    set({ status: 'signed-out', userId: null, email: null, outside: false, loaded: false })
    return
  }
  const userId = session.user.id
  // Supabase reports the same session more than once on start (initial session, signed in):
  // load once per person
  if (state.userId === userId && (state.status === 'ready' || state.status === 'loading')) return
  set({ status: 'loading', userId, email: session.user.email ?? null, loaded: false })
  markStoreLoading()
  const current = () => state.userId === userId
  try {
    // Everything starts at once: who this is, the people, and every table. Row level security
    // decides what each returns, so asking before the staff check is known gives away nothing.
    const me = callCloudRpc<{ staff: boolean }>('portal_me').catch(() => ({ staff: true }))
    const people = loadPeople()
    const tables = loadTables()
    // Not awaited on every path: keep a failure here from going unhandled
    people.catch(() => undefined)
    tables.catch(() => undefined)
    // People outside Diversified read no table (RLS refuses them): they get the portal only.
    // (If the check itself fails, load as usual: row level security still decides what loads.)
    if (!(await me).staff) {
      if (!current()) return
      snapshot = new Map()
      hydrate(emptyDatabase())
      markStoreLoaded()
      set({ status: 'ready', outside: true, loaded: true })
      return
    }
    // The app shows as soon as the people are in: pages wait for the rest behind placeholders
    const db = cloudDatabase(await people)
    if (!current()) return
    hydrate(db)
    set({ status: 'ready', outside: false })
    const fill = await tables
    if (!current()) return
    fill(db)
    snapshot = snapshotOf(db)
    hydrate(db)
    markStoreLoaded()
    set({ loaded: true })
  } catch (e) {
    if (!current()) return
    markStoreLoaded()
    set({ status: 'error', error: e instanceof Error ? e.message : 'Could not load your projects' })
  }
}

/**
 * Picks up what teammates changed. Runs when the tab comes back into view and every two
 * minutes, but never over changes of this person's that are still being saved. Asks only for
 * rows changed since the last load (see loadChanges), with a full load every half hour.
 */
export async function refreshFromCloud(): Promise<void> {
  if (state.status !== 'ready' || !state.loaded || state.outside || flushing || diff(read(), snapshot).length) return
  try {
    const apply = await loadChanges()
    const db = apply ? { ...read() } : await loadFromCloud()
    if (flushing || diff(read(), snapshot).length) return
    apply?.(db)
    snapshot = snapshotOf(db)
    hydrate(db)
  } catch {
    // Offline for a moment: the next refresh tries again
  }
}

let started = false
/** Turns on cloud mode: keeps nothing in localStorage, follows the Supabase session, saves every write. */
export function startCloud() {
  if (started || !cloudConfigured()) return
  started = true
  switchToCloudStore()
  onWrite(() => {
    if (state.status === 'ready' && state.loaded && !state.outside) void flush()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void refreshFromCloud()
  })
  setInterval(() => {
    if (document.visibilityState === 'visible') void refreshFromCloud()
  }, 120_000)
  configureLive({
    // Private: the realtime.messages policies let only active Diversified staff join
    channel: (topic) => supabase().channel(topic, { config: { private: true, presence: { key: state.userId ?? undefined } } }),
    removeChannel: (c) => void supabase().removeChannel(c),
    me: () => (state.status === 'ready' && !state.outside ? state.userId : null),
    read: () => read(),
    refresh: () => refreshChanges(),
  })
  const auth = supabase().auth
  auth.onAuthStateChange((event, session) => {
    // Supabase asks for no awaits inside this callback
    if (event === 'TOKEN_REFRESHED') return
    setTimeout(() => void enter(session), 0)
  })
}

/**
 * Sends a sign in link. Only people an admin added can sign in: new accounts are never created
 * here. The answer is the same whether or not the address has access, so the form cannot be
 * used to find out who has an account.
 */
export async function sendSignInLink(email: string): Promise<void> {
  const clean = email.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean) || clean.length > 254) throw new Error('Enter a full email address.')
  const { error } = await supabase().auth.signInWithOtp({ email: clean, options: { shouldCreateUser: false, emailRedirectTo: window.location.origin } })
  if (!error) return
  // Too many requests and no connection are worth saying. A refusal (such as no account for this
  // address) gets the same answer as success, so nobody can probe who has access.
  if (error.status === 429) throw new Error('Too many sign in emails. Wait a minute, then try again.')
  if (!error.status || error.status >= 500) throw new Error('Could not reach the sign in service. Check your connection, then try again.')
}

/**
 * Signs in with email and password. Every refusal gets the same answer, so nobody can probe
 * which addresses have access. Accounts with sign in off are refused by Supabase as well.
 */
export async function signInWithPassword(email: string, password: string): Promise<void> {
  const clean = email.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean) || clean.length > 254) throw new Error('Enter a full email address.')
  if (!password) throw new Error('Enter your password.')
  const { error } = await supabase().auth.signInWithPassword({ email: clean, password })
  if (!error) return
  if (error.status === 429) throw new Error('Too many tries. Wait a few minutes, then try again.')
  if (!error.status || error.status >= 500) throw new Error('Could not reach the sign in service. Check your connection, then try again.')
  throw new Error('That email and password do not match. If you have never set a password, use Set or reset password.')
}

/**
 * Emails a link and code to set a new password (Supabase recovery). Works for a first password
 * too. Supabase never creates an account here, and the answer is the same whether or not the
 * address has one, so the form cannot be used to find out who has access. People whose sign in
 * is off can get the email but cannot use it: Supabase refuses the link and the code for them.
 */
export async function sendPasswordSetupLink(email: string): Promise<void> {
  const clean = email.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean) || clean.length > 254) throw new Error('Enter a full email address.')
  const { error } = await supabase().auth.resetPasswordForEmail(clean, { redirectTo: window.location.origin })
  if (!error) return
  if (error.status === 429) throw new Error('Too many emails. Wait a minute, then try again.')
  if (!error.status || error.status >= 500) throw new Error('Could not reach the sign in service. Check your connection, then try again.')
}

/** Signs in with the code from the set password email, ready to choose a password. */
export async function verifyPasswordSetupCode(email: string, code: string): Promise<void> {
  const clean = code.replace(/\s+/g, '')
  if (!/^\d{6,10}$/.test(clean)) throw new Error('Enter the code from the email.')
  const { error } = await supabase().auth.verifyOtp({ email: email.trim().toLowerCase(), token: clean, type: 'recovery' })
  if (!error) {
    markSettingPassword(true)
    return
  }
  if (error.status === 429) throw new Error('Too many tries. Wait a minute, then try again.')
  if (!error.status || error.status >= 500) throw new Error('Could not reach the sign in service. Check your connection, then try again.')
  throw new Error('That code is wrong or has expired. Check the latest email, or send a new one.')
}

/**
 * After a set password link or code, the person picks a password before the app opens. Kept in
 * sessionStorage so a reload of the tab keeps them on that screen.
 */
const SETTING_PASSWORD = 'div_setting_password'
const settingPasswordListeners = new Set<() => void>()
export function subscribeSettingPassword(fn: () => void): () => void {
  settingPasswordListeners.add(fn)
  return () => settingPasswordListeners.delete(fn)
}
let settingPassword: boolean | null = null
export function markSettingPassword(on: boolean) {
  settingPassword = on
  try {
    if (on) sessionStorage.setItem(SETTING_PASSWORD, '1')
    else sessionStorage.removeItem(SETTING_PASSWORD)
  } catch {
    // Private mode without storage: the flag lives in memory only
  }
  settingPasswordListeners.forEach((fn) => fn())
}
export function isSettingPassword(): boolean {
  if (settingPassword === null) {
    try {
      settingPassword = sessionStorage.getItem(SETTING_PASSWORD) === '1'
    } catch {
      settingPassword = false
    }
  }
  return settingPassword
}

/** The signed in person changes their own password. */
export async function changeMyPassword(password: string): Promise<void> {
  const { data } = await supabase().auth.getUser()
  const problem = passwordProblem(password, data.user?.email ?? '')
  if (problem) throw new Error(problem)
  const { error } = await supabase().auth.updateUser({ password })
  if (!error) return
  if (error.status === 429) throw new Error('Too many tries. Wait a few minutes, then try again.')
  if (/weak|pwned|leaked/i.test(error.message)) throw new Error('That password is too easy to guess or has shown up in a data breach. Pick another.')
  if (/reauthentication|recent/i.test(error.message)) throw new Error('For safety, sign out and back in, then change your password.')
  if (/same|different/i.test(error.message)) throw new Error('Pick a password you have not used here before.')
  if (/should contain|at least|characters/i.test(error.message)) throw new Error(`The server wants a stronger password: ${error.message}`)
  throw new Error('Could not change your password. Try again.')
}

/** An admin sets someone's password (Edge Function admin-passwords checks the caller is an admin). */
export async function adminSetPassword(userId: string, email: string, password: string): Promise<void> {
  const problem = passwordProblem(password, email)
  if (problem) throw new Error(problem)
  await callCloudFunction('admin-passwords', { action: 'setPassword', userId, password })
}

/** The kinds of link our Supabase email templates send to /auth/confirm. */
export const CONFIRM_TYPES = ['email', 'invite', 'email_change', 'recovery'] as const
export type ConfirmType = (typeof CONFIRM_TYPES)[number]

/**
 * Reads a /auth/confirm link from an email. Returns null for anything else, so a made up
 * type or a missing hash never reaches Supabase.
 */
export function readConfirmLink(href: string): { tokenHash: string; type: ConfirmType } | null {
  let u: URL
  try {
    u = new URL(href)
  } catch {
    return null
  }
  if (u.pathname !== '/auth/confirm') return null
  const tokenHash = u.searchParams.get('token_hash') ?? ''
  const type = u.searchParams.get('type') as ConfirmType | null
  if (!/^[A-Za-z0-9_-]{6,200}$/.test(tokenHash) || !type || !CONFIRM_TYPES.includes(type)) return null
  return { tokenHash, type }
}

const LINK_EXPIRED = 'This link has expired or was already used. Ask for a new sign in email.'

/**
 * Signs in from an email link. The email points at our own page instead of Supabase's verify
 * address, and this runs only when the person presses the button there: mail scanners such as
 * Outlook Safe Links open every link to check it, which would otherwise use up the one time link.
 */
export async function confirmEmailLink(tokenHash: string, type: ConfirmType): Promise<void> {
  const { error } = await supabase().auth.verifyOtp({ token_hash: tokenHash, type })
  if (!error) {
    if (type === 'recovery') markSettingPassword(true)
    return
  }
  if (error.status === 429) throw new Error('Too many tries. Wait a minute, then try again.')
  if (!error.status || error.status >= 500) throw new Error('Could not reach the sign in service. Check your connection, then try again.')
  throw new Error(LINK_EXPIRED)
}

/** Signs in with the code from the sign in email. Works on any device, unlike the link. */
export async function verifySignInCode(email: string, code: string): Promise<void> {
  const clean = code.replace(/\s+/g, '')
  if (!/^\d{6,10}$/.test(clean)) throw new Error('Enter the code from the email.')
  const { error } = await supabase().auth.verifyOtp({ email: email.trim().toLowerCase(), token: clean, type: 'email' })
  if (!error) return
  if (error.status === 429) throw new Error('Too many tries. Wait a minute, then try again.')
  if (!error.status || error.status >= 500) throw new Error('Could not reach the sign in service. Check your connection, then try again.')
  throw new Error('That code is wrong or has expired. Check the latest email, or send a new one.')
}

export async function cloudSignOut(): Promise<void> {
  await flushNow().catch(() => undefined)
  forgetPhotos()
  markSettingPassword(false)
  await supabase().auth.signOut()
}

// ---------------------------------------------------------------- issue photos (Storage)

/**
 * Issue photos live in the private bucket `issue-photos` at {project}/{issue}/{attachment}.jpg.
 * There are no public or shareable links: each photo is downloaded with the signed in person's
 * session (storage RLS checks project membership) and shown from a blob: URL kept in memory.
 */
export const PHOTO_BUCKET = 'issue-photos'
const photoUrls = new Map<string, Promise<string>>()

export async function uploadIssuePhoto(path: string, blob: Blob): Promise<void> {
  const { error } = await supabase().storage.from(PHOTO_BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false, cacheControl: '3600' })
  if (error) throw new Error(error.message.includes('row-level security') ? 'You can only add photos to tasks on your projects.' : 'The photo was not uploaded. Check your connection, then try again.')
  // The photo just uploaded shows at once, without downloading it again
  photoUrls.set(path, Promise.resolve(URL.createObjectURL(blob)))
}

/** A blob: URL for a stored photo, downloaded once per session. */
export function issuePhotoUrl(path: string): Promise<string> {
  let url = photoUrls.get(path)
  if (!url) {
    url = supabase()
      .storage.from(PHOTO_BUCKET)
      .download(path)
      .then(({ data, error }) => {
        if (error || !data) throw new Error('Photo could not be loaded')
        return URL.createObjectURL(data)
      })
    // A failed download is tried again next time
    url.catch(() => photoUrls.delete(path))
    photoUrls.set(path, url)
  }
  return url
}

export async function removeIssuePhoto(path: string): Promise<void> {
  const { data, error } = await supabase().storage.from(PHOTO_BUCKET).remove([path])
  if (error) throw new Error('The photo was not removed. Check your connection, then try again.')
  // Storage answers with nothing removed when RLS refuses, rather than an error
  if (!data?.length) throw new Error('Only the uploader, the PM or an admin can remove this photo.')
  const url = photoUrls.get(path)
  photoUrls.delete(path)
  url?.then((u) => URL.revokeObjectURL(u)).catch(() => undefined)
}

/**
 * Removes every photo file of one issue (admins only, when an issue is deleted for good).
 * Files the person may not see are left, and the database then refuses the purge.
 */
export async function removeIssuePhotoFolder(projectId: string, issueId: string): Promise<void> {
  const folder = `${projectId}/${issueId}`
  const { data, error } = await supabase().storage.from(PHOTO_BUCKET).list(folder, { limit: 1000 })
  if (error) throw new Error('Could not list the task photos. Check your connection, then try again.')
  const paths = (data ?? []).filter((f) => f.name.endsWith('.jpg')).map((f) => `${folder}/${f.name}`)
  if (!paths.length) return
  const { error: removeError } = await supabase().storage.from(PHOTO_BUCKET).remove(paths)
  if (removeError) throw new Error('The task photos were not removed. Check your connection, then try again.')
  for (const p of paths) {
    const url = photoUrls.get(p)
    photoUrls.delete(p)
    url?.then((u) => URL.revokeObjectURL(u)).catch(() => undefined)
  }
}

function forgetPhotos() {
  for (const url of photoUrls.values()) url.then((u) => URL.revokeObjectURL(u)).catch(() => undefined)
  photoUrls.clear()
}

/** Calls one of the project's Edge Functions as the signed in person. */
export async function callCloudFunction<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase().functions.invoke(name, { body })
  if (error) {
    // The function answers { error } with a plain message; show that, not the HTTP status
    let message = 'Something went wrong'
    const ctx = (error as { context?: Response }).context
    try {
      const json = ctx ? await ctx.json() : null
      if (json?.error) message = String(json.error)
    } catch {
      // keep the generic message
    }
    throw new Error(message)
  }
  return data as T
}

// ---------------------------------------------------------------- email settings
// Each person's own row in notification_prefs (row level security: only their own).

export async function readCloudEmailPrefs(): Promise<Record<string, unknown> | null> {
  const { data, error } = await supabase().from('notification_prefs').select('data').maybeSingle()
  if (error) throw new Error('Could not load your email settings')
  return (data?.data as Record<string, unknown> | undefined) ?? null
}

export async function saveCloudEmailPrefs(data: Record<string, unknown>): Promise<void> {
  const userId = state.userId
  if (!userId) throw new Error('Sign in first')
  const { error } = await supabase().from('notification_prefs').upsert({ user_id: userId, data }, { onConflict: 'user_id' })
  if (error) throw new Error('Could not save your email settings')
}

/** Picks up teammates' changes now (rows changed since the last load). For live nudges. */
export const refreshChanges = (): Promise<void> => refreshFromCloud()
