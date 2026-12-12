import { parseSpokenIssue, SAMPLE_TRANSCRIPT, titleFrom } from '../api'

const ctx = {
  today: '2026-12-12', // a Saturday
  locations: [
    { id: 'l1', room: 'Main Auditorium' },
    { id: 'l2', room: 'FOH Booth' },
    { id: 'l3', room: 'FOH' },
  ],
  systems: ['Audio DSP', 'PA / Loudspeakers', 'Intercom', 'Network'],
  activityAreas: ['Audio Systems', 'Network & IT'],
  people: [
    { id: 'u-wes', name: 'Wes Harlan' },
    { id: 'u-sam', name: 'Sam Rivera' },
  ],
}

describe('voice to issue', () => {
  it('fills the form from the sample transcript', () => {
    const got = parseSpokenIssue(SAMPLE_TRANSCRIPT, ctx)
    expect(got).toMatchObject({
      title: 'Buzz on the left main speakers in the Main Auditorium when the lighting dimmers come up',
      locationId: 'l1',
      system: 'PA / Loudspeakers',
      activityArea: 'Audio Systems',
      priority: 'High',
      dueDate: '2026-12-18',
      assigneeId: 'u-wes',
    })
    expect(got.description).toBe(SAMPLE_TRANSCRIPT)
    expect(got.filled).toEqual(expect.arrayContaining(['title', 'locationId', 'system', 'priority', 'dueDate', 'assigneeId']))
  })

  it('prefers the longest room name and reads relative dates', () => {
    const got = parseSpokenIssue('Intercom beltpack in the FOH Booth will not pair, urgent, tomorrow please', ctx)
    expect(got).toMatchObject({ locationId: 'l2', system: 'Intercom', priority: 'Critical', dueDate: '2026-12-13' })
  })

  it('leaves fields blank when nothing matches', () => {
    const got = parseSpokenIssue('Door to the closet squeaks', ctx)
    expect(got).toMatchObject({ title: 'Door to the closet squeaks', locationId: '', system: '', priority: 'Medium', dueDate: '', assigneeId: '' })
  })

  it('cleans lead ins and caps the title length', () => {
    expect(titleFrom("Um, we've got a dead port on switch two.")).toBe('Dead port on switch two')
    expect(titleFrom('a '.repeat(80)).length).toBeLessThanOrEqual(90)
  })
})
