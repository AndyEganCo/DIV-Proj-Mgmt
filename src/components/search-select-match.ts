/** Search logic for SearchSelect, kept apart so it can be tested without a DOM. */

export interface MatchableOption {
  /** Visible text of the option */
  text: string
  /** Extra words that should find it, for example the client or the PM */
  keywords?: string
}

export const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()

/**
 * Filters options by a typed query. Every word typed must appear somewhere in the option's text
 * or keywords, in any order, so "boca 17969" finds "HOWATLAN-0017969 Boca New Construction AVL".
 * Options whose text starts with the query, or with a word that starts with the first word typed,
 * rise to the top. Otherwise the original order is kept.
 */
export function matchOptions<T extends MatchableOption>(options: T[], query: string): T[] {
  const q = normalize(query.trim())
  if (!q) return options
  const tokens = q.split(/\s+/)
  const scored: { o: T; score: number; i: number }[] = []
  options.forEach((o, i) => {
    const text = normalize(o.text)
    const hay = `${text} ${normalize(o.keywords ?? '')}`
    if (!tokens.every((t) => hay.includes(t))) return
    const words = text.split(/[^a-z0-9]+/)
    const score = text.startsWith(q) ? 0 : words.some((w) => w.startsWith(tokens[0])) ? 1 : 2
    scored.push({ o, score, i })
  })
  return scored.sort((a, b) => a.score - b.score || a.i - b.i).map((s) => s.o)
}
