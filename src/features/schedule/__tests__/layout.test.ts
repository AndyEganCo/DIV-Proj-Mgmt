import { DAY_PX, nameColumnPx, nearestScale, packLanes, rowHeight, rowSizeOf, scaleDayPx, spanPx } from '../layout'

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

describe('zoom helpers', () => {
  it('labels days with more of the name as they get wider', async () => {
    const { dayLabelFormat } = await import('../layout')
    const { format, parseISO } = await import('date-fns')
    const label = (px: number) => format(parseISO('2026-12-14'), dayLabelFormat(px))
    expect(label(20)).toBe('14')
    expect(label(45)).toBe('M 14')
    expect(label(70)).toBe('Mon 14')
    expect(label(120)).toBe('Monday 14')
    expect(label(160)).toBe('Monday, Dec 14')
    expect(label(400)).toBe('Monday, December 14')
  })

  it('lets zoom in go far past a day per column', async () => {
    const { clampDayPx, MAX_DAY_PX } = await import('../layout')
    expect(MAX_DAY_PX).toBeGreaterThanOrEqual(1000)
    expect(clampDayPx(900)).toBe(900)
  })

  it('anchors zoom on the picked range, then today, then the middle', async () => {
    const { zoomAnchorDay } = await import('../layout')
    const base = { boardStart: '2026-12-07', dayPx: 10, scrollLeft: 0, viewWidth: 200 }
    // Picked Dec 10 (day 3): its middle
    expect(zoomAnchorDay({ ...base, selection: { start: '2026-12-10', end: '2026-12-10' }, today: '2026-12-14' })).toBe(3.5)
    // Nothing picked: today (day 7)
    expect(zoomAnchorDay({ ...base, today: '2026-12-14' })).toBe(7.5)
    // Picked range off screen: today
    expect(zoomAnchorDay({ ...base, selection: { start: '2027-03-01', end: '2027-03-12' }, today: '2026-12-14' })).toBe(7.5)
    // Neither on screen: the middle of the view
    expect(zoomAnchorDay({ ...base, scrollLeft: 1000, today: '2026-12-14' })).toBe(110)
  })

  it('lines presets and picks up on the left with a short lead-in', async () => {
    const { leadDays, leftAlignedScroll, zoomLeftDay } = await import('../layout')
    // Wide screen: two days, phone: one, a 7 day Day view on a laptop: one
    expect(leadDays(30, 1200)).toBe(2)
    expect(leadDays(320 / 18, 320)).toBe(1)
    expect(leadDays(1200 / 7, 1200)).toBe(1)
    expect(leadDays(30)).toBe(2)
    expect(leftAlignedScroll(10, 30, 1200)).toBe(240)
    expect(leftAlignedScroll(1, 30, 1200)).toBe(0)
    const base = { boardStart: '2026-12-07', dayPx: 10, scrollLeft: 0, viewWidth: 200 }
    // Picked sprint on screen: its start
    expect(zoomLeftDay({ ...base, selection: { start: '2026-12-07', end: '2026-12-18' }, today: '2026-12-14' })).toBe(0)
    // Nothing picked: today
    expect(zoomLeftDay({ ...base, today: '2026-12-14' })).toBe(7)
    // Neither on screen: the day already near the left edge
    expect(zoomLeftDay({ ...base, scrollLeft: 1000, today: '2026-12-14' })).toBe(101)
  })
})

describe('sprint header cells', () => {
  it('clips a sprint that started before the board so it does not cover the next one', async () => {
    const { sprintSpan } = await import('../layout')
    // Board starts Dec 10, three days into a sprint that began Dec 7; the next starts Dec 21
    expect(sprintSpan('2026-12-10', 60, '2026-12-07', '2026-12-21', 6)).toEqual({ left: 0, width: 11 * 6 })
    expect(sprintSpan('2026-12-10', 60, '2026-12-21', '2027-01-04', 6)).toEqual({ left: 11 * 6, width: 14 * 6 })
    // Last sprint runs 14 days, cut at the board end
    expect(sprintSpan('2026-12-10', 20, '2026-12-21', undefined, 6)).toEqual({ left: 11 * 6, width: 9 * 6 })
  })
})

describe('zoom presets', () => {
  it('fit a span of days to the width on screen', () => {
    // A 1120px wide timeline: Day shows a week, Week 18 days, Sprint 4 weeks, Month 8 weeks
    expect(scaleDayPx('day', 1120)).toBe(160)
    expect(scaleDayPx('week', 1120)).toBeCloseTo(62.2, 1)
    expect(scaleDayPx('sprint', 1120)).toBe(40)
    expect(scaleDayPx('month', 1120)).toBe(20)
    // A phone shows the same span in narrower days
    expect(scaleDayPx('day', 280)).toBe(40)
    // No width yet: the laptop default, where Sprint is the usual 30px day
    expect(scaleDayPx('sprint')).toBe(DAY_PX)
  })

  it('names the closest preset for the width on screen', () => {
    expect(nearestScale(40, 280).key).toBe('day')
    expect(nearestScale(DAY_PX).key).toBe('sprint')
    expect(nearestScale(scaleDayPx('week', 900), 900).key).toBe('week')
  })
})
