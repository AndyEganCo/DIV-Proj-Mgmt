import { describe, expect, it } from 'vitest'
import { CARD_W, placeCard } from '../TaskCard'

describe('placeCard', () => {
  it('opens to the right of the bar when it fits', () => {
    expect(placeCard({ left: 100, right: 300, top: 400 }, 1400, 900)).toEqual({ x: 312, y: 315 })
  })

  it('flips to the left of the bar near the right edge', () => {
    const p = placeCard({ left: 1000, right: 1200, top: 200 }, 1400, 900)
    expect(p.x).toBe(1000 - CARD_W - 12)
    expect(p.y).toBe(152)
  })

  it('stays on screen when neither side fits', () => {
    const p = placeCard({ left: 40, right: 700, top: 10 }, 800, 900)
    expect(p.x).toBeGreaterThanOrEqual(8)
    expect(p.x + CARD_W).toBeLessThanOrEqual(800 - 8)
    expect(p.y).toBe(8)
  })

  it('centers when there is no bar to sit beside', () => {
    expect(placeCard(null, 1400, 900)).toEqual({ x: (1400 - CARD_W) / 2, y: 90 })
  })
})
