import {
  applyCalendarPreset,
  buildIcs,
  buildScheduleEvents,
  deleteCalendar,
  escapeIcsText,
  foldIcsLine,
  getCalendarIcs,
  getMyCalendars,
  isTravelBooking,
  resetCalendarLinks,
  saveCalendar,
  serveCalendarFeed,
  signInAs,
  validateCalendar,
  type CalendarEvent,
} from '../api'
import { read, resetDemo } from '../store'
import type { Assignment } from '../types'

const JORDAN = 'u-jordan-pike'

const booking = (over: Partial<Assignment>): Assignment => ({
  id: 'as-x',
  userId: JORDAN,
  projectId: 'p1',
  title: '',
  workType: 'CD DI',
  start: '2028-03-06',
  end: '2028-03-10',
  allocation: 100,
  onSite: false,
  status: 'Planned',
  percentComplete: 0,
  notes: '',
  requestedById: null,
  approvedById: null,
  ...over,
})

const project = {
  id: 'p1',
  code: 'P-9001',
  name: 'Harbor Church',
  number: 'HOW-9001',
  siteAddress: '12 Main St, Austin, TX',
  installDate: '2028-04-03',
  substantialCompletion: '2028-06-30',
}

describe('schedule categories', () => {
  it('puts on site work and commissioning in travel and the rest in project work', () => {
    expect(isTravelBooking({ workType: 'Commissioning', onSite: false })).toBe(true)
    expect(isTravelBooking({ workType: 'Programming', onSite: true })).toBe(true)
    expect(isTravelBooking({ workType: 'CD DI', onSite: false })).toBe(false)

    const events = buildScheduleEvents({
      assignments: [booking({ id: 'a1' }), booking({ id: 'a2', workType: 'Commissioning', title: 'P-9001 Commissioning' })],
      projects: [project],
      myProjectIds: ['p1'],
      sprints: [{ id: 's1', number: 40, start: '2028-03-06', end: '2028-03-17' }],
      timeOff: [{ id: 't1', userId: JORDAN, holidaySet: null, type: 'PTO', label: 'Vacation', start: '2028-05-01', end: '2028-05-05' }],
    })
    const by = (c: CalendarEvent['category']) => events.filter((e) => e.category === c)
    expect(by('projects').map((e) => e.title)).toEqual(['P-9001 CD DI'])
    expect(by('travel')[0]).toMatchObject({ title: 'P-9001 Commissioning', location: project.siteAddress, busy: 'busy' })
    expect(by('jobInfo').map((e) => e.title)).toEqual(['P-9001 Install start', 'P-9001 Substantial completion'])
    expect(by('sprints')[0].title).toBe('Sprint 40')
    expect(by('timeOff')[0]).toMatchObject({ title: 'Out: Vacation', busy: 'oof' })
  })
})

describe('ics text', () => {
  it('escapes text and folds long lines at 75 octets', () => {
    expect(escapeIcsText('Rack A; FOH, DSP\nline 2')).toBe('Rack A\\; FOH\\, DSP\\nline 2')
    const folded = foldIcsLine('DESCRIPTION:' + 'é'.repeat(80))
    for (const line of folded.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75)
    expect(folded.split('\r\n').slice(1).every((l) => l.startsWith(' '))).toBe(true)
    expect(folded.replace(/\r\n /g, '')).toBe('DESCRIPTION:' + 'é'.repeat(80))
  })

  it('writes all day events with an exclusive end date', () => {
    const [e] = buildScheduleEvents({ assignments: [booking({ id: 'a1' })], projects: [project], myProjectIds: [], sprints: [], timeOff: [] })
    const ics = buildIcs('Div work', [e], new Date('2028-01-02T03:04:05Z'))
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true)
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true)
    expect(ics).toContain('X-WR-CALNAME:Div work')
    expect(ics).toContain('UID:booking-a1@divprojmgmt.com')
    expect(ics).toContain('DTSTAMP:20280102T030405Z')
    expect(ics).toContain('DTSTART;VALUE=DATE:20280306')
    expect(ics).toContain('DTEND;VALUE=DATE:20280311')
    expect(ics).toContain('CATEGORIES:Project work')
  })
})

describe('my calendars', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs(JORDAN)
  })

  it('starts with a work calendar and a travel calendar', async () => {
    const mine = await getMyCalendars()
    expect(mine.calendars.map((c) => c.name)).toEqual(['Div work', 'Div travel'])
    const travel = mine.calendars[1]
    expect(travel.events.length).toBe(mine.counts.travel)
    expect(travel.events.every((e) => e.category === 'travel')).toBe(true)
    expect(travel.subscribeUrl).toMatch(/^https:\/\/divprojecthub\.com\/cal\/\w+\/cal-split-2\.ics$/)
    expect(travel.webcalUrl.startsWith('webcal://')).toBe(true)
    expect(mine.counts.projects + mine.counts.travel).toBe(read().assignments.filter((a) => a.userId === JORDAN).length)
  })

  it('groups categories into a new calendar and sends one on its own', async () => {
    const cal = await saveCalendar({ name: ' Field days ', categories: ['timeOff', 'travel'] })
    expect(cal).toMatchObject({ name: 'Field days', categories: ['travel', 'timeOff'] })
    const mine = await getMyCalendars()
    const view = mine.calendars.find((c) => c.id === cal.id)!
    expect(view.events.length).toBe(mine.counts.travel + mine.counts.timeOff)

    const single = await getCalendarIcs({ category: 'sprints' })
    expect(single.fileName).toBe('jordan-pike-div-sprints.ics')
    expect(single.ics.match(/BEGIN:VEVENT/g)?.length ?? 0).toBe(mine.counts.sprints)
  })

  it('edits, deletes and applies layouts', async () => {
    await saveCalendar({ id: 'cal-split-1', name: 'Work', categories: ['projects'] })
    expect((await getMyCalendars()).calendars[0]).toMatchObject({ name: 'Work', categories: ['projects'] })
    await deleteCalendar('cal-split-2')
    expect((await getMyCalendars()).calendars).toHaveLength(1)
    await applyCalendarPreset('each')
    expect((await getMyCalendars()).calendars).toHaveLength(5)
    await applyCalendarPreset('one')
    const [all] = (await getMyCalendars()).calendars
    expect(all.categories).toHaveLength(5)
    await expect(saveCalendar({ id: 'nope', name: 'X', categories: ['travel'] })).rejects.toThrow('no longer exists')
  })

  it('validates names and categories', async () => {
    expect(validateCalendar({ name: '', categories: ['travel'] })).toBe('Give the calendar a name')
    expect(validateCalendar({ name: 'Mine', categories: [] })).toBe('Pick at least one category')
    expect(validateCalendar({ name: 'Mine', categories: ['travel'] })).toBeNull()
    await expect(saveCalendar({ name: 'Mine', categories: [] })).rejects.toThrow('Pick at least one category')
  })

  it('serves the feed by token and stops after a reset', async () => {
    const { token } = await getMyCalendars()
    expect(await serveCalendarFeed(token, 'cal-split-2')).toContain('X-WR-CALNAME:Div travel')
    expect(await serveCalendarFeed(token, 'cal-missing')).toBeNull()
    const fresh = await resetCalendarLinks()
    expect(fresh).not.toBe(token)
    expect(await serveCalendarFeed(token, 'cal-split-2')).toBeNull()
    expect(await serveCalendarFeed(fresh, 'cal-split-2')).toContain('BEGIN:VCALENDAR')
  })

  it('keeps other people out unless you are an admin', async () => {
    await expect(getMyCalendars('u-marcus-bell')).rejects.toThrow('your own')
    await signInAs('u-andy-egan')
    expect((await getMyCalendars(JORDAN)).user.id).toBe(JORDAN)
  })
})
