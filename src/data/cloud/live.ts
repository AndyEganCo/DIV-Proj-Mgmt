import type { RealtimeChannel } from '@supabase/supabase-js'
import type { DemoDatabase } from '../types'

/**
 * Live team schedule on the beta: who else has it open (presence), and a nudge when someone
 * saves a booking or time off, so everyone else picks it up within a second.
 *
 * Nothing private travels over Realtime. Presence carries only a person's id, and the nudge
 * carries only which tables changed: each viewer then reads those tables again through row
 * level security, exactly as a normal refresh would. The channel is private, and the
 * realtime.messages policies (migration live_schedule_channel) let only active Diversified
 * staff join it.
 */

export const SCHEDULE_TOPIC = 'schedule'
/** The tables the schedule draws, and the only ones a nudge may ask to read again */
export const LIVE_TABLES = ['assignments', 'timeOff'] as const
export type LiveTable = (typeof LIVE_TABLES)[number]

// ---------------------------------------------------------------- what someone else changed

/** How long a block someone else changed keeps its glow */
export const GLOW_MS = 4000

const placeOf = (r: { userId: string | null; start: string; end: string }) => `${r.userId}|${r.start}|${r.end}`

/**
 * Bookings and time off that are new or moved (dates or person) between two loads. Only called
 * when this person has nothing unsaved, so every difference is someone else's change.
 */
type Placed = { id: string; userId: string | null; start: string; end: string }
export function movedIds(before: Record<LiveTable, Placed[]>, after: Record<LiveTable, Placed[]>): string[] {
  const out: string[] = []
  for (const key of LIVE_TABLES) {
    const old = new Map<string, string>()
    for (const r of before[key]) old.set(r.id, placeOf(r))
    // Nothing loaded before (the first load): nothing to point out
    if (!old.size) continue
    for (const r of after[key]) if (old.get(r.id) !== placeOf(r)) out.push(r.id)
  }
  return out
}

const glowing = new Map<string, number>()
let glowVersion = 0
const glowListeners = new Set<() => void>()
const emitGlow = () => {
  glowVersion++
  glowListeners.forEach((l) => l())
}

/** Marks blocks someone else just changed. Each glows for GLOW_MS. */
export function markMoved(ids: string[], now = Date.now()) {
  if (!ids.length) return
  for (const id of ids) glowing.set(id, now + GLOW_MS)
  emitGlow()
  setTimeout(() => {
    const t = Date.now()
    let changed = false
    for (const [id, until] of glowing) if (until <= t) changed = glowing.delete(id) || changed
    if (changed) emitGlow()
  }, GLOW_MS + 50)
}

/** True while a booking or time off (by its stored id) still glows */
export const isGlowing = (id: string) => (glowing.get(id) ?? 0) > Date.now()
export const glowSnapshot = () => glowVersion
export function subscribeGlow(l: () => void) {
  glowListeners.add(l)
  return () => {
    glowListeners.delete(l)
  }
}

// ---------------------------------------------------------------- who is viewing

let viewers: string[] = []
const viewerListeners = new Set<() => void>()
const setViewers = (next: string[]) => {
  if (next.length === viewers.length && next.every((v, i) => v === viewers[i])) return
  viewers = next
  viewerListeners.forEach((l) => l())
}
/** Ids of the other people with the schedule open, oldest first */
export const scheduleViewers = () => viewers
export function subscribeViewers(l: () => void) {
  viewerListeners.add(l)
  return () => {
    viewerListeners.delete(l)
  }
}

/**
 * Other people in a presence state, each once (someone with two tabs open counts once), in the
 * order they arrived. Only ids that look like ids; the screen shows only people it knows.
 */
export function viewersFrom(state: Record<string, { userId?: unknown; at?: unknown }[]>, me: string | null): string[] {
  const first = new Map<string, number>()
  for (const metas of Object.values(state)) {
    for (const m of metas) {
      const id = typeof m.userId === 'string' ? m.userId : null
      if (!id || id === me || id.length > 64) continue
      const at = typeof m.at === 'number' ? m.at : Number.MAX_SAFE_INTEGER
      first.set(id, Math.min(first.get(id) ?? at, at))
    }
  }
  return [...first.entries()].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])).map(([id]) => id)
}

/** Only known table names from a nudge; anything else is ignored */
export function liveTablesFrom(payload: unknown): LiveTable[] {
  const tables = payload && typeof payload === 'object' ? (payload as { tables?: unknown }).tables : null
  if (!Array.isArray(tables)) return []
  return LIVE_TABLES.filter((t) => tables.includes(t))
}

// ---------------------------------------------------------------- the channel

export interface LiveDeps {
  channel: (topic: string) => RealtimeChannel
  removeChannel: (c: RealtimeChannel) => void
  me: () => string | null
  /** What the store holds now */
  read: () => Pick<DemoDatabase, 'assignments' | 'timeOff'>
  /** Reads what changed again, through row level security */
  refresh: (tables: LiveTable[]) => Promise<void>
}

/** Just where each block sits, so a later compare does not depend on rows changed in place */
const placesOf = (db: Pick<DemoDatabase, 'assignments' | 'timeOff'>) => ({
  assignments: db.assignments.map(({ id, userId, start, end }) => ({ id, userId, start, end })),
  timeOff: db.timeOff.map(({ id, userId, start, end }) => ({ id, userId, start, end })),
})

let deps: LiveDeps | null = null
let channel: RealtimeChannel | null = null
let joined = 0
let pending = new Set<LiveTable>()
let pendingTimer: ReturnType<typeof setTimeout> | null = null
let leaveTimer: ReturnType<typeof setTimeout> | null = null
/** Moving between schedule tabs unmounts one header and mounts the next: stay joined meanwhile */
const LEAVE_AFTER_MS = 2000

export function configureLive(d: LiveDeps | null) {
  deps = d
}

/**
 * Joins the schedule channel while a schedule page is open. Several open pages share one
 * channel; the returned function leaves it.
 */
export function joinSchedule(): () => void {
  if (!deps) return () => undefined
  joined++
  if (leaveTimer) clearTimeout(leaveTimer)
  leaveTimer = null
  if (!channel) open(deps)
  let left = false
  return () => {
    if (left) return
    left = true
    joined = Math.max(0, joined - 1)
    if (joined > 0) return
    if (leaveTimer) clearTimeout(leaveTimer)
    leaveTimer = setTimeout(() => {
      leaveTimer = null
      if (joined === 0) close()
    }, LEAVE_AFTER_MS)
  }
}

function open(d: LiveDeps) {
  const me = d.me()
  if (!me) return
  const c = d.channel(SCHEDULE_TOPIC)
  channel = c
  c.on('presence', { event: 'sync' }, () => setViewers(viewersFrom(c.presenceState() as never, d.me())))
  c.on('broadcast', { event: 'changed' }, ({ payload }) => {
    // Many saves in a burst (dragging several bars) read the tables once
    for (const t of liveTablesFrom(payload)) pending.add(t)
    if (!pending.size || pendingTimer) return
    pendingTimer = setTimeout(() => {
      pendingTimer = null
      const tables = [...pending]
      pending = new Set()
      const before = placesOf(d.read())
      void d.refresh(tables).then(
        () => markMoved(movedIds(before, d.read())),
        () => undefined,
      )
    }, 250)
  })
  c.subscribe((status) => {
    if (status === 'SUBSCRIBED') void c.track({ userId: me, at: Date.now() })
  })
}

function close() {
  const c = channel
  channel = null
  setViewers([])
  if (pendingTimer) clearTimeout(pendingTimer)
  pendingTimer = null
  pending = new Set()
  if (c && deps) deps.removeChannel(c)
}

/** After this person's save: tell everyone else on the schedule which tables to read again */
export function announceSaved(tables: LiveTable[]) {
  if (!channel || !tables.length) return
  void channel.send({ type: 'broadcast', event: 'changed', payload: { tables } })
}

/** For tests */
export function resetLive() {
  if (leaveTimer) clearTimeout(leaveTimer)
  leaveTimer = null
  close()
  joined = 0
  deps = null
  glowing.clear()
  viewers = []
}
