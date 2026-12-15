import { matchPersonByName, sameFirstName } from '@/data/api/nameMatch'

const people = [
  { id: 'dan', name: 'Dan Shivener' },
  { id: 'meg', name: 'Meg Foster' },
  { id: 'kinsey', name: 'Kinsey Wilson' },
  { id: 'tarnisha', name: 'Tarnisha Wilson' },
  { id: 'dennis', name: 'Dennis Wilson' },
  { id: 'vineet', name: 'Vineet Kumar Sinha' },
  { id: 'sean', name: "Sean O'Neill" },
  { id: 'mike1', name: 'Mike Janes' },
  { id: 'mike2', name: 'Michael Janes' },
  { id: 'gone', name: 'Mark Lusk', deactivated: true },
  { id: 'bk', name: 'BK Beard' },
  { id: 'jack', name: 'Jack Alston' },
]
const match = (name: string) => {
  const r = matchPersonByName(name, people)
  return r.kind === 'match' ? r.user.id : r.kind
}

describe('matching D365 names to people', () => {
  it('matches full legal names to the name people go by', () => {
    expect(match('Daniel Stephen Shivener')).toBe('dan')
    expect(match('Meg Foster')).toBe('meg')
    expect(match('Margaret Foster')).toBe('meg')
    expect(match('VINEET SINHA')).toBe('vineet')
    expect(match('Sean ONeill')).toBe('sean')
    expect(match('Jacques Michael Alston')).toBe('jack')
  })

  it('matches people who go by their initials', () => {
    expect(match('Brian K Beard')).toBe('bk')
    expect(match('Brian Beard')).toBe('none')
  })

  it('keeps people with the same last name apart', () => {
    expect(match('Tarnisha Wilson')).toBe('tarnisha')
    expect(match('Kinsey Wilson')).toBe('kinsey')
    expect(match('Den Wilson')).toBe('dennis')
  })

  it('reports names it cannot pin to one person instead of guessing', () => {
    expect(match('Sandesh N')).toBe('none')
    expect(match('Lisa Marie Loehrs')).toBe('none')
    expect(match('Mark Lusk')).toBe('none')
    expect(match('Mike Janes')).toBe('mike1')
    expect(match('Michael Janes')).toBe('mike2')
    expect(match('Mikey Janes')).toBe('ambiguous')
    expect(match('')).toBe('none')
    expect(match('Cher')).toBe('none')
  })

  it('knows nicknames and short forms, not loose prefixes', () => {
    expect(sameFirstName('bill', 'william')).toBe(true)
    expect(sameFirstName('dan', 'daniel')).toBe(true)
    expect(sameFirstName('al', 'alex')).toBe(false)
    expect(sameFirstName('meg', 'megan')).toBe(true)
    expect(sameFirstName('kinsey', 'tarnisha')).toBe(false)
  })
})
