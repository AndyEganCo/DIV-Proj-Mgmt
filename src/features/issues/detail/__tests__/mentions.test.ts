import { activeMentionQuery, filterMentionables, insertMention, mentionIdsIn, mentionLabels, mentionSuggestions, splitMentions } from '../mentions'

const people = [
  { id: 'u1', name: 'Jordan Pike' },
  { id: 'u2', name: 'Wes Harlan' },
  { id: 'u3', name: 'Priya Raman' },
]

describe('mentions', () => {
  it('finds the query being typed after an @', () => {
    expect(activeMentionQuery('Hey @Jor', 8)).toEqual({ query: 'Jor', start: 4 })
    expect(activeMentionQuery('@', 1)).toEqual({ query: '', start: 0 })
    expect(activeMentionQuery('Hey @Jordan Pi', 14)).toEqual({ query: 'Jordan Pi', start: 4 })
  })

  it('ignores email addresses and finished sentences', () => {
    expect(activeMentionQuery('mail bob@site', 13)).toBeNull()
    expect(activeMentionQuery('@Jordan Pike. Thanks', 20)).toBeNull()
    expect(activeMentionQuery('no mention here', 15)).toBeNull()
  })

  it('matches first or last names', () => {
    expect(filterMentionables(people, 'har').map((p) => p.id)).toEqual(['u2'])
    expect(filterMentionables(people, 'p').map((p) => p.id)).toEqual(['u1', 'u3'])
    expect(filterMentionables(people, '')).toHaveLength(3)
  })

  it('inserts the full name and keeps the rest of the text', () => {
    const r = insertMention('Hey @jo can you check', 4, 7, people[0])
    expect(r.text).toBe('Hey @Jordan Pike can you check')
    expect(r.caret).toBe(17)
    expect(insertMention('@we', 0, 3, people[1])).toEqual({ text: '@Wes Harlan ', caret: 12 })
  })

  it('reads mention ids still in the body', () => {
    expect(mentionIdsIn('@Jordan Pike and @Wes Harlan please', people)).toEqual(['u1', 'u2'])
    expect(mentionIdsIn('@Jordan please', people)).toEqual([])
  })

  it('splits a body into text and mention parts', () => {
    expect(splitMentions('Ping @Wes Harlan now', ['Wes Harlan'])).toEqual([
      { text: 'Ping ', mention: false },
      { text: '@Wes Harlan', mention: true },
      { text: ' now', mention: false },
    ])
    expect(splitMentions('plain', [])).toEqual([{ text: 'plain', mention: false }])
  })

  it('suggests the team first, then anyone else once a name is typed', () => {
    const others = [{ id: 'o1', name: 'Paula Jordan' }, { id: 'o2', name: 'Sam Ortiz' }]
    expect(mentionSuggestions(people, others, '').map((m) => m.person.id)).toEqual(['u1', 'u2', 'u3'])
    expect(mentionSuggestions(people, others, 'jor')).toEqual([
      { person: people[0], onTeam: true },
      { person: others[0], onTeam: false },
    ])
    expect(mentionSuggestions(people, others, 'sam').map((m) => m.onTeam)).toEqual([false])
  })

  it('keeps a picked person tagged when their name is cut back to the first name', () => {
    expect(mentionLabels('Adrian De La Cruz')).toEqual(['Adrian De La Cruz', 'Adrian De La', 'Adrian De', 'Adrian'])
    expect(mentionIdsIn('@Jordan please', people, [people[0]])).toEqual(['u1'])
    expect(mentionIdsIn('@Jordan Pike please', people, [people[0]])).toEqual(['u1'])
    // Deleting the whole name, or leaving only part of the first name, drops the tag
    expect(mentionIdsIn('please check', people, [people[0]])).toEqual([])
    expect(mentionIdsIn('@Jord please', people, [people[0]])).toEqual([])
    expect(mentionIdsIn('@Jordanna please', people, [people[0]])).toEqual([])
    expect(mentionIdsIn('mail x@Jordan', people, [people[0]])).toEqual([])
  })

  it('colors shortened mentions and prefers the full name', () => {
    const labels = mentionLabels('Wes Harlan')
    expect(splitMentions('@Wes, can you check. @Wes Harlan too', labels)).toEqual([
      { text: '@Wes', mention: true },
      { text: ', can you check. ', mention: false },
      { text: '@Wes Harlan', mention: true },
      { text: ' too', mention: false },
    ])
    expect(splitMentions('@Wesley', labels)).toEqual([{ text: '@Wesley', mention: false }])
  })
})
