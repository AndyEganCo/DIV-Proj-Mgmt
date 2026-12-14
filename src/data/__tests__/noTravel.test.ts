import { computeRangeLoad, computeWeekLoad, findConflicts, createAssignment, guessWorkType, isNoTravel, saysNoTravel, signInAs, updateAssignment, utilizationFor } from '../api'
import { resetDemo } from '../store'

const person = { id: 'u1', holidaySet: 'US' as const }
const MON = '2028-03-06'
const FRI = '2028-03-10'
const work = { id: 'w', userId: 'u1', start: MON, end: FRI, allocation: 100, workType: 'CD DI' as const }
const noTravel = { id: 'nt', userId: 'u1', start: MON, end: FRI, allocation: 100, workType: 'No Travel' as const }

describe('No travel entries', () => {
  it('spots the names the Smartsheet uses and keys off the work type', () => {
    for (const title of ['No Travel', 'Andy - No Travel', "Alex - Can't travel", 'Will - Can\u2019t Travel', 'No Travel for the rest of the year...']) {
      expect(saysNoTravel(title)).toBe(true)
      expect(guessWorkType(title)).toBe('No Travel')
    }
    expect(saysNoTravel("Travel is fine as long as I'm in CT/NYC the 24th")).toBe(false)
    expect(guessWorkType('Harbor Point - trip to site')).toBe('On Site')
    expect(isNoTravel({ workType: 'No Travel' })).toBe(true)
    expect(isNoTravel({ workType: 'On Site' })).toBe(false)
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

  it('sets the work type when the name says No Travel', async () => {
    resetDemo()
    await signInAs('u-dana-whitfield')
    const { assignment } = await createAssignment({
      userId: 'u-jordan-pike', projectId: null, workType: 'On Site', title: 'Jordan - No Travel',
      start: '2028-03-06', end: '2028-03-10', allocation: 100, onSite: true,
    })
    expect(assignment.workType).toBe('No Travel')
    expect(assignment.onSite).toBe(false)
    const other = await createAssignment({
      userId: 'u-jordan-pike', projectId: null, workType: 'Support', title: 'Bid support',
      start: '2028-03-13', end: '2028-03-14', allocation: 50, onSite: false,
    })
    expect(other.assignment.workType).toBe('Support')
    const renamed = await updateAssignment(other.assignment.id, { title: 'No travel this week' })
    expect(renamed.assignment.workType).toBe('No Travel')
  })
})
