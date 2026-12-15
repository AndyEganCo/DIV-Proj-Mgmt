import { act, screen, waitFor, within } from '@testing-library/react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { read } from '@/data/store'
import { configureLive, markMoved, resetLive } from '@/data/cloud/live'
import { renderApp } from '@/test/render'

const TIMELINE = 'Team schedule timeline'

function fakeChannel() {
  const handlers: Record<string, () => void> = {}
  let presence: Record<string, { userId: string; at: number }[]> = {}
  const c = {
    on: (type: string, filter: { event: string }, fn: () => void) => {
      handlers[`${type}:${filter.event}`] = fn
      return c
    },
    subscribe: (cb: (s: string) => void) => {
      cb('SUBSCRIBED')
      return c
    },
    track: () => Promise.resolve('ok'),
    presenceState: () => presence,
    send: () => Promise.resolve('ok'),
  }
  return {
    channel: c as unknown as RealtimeChannel,
    setPresence(p: typeof presence) {
      presence = p
      act(() => handlers['presence:sync']())
    },
  }
}

describe('live team schedule', () => {
  afterEach(resetLive)

  it('shows who else is viewing in the header and glows a bar someone else moved', { timeout: 20000 }, async () => {
    const fake = fakeChannel()
    configureLive({ channel: () => fake.channel, removeChannel: () => undefined, me: () => 'u-dana-whitfield', read, refresh: async () => undefined })
    await renderApp('/schedule', 'u-dana-whitfield')
    await screen.findByRole('region', { name: TIMELINE })
    expect(screen.queryByTestId('schedule-viewers')).toBeNull()

    fake.setPresence({ a: [{ userId: 'u-dana-whitfield', at: 1 }], b: [{ userId: 'u-jordan-pike', at: 2 }], c: [{ userId: 'someone-unknown', at: 3 }] })
    const group = await screen.findByRole('group', { name: 'Jordan Pike is also viewing the schedule' })
    expect(within(group).getAllByLabelText('Jordan Pike').length).toBeGreaterThan(0)

    const task = read().assignments.find((a) => a.userId === 'u-jordan-pike')!
    const bar = document.querySelector(`[data-item-id="${task.id}"]`)!
    expect(bar.className).not.toContain('schedule-glow')
    act(() => markMoved([task.id]))
    await waitFor(() => expect(document.querySelector(`[data-item-id="${task.id}"]`)!.className).toContain('schedule-glow'))

    fake.setPresence({ a: [{ userId: 'u-dana-whitfield', at: 1 }] })
    await waitFor(() => expect(screen.queryByTestId('schedule-viewers')).toBeNull())
  })
})
