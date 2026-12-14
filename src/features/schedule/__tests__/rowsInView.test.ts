import { packLanesInView, viewDays } from '../layout'

// Three stacked tasks in January, one long task running to December, one task in December
const items = [
  { id: 'a', start: '2026-01-05', end: '2026-01-16' },
  { id: 'b', start: '2026-01-05', end: '2026-01-09' },
  { id: 'c', start: '2026-01-06', end: '2026-01-12' },
  { id: 'long', start: '2026-01-07', end: '2026-12-18' },
  { id: 'dec', start: '2026-12-07', end: '2026-12-11' },
]

describe('rows sized to what is on screen', () => {
  it('packs the whole board when the view is not known', () => {
    expect(packLanesInView(items).count).toBe(4)
  })

  it('is tall where the stack is on screen', () => {
    expect(packLanesInView(items, { start: '2026-01-05', end: '2026-01-18' }).count).toBe(4)
  })

  it('shrinks to the bars in view far from the stack, and the long bar moves up', () => {
    const { lanes, count } = packLanesInView(items, { start: '2026-12-07', end: '2026-12-18' })
    expect(count).toBe(2)
    expect(new Set([lanes.get('long'), lanes.get('dec')])).toEqual(new Set([0, 1]))
    // Off screen bars still get a lane inside the row
    for (const id of ['a', 'b', 'c']) expect(lanes.get(id)).toBeLessThan(2)
  })

  it('uses one lane for an empty stretch', () => {
    expect(packLanesInView(items, { start: '2027-03-01', end: '2027-03-12' }).count).toBe(1)
  })

  it('while scrolling, keeps settled bars in place and grows only when a new bar needs room', () => {
    const settled = { start: '2026-12-07', end: '2026-12-18' }
    const before = packLanesInView(items, settled)
    // Scrolling back toward January: the stack comes into view before the board settles
    const during = packLanesInView(items, settled, { start: '2026-01-01', end: '2026-01-14' })
    expect(during.lanes.get('long')).toBe(before.lanes.get('long'))
    expect(during.lanes.get('dec')).toBe(before.lanes.get('dec'))
    expect(during.count).toBe(4)
    // No two bars on screen share a lane on the same days
    const onScreen = ['a', 'b', 'c', 'long']
    for (const x of onScreen)
      for (const y of onScreen) {
        if (x === y) continue
        const i = items.find((t) => t.id === x)!
        const j = items.find((t) => t.id === y)!
        if (i.start <= j.end && j.start <= i.end) expect(during.lanes.get(x)).not.toBe(during.lanes.get(y))
      }
  })

  it('turns the scroll position into days with a little padding', () => {
    // 30px days, scrolled 10 days in, 300px wide, 60px pad: days 8 to 22
    expect(viewDays('2026-12-01', 60, 300, 300, 30, 60)).toEqual({ start: '2026-12-09', end: '2026-12-23' })
    // Clipped to the board
    expect(viewDays('2026-12-01', 10, 0, 3000, 30)).toEqual({ start: '2026-12-01', end: '2026-12-10' })
  })
})
