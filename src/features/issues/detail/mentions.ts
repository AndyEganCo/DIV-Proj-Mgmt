/**
 * @mention helpers for the update composer. Mentions are written into the
 * body as "@Full Name" and their ids travel alongside in mentionIds.
 */

export interface Mentionable {
  id: string
  name: string
}

/** The partial name typed after an @ right before the caret, or null. */
export function activeMentionQuery(text: string, caret: number): { query: string; start: number } | null {
  const before = text.slice(0, caret)
  const at = before.lastIndexOf('@')
  if (at < 0) return null
  if (at > 0 && !/\s/.test(before[at - 1])) return null
  const query = before.slice(at + 1)
  // Names have at most a couple of spaces; stop at punctuation or a line break
  if (query.length > 30 || /[\n@.,;:!?()]/.test(query) || /\s\s/.test(query) || (query.match(/ /g) ?? []).length > 2) return null
  return { query, start: at }
}

/** People whose name matches the query, first names first. */
export function filterMentionables<T extends Mentionable>(people: T[], query: string, limit = 6): T[] {
  const q = query.trim().toLowerCase()
  if (!q) return people.slice(0, limit)
  const starts = people.filter((p) => p.name.toLowerCase().startsWith(q) || p.name.toLowerCase().split(' ').some((w) => w.startsWith(q)))
  const contains = people.filter((p) => !starts.includes(p) && p.name.toLowerCase().includes(q))
  return [...starts, ...contains].slice(0, limit)
}

/** Replace the active "@que" with "@Full Name " and return the new text and caret. */
export function insertMention(text: string, start: number, caret: number, person: Mentionable) {
  const rest = text.slice(caret)
  const insert = rest.startsWith(' ') ? `@${person.name}` : `@${person.name} `
  return { text: text.slice(0, start) + insert + rest, caret: start + insert.length + (rest.startsWith(' ') ? 1 : 0) }
}

/** Ids of people whose "@Full Name" is still in the body. */
export function mentionIdsIn(body: string, people: Mentionable[]): string[] {
  return people.filter((p) => body.includes(`@${p.name}`)).map((p) => p.id)
}

/** Split a body into plain text and mention parts for rendering. */
export function splitMentions(body: string, names: string[]): { text: string; mention: boolean }[] {
  const sorted = [...new Set(names)].filter(Boolean).sort((a, b) => b.length - a.length)
  if (!sorted.length) return [{ text: body, mention: false }]
  const escaped = sorted.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const re = new RegExp(`(@(?:${escaped.join('|')}))`, 'g')
  // split with one capture group puts the matches at odd indexes
  return body
    .split(re)
    .map((text, i) => ({ text, mention: i % 2 === 1 }))
    .filter((p) => p.text !== '')
}

/**
 * Who to suggest after an @: the project team first, then anyone else at the company once a
 * name is being typed. With nothing typed yet, only the team shows, so the list stays short.
 */
export function mentionSuggestions<T extends Mentionable>(team: T[], others: T[], query: string, limit = 8): { person: T; onTeam: boolean }[] {
  const fromTeam = filterMentionables(team, query, limit).map((person) => ({ person, onTeam: true }))
  if (!query.trim()) return fromTeam
  const fromOthers = filterMentionables(others, query, limit - fromTeam.length).map((person) => ({ person, onTeam: false }))
  return [...fromTeam, ...fromOthers]
}
