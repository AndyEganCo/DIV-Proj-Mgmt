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

/**
 * What can follow the @ and still tag someone: their full name, or the start of it down to the
 * first name, so "@Adrian Kowalski" can be cut back to "@Adrian" and Adrian stays tagged.
 */
export function mentionLabels(name: string): string[] {
  const words = name.trim().split(/\s+/).filter(Boolean)
  return words.map((_, i) => words.slice(0, i + 1).join(' ')).reverse()
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** True when "@label" is in the body and not just the start of a longer word. */
function hasMention(body: string, label: string) {
  return new RegExp(`(^|[^\\p{L}\\p{N}_])@${escapeRe(label)}(?![\\p{L}\\p{N}_])`, 'u').test(body)
}

/**
 * Ids of the people tagged in a body. People picked from the list stay tagged while their full
 * name or a shortened form of it ("@Adrian") is still there. Anyone else counts only when their
 * full name was typed out.
 */
export function mentionIdsIn(body: string, people: Mentionable[], picked: Mentionable[] = []): string[] {
  const ids = new Set<string>()
  for (const p of picked) if (mentionLabels(p.name).some((l) => hasMention(body, l))) ids.add(p.id)
  for (const p of people) if (p.name && hasMention(body, p.name)) ids.add(p.id)
  return [...ids]
}

/** Split a body into plain text and mention parts for rendering. Pass every label a mention may use. */
export function splitMentions(body: string, names: string[]): { text: string; mention: boolean }[] {
  const sorted = [...new Set(names)].filter(Boolean).sort((a, b) => b.length - a.length)
  if (!sorted.length) return [{ text: body, mention: false }]
  const re = new RegExp(`(@(?:${sorted.map(escapeRe).join('|')})(?![\\p{L}\\p{N}_]))`, 'gu')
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
