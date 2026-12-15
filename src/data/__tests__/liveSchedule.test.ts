import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RealtimeChannel } from '@supabase/supabase-js'
import {
  announceSaved,
  configureLive,
  GLOW_MS,
  isGlowing,
  joinSchedule,
  liveTablesFrom,
  markMoved,
  movedIds,
  resetLive,
  scheduleViewers,
  viewersFrom,
  type LiveTable,
} from '../cloud/live'

const a = (id: string, userId: string, start: string, end: string) => ({ id, userId, start, end })

afterEach(() => {
  resetLive()
  vi.useRealTimers()
})

describe('movedIds', () => {
  it('finds bookings and time off that are new or moved, by date or person', () => {
    const before = { assignments: [a('b1', 'u1', '2026-12-01', '2026-12-05'), a('b2', 'u1', '2026-12-08', '2026-12-09')], timeOff: [a('t1', 'u2', '2026-12-24', '2026-12-26')] }
    const after = {
      assignments: [a('b1', 'u1', '2026-12-01', '2026-12-05'), a('b2', 'u3', '2026-12-08', '2026-12-09'), a('b3', 'u1', '2026-12-10', '2026-12-11')],
      timeOff: [a('t1', 'u2', '2026-12-23', '2026-12-26')],
    }
    expect(movedIds(before, after).sort()).toEqual(['b2', 'b3', 't1'])
  })

  it('points out nothing on the first load', () => {
    expect(movedIds({ assignments: [], timeOff: [] }, { assignments: [a('b1', 'u1', '2026-12-01', '2026-12-05')], timeOff: [] })).toEqual([])
  })
})

describe('glow', () => {
  it('lasts GLOW_MS', () => {
    vi.useFakeTimers()
    markMoved(['b1'])
    expect(isGlowing('b1')).toBe(true)
    expect(isGlowing('b2')).toBe(false)
    vi.advanceTimersByTime(GLOW_MS + 100)
    expect(isGlowing('b1')).toBe(false)
  })
})

describe('viewersFrom', () => {
  it('lists other people once each, in the order they arrived', () => {
    const state = {
      k1: [{ userId: 'me', at: 1 }],
      k2: [{ userId: 'dana', at: 30 }, { userId: 'dana', at: 5 }],
      k3: [{ userId: 'jordan', at: 10 }],
      k4: [{ userId: 42 }, { nothing: true } as never],
    }
    expect(viewersFrom(state, 'me')).toEqual(['dana', 'jordan'])
  })
})

describe('liveTablesFrom', () => {
  it('keeps only the schedule tables', () => {
    expect(liveTablesFrom({ tables: ['assignments', 'issues', 'timeOff'] })).toEqual(['assignments', 'timeOff'])
    expect(liveTablesFrom({ tables: 'assignments' })).toEqual([])
    expect(liveTablesFrom(null)).toEqual([])
  })
})

/** A stand in for a Supabase Realtime channel */
function fakeChannel() {
  const handlers: Record<string, (msg: { payload?: unknown }) => void> = {}
  let presence: Record<string, { userId: string; at: number }[]> = {}
  const sent: unknown[] = []
  const tracked: unknown[] = []
  const c = {
    on: (type: string, filter: { event: string }, fn: (msg: { payload?: unknown }) => void) => {
      handlers[`${type}:${filter.event}`] = fn
      return c
    },
    subscribe: (cb: (s: string) => void) => {
      cb('SUBSCRIBED')
      return c
    },
    track: (p: unknown) => {
      tracked.push(p)
      return Promise.resolve('ok')
    },
    presenceState: () => presence,
    send: (m: unknown) => {
      sent.push(m)
      return Promise.resolve('ok')
    },
  }
  return {
    channel: c as unknown as RealtimeChannel,
    sent,
    tracked,
    setPresence(p: typeof presence) {
      presence = p
      handlers['presence:sync']({})
    },
    nudge(payload: unknown) {
      handlers['broadcast:changed']({ payload })
    },
  }
}

describe('schedule channel', () => {
  function setup() {
    const fake = fakeChannel()
    const db = { assignments: [a('b1', 'u1', '2026-12-01', '2026-12-05')], timeOff: [] as ReturnType<typeof a>[] }
    const refresh = vi.fn(async (_tables: LiveTable[]) => {
      db.assignments = [a('b1', 'u2', '2026-12-01', '2026-12-05')]
    })
    const removeChannel = vi.fn()
    const channel = vi.fn(() => fake.channel)
    configureLive({ channel, removeChannel, me: () => 'me', read: () => db as never, refresh })
    return { fake, refresh, removeChannel, channel }
  }

  it('shows who else is here, says only my id, and leaves after the last page closes', () => {
    vi.useFakeTimers()
    const { fake, removeChannel, channel } = setup()
    const leave1 = joinSchedule()
    const leave2 = joinSchedule()
    expect(channel).toHaveBeenCalledTimes(1)
    expect(fake.tracked[0]).toMatchObject({ userId: 'me' })
    expect(Object.keys(fake.tracked[0] as object).sort()).toEqual(['at', 'userId'])
    fake.setPresence({ x: [{ userId: 'me', at: 1 }], y: [{ userId: 'dana', at: 2 }] })
    expect(scheduleViewers()).toEqual(['dana'])
    leave1()
    leave2()
    // Switching tabs: a new page joins before the old channel closes
    vi.advanceTimersByTime(500)
    const leave3 = joinSchedule()
    vi.advanceTimersByTime(5000)
    expect(removeChannel).not.toHaveBeenCalled()
    leave3()
    vi.advanceTimersByTime(2500)
    expect(removeChannel).toHaveBeenCalledTimes(1)
    expect(scheduleViewers()).toEqual([])
  })

  it('reads the tables again once for a burst of nudges, then glows what moved', async () => {
    vi.useFakeTimers()
    const { fake, refresh } = setup()
    joinSchedule()
    fake.nudge({ tables: ['assignments'] })
    fake.nudge({ tables: ['timeOff', 'profiles'] })
    fake.nudge({ tables: ['issues'] })
    await vi.advanceTimersByTimeAsync(300)
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(refresh.mock.calls[0][0].sort()).toEqual(['assignments', 'timeOff'])
    expect(isGlowing('b1')).toBe(true)
  })

  it('nudges others after a save, with table names only', () => {
    const { fake } = setup()
    announceSaved(['assignments'])
    expect(fake.sent).toEqual([])
    joinSchedule()
    announceSaved(['assignments'])
    announceSaved([])
    expect(fake.sent).toEqual([{ type: 'broadcast', event: 'changed', payload: { tables: ['assignments'] } }])
  })
})
