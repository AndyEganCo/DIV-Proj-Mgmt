import { DAY_PX, nameColumnPx, packLanes, rowHeight, rowSizeOf, spanPx } from '../layout'

describe('board layout', () => {
  it('stacks overlapping assignments into lanes', () => {
    const { lanes, count } = packLanes([
      { id: 'a', start: '2026-12-07', end: '2026-12-18' },
      { id: 'b', start: '2026-12-14', end: '2026-12-25' },
      { id: 'c', start: '2026-12-21', end: '2026-12-31' },
    ])
    expect(count).toBe(2)
    expect(lanes.get('a')).toBe(0)
    expect(lanes.get('b')).toBe(1)
    expect(lanes.get('c')).toBe(0)
  })

  it('uses one lane for an empty row', () => {
    expect(packLanes([]).count).toBe(1)
    expect(rowHeight(2)).toBeGreaterThan(rowHeight(1))
  })

  it('clips spans to the board', () => {
    expect(spanPx('2026-12-07', 14, '2026-12-01', '2026-12-08')).toEqual({
      left: 0,
      width: 2 * DAY_PX,
    })
    expect(spanPx('2026-12-07', 14, '2026-12-19', '2027-01-30')).toEqual({
      left: 12 * DAY_PX,
      width: 2 * DAY_PX,
    })
    expect(spanPx('2026-12-07', 14, '2027-02-01', '2027-02-02').width).toBe(0)
  })

  it('widens the names column as the row text grows', () => {
    const normal = nameColumnPx(rowSizeOf(32).textPx)
    expect(normal).toBeGreaterThan(272)
    expect(nameColumnPx(rowSizeOf(56).textPx)).toBeGreaterThan(normal)
    expect(nameColumnPx(rowSizeOf(20).textPx)).toBeLessThan(normal)
  })
})
