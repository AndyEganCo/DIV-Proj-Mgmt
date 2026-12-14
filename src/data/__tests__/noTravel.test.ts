import { computeRangeLoad, computeWeekLoad, findConflicts, isNoTravel, utilizationFor } from '../api'

const person = { id: 'u1', holidaySet: 'US' as const }
const MON = '2028-03-06'
const FRI = '2028-03-10'
const work = { id: 'w', userId: 'u1', start: MON, end: FRI, allocation: 100, title: 'Acme Hall - DI', projectId: 'p1' }
const noTravel = { id: 'nt', userId: 'u1', start: MON, end: FRI, allocation: 100, title: 'Andy - No Travel', projectId: null }

describe('No travel entries', () => {
  it('spots the titles the Smartsheet uses', () => {
    for (const title of ['No Travel', 'Andy - No Travel', "Alex - Can't travel", 'Will - Can\u2019t Travel', 'No Travel for the rest of the year...'])
      expect(isNoTravel({ title, projectId: null })).toBe(true)
    expect(isNoTravel({ title: "Travel is fine as long as I'm in CT/NYC the 24th", projectId: null })).toBe(false)
    expect(isNoTravel({ title: 'Site walk, no travel budget', projectId: 'p1' })).toBe(false)
    expect(isNoTravel({ title: 'Training', projectId: null })).toBe(false)
  })

  it('does not count toward % booked', () => {
    const u = utilizationFor(person, { start: MON, end: FRI }, [noTravel], [])
    expect(u.availableDays).toBe(5)
    expect(u.pct).toBe(0)
    expect(u.openDays).toBe(5)
    expect(utilizationFor(person, { start: MON, end: FRI }, [noTravel, work], []).pct).toBe(100)
  })

  it('does not raise an overbooked conflict', () => {
    expect(findConflicts([person], { start: MON, end: FRI }, [noTravel, work], [])).toEqual([])
  })

  it('leaves week and range loads alone', () => {
    expect(computeWeekLoad(person, MON, [noTravel], []).loadPct).toBe(0)
    expect(computeRangeLoad(person, { start: MON, end: FRI }, [noTravel, work], []).loadPct).toBe(100)
  })
})
