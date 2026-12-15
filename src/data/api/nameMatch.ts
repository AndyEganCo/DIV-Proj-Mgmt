import type { User } from '../types'

/**
 * Matches a name as D365 writes it ("Daniel Stephen Shivener") to a hub profile ("Dan Shivener").
 * Last names must be the same; first names must be the same, a known nickname pair, or one a
 * clear short form of the other (Dan, Daniel). A middle name in D365 may also be the name the
 * person goes by, and so may the initials of the given names (Brian K Beard, BK Beard). When more than one person fits, or nobody does, there is no match: the caller
 * reports the name rather than guessing.
 */

/** Groups of first names that are the same person. Lower case. */
const NICKNAMES: string[][] = [
  ['daniel', 'dan', 'danny'],
  ['michael', 'mike', 'mikey'],
  ['william', 'will', 'bill', 'billy', 'liam'],
  ['robert', 'rob', 'bob', 'bobby', 'robbie'],
  ['james', 'jim', 'jimmy', 'jamie'],
  ['thomas', 'tom', 'tommy'],
  ['christopher', 'chris'],
  ['matthew', 'matt'],
  ['stephen', 'steven', 'steve'],
  ['jonathan', 'jon', 'john', 'johnny', 'jack'],
  ['joseph', 'joe', 'joey'],
  ['richard', 'rick', 'rich', 'dick'],
  ['edward', 'ed', 'eddie', 'ted'],
  ['anthony', 'tony'],
  ['andrew', 'andy', 'drew'],
  ['benjamin', 'ben'],
  ['nicholas', 'nick'],
  ['nathaniel', 'nathan', 'nate'],
  ['samuel', 'sam'],
  ['alexander', 'alex'],
  ['alexandra', 'alex', 'alexis'],
  ['zachary', 'zach', 'zack'],
  ['joshua', 'josh'],
  ['gregory', 'greg'],
  ['jeffrey', 'jeff'],
  ['kenneth', 'ken', 'kenny'],
  ['timothy', 'tim'],
  ['patrick', 'pat'],
  ['peter', 'pete'],
  ['charles', 'charlie', 'chuck'],
  ['david', 'dave'],
  ['douglas', 'doug'],
  ['ronald', 'ron'],
  ['donald', 'don'],
  ['raymond', 'ray'],
  ['lawrence', 'larry'],
  ['jennifer', 'jen', 'jenny'],
  ['elizabeth', 'liz', 'beth', 'betsy', 'eliza'],
  ['katherine', 'catherine', 'kate', 'katie', 'kathy', 'cathy'],
  ['margaret', 'meg', 'maggie', 'peggy'],
  ['rebecca', 'becca', 'becky'],
  ['stephanie', 'steph'],
  ['jessica', 'jess'],
  ['victoria', 'vicky', 'tori'],
  ['susan', 'sue', 'susie'],
  ['deborah', 'debra', 'deb', 'debbie'],
  ['abigail', 'abby'],
  ['kimberly', 'kim'],
  ['elijah', 'eli'],
  ['jacques', 'jack'],
]

const NICK_GROUPS = new Map<string, Set<number>>()
NICKNAMES.forEach((group, i) => group.forEach((n) => NICK_GROUPS.set(n, (NICK_GROUPS.get(n) ?? new Set()).add(i))))

const SUFFIXES = new Set(['jr', 'sr', 'ii', 'iii', 'iv'])

/** Name words: lower case letters only, suffixes dropped. "O'Neill" stays one word. */
export function nameWords(name: string | null | undefined): string[] {
  return (name ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’.]/g, '')
    .split(/[^a-z-]+/)
    .filter((w) => w && !SUFFIXES.has(w))
}

/** Two first names that can be the same person. */
export function sameFirstName(a: string, b: string): boolean {
  if (!a || !b) return false
  if (a === b) return true
  const ga = NICK_GROUPS.get(a)
  const gb = NICK_GROUPS.get(b)
  if (ga && gb && [...ga].some((g) => gb.has(g))) return true
  // A short form spelled as the start of the long one: Dan, Daniel. Three letters at least.
  const [short, long] = a.length <= b.length ? [a, b] : [b, a]
  return short.length >= 3 && long.startsWith(short)
}

export type NameMatch<U> = { kind: 'match'; user: U } | { kind: 'none' } | { kind: 'ambiguous'; users: U[] }

/** Finds the one active person a D365 name means. */
export function matchPersonByName<U extends Pick<User, 'id' | 'name'> & { deactivated?: boolean }>(name: string | null | undefined, users: U[]): NameMatch<U> {
  const words = nameWords(name)
  if (words.length < 2) return { kind: 'none' }
  const last = words[words.length - 1]
  const given = words.slice(0, -1)
  const active = users.filter((u) => !u.deactivated)
  const full = words.join(' ')
  const exact = active.filter((u) => nameWords(u.name).join(' ') === full)
  if (exact.length === 1) return { kind: 'match', user: exact[0] }
  const fits = (u: U, firsts: string[]) => {
    const w = nameWords(u.name)
    if (w.length < 2 || w[w.length - 1] !== last) return false
    return firsts.some((g) => sameFirstName(g, w[0]))
  }
  // The first name first; a middle name only when the first name finds nobody
  for (const firsts of [[given[0]], given.slice(1)]) {
    if (!firsts.length) continue
    const found = active.filter((u) => fits(u, firsts))
    if (found.length === 1) return { kind: 'match', user: found[0] }
    if (found.length > 1) return { kind: 'ambiguous', users: found }
  }
  // Last, people who go by their initials: Brian K Beard is BK Beard
  if (given.length >= 2) {
    const initials = given.map((g) => g[0]).join('')
    const found = active.filter((u) => {
      const w = nameWords(u.name)
      return w.length === 2 && w[1] === last && w[0] === initials
    })
    if (found.length === 1) return { kind: 'match', user: found[0] }
    if (found.length > 1) return { kind: 'ambiguous', users: found }
  }
  return { kind: 'none' }
}
