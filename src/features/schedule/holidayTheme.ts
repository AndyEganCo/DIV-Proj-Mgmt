import { CalendarDays, Egg, Flag, Flame, Leaf, Palette, PartyPopper, TreePine, type LucideIcon } from 'lucide-react'

/**
 * How a holiday looks on the team schedule. Festive holidays get a muted
 * accent color, a faint pattern and an icon; the rest stay plain. Matched on
 * the holiday's name, so holidays admins add later pick it up too.
 */
export interface HolidayTheme {
  key: 'christmas' | 'newYear' | 'thanksgiving' | 'independence' | 'diwali' | 'holi' | 'easter' | 'plain'
  /** CSS color for the accent edge, icon and tint */
  accent: string
  icon: LucideIcon
  festive: boolean
}

const THEMES: { test: RegExp; theme: HolidayTheme }[] = [
  { test: /christmas|xmas/i, theme: { key: 'christmas', accent: 'var(--holiday-winter)', icon: TreePine, festive: true } },
  { test: /new\s*year/i, theme: { key: 'newYear', accent: 'var(--holiday-gold)', icon: PartyPopper, festive: true } },
  { test: /thanksgiving/i, theme: { key: 'thanksgiving', accent: 'var(--holiday-harvest)', icon: Leaf, festive: true } },
  {
    test: /independence|july\s*4|fourth of july|republic day/i,
    theme: { key: 'independence', accent: 'var(--holiday-flag)', icon: Flag, festive: true },
  },
  { test: /diwali|deepavali/i, theme: { key: 'diwali', accent: 'var(--holiday-lights)', icon: Flame, festive: true } },
  { test: /\bholi\b/i, theme: { key: 'holi', accent: 'var(--holiday-color)', icon: Palette, festive: true } },
  { test: /easter/i, theme: { key: 'easter', accent: 'var(--holiday-spring)', icon: Egg, festive: true } },
]

const PLAIN: HolidayTheme = { key: 'plain', accent: 'var(--muted-foreground)', icon: CalendarDays, festive: false }

export function holidayTheme(label: string): HolidayTheme {
  return THEMES.find((t) => t.test.test(label))?.theme ?? PLAIN
}

/** Faint pattern per theme, drawn over the tint. Plain holidays have none. */
export function holidayPattern(theme: HolidayTheme): string | undefined {
  const c = (pct: number) => `color-mix(in oklab, ${theme.accent} ${pct}%, transparent)`
  switch (theme.key) {
    case 'christmas':
      // Light snowfall dots
      return `radial-gradient(${c(30)} 1px, transparent 1.5px) 0 0 / 10px 10px, radial-gradient(${c(22)} 1px, transparent 1.5px) 5px 5px / 10px 10px`
    case 'newYear':
    case 'diwali':
      // Small scattered sparkles
      return `radial-gradient(${c(35)} 1px, transparent 1.5px) 0 0 / 12px 9px, radial-gradient(${c(25)} 0.8px, transparent 1.3px) 6px 4px / 12px 9px`
    case 'independence':
      // Soft stripes
      return `repeating-linear-gradient(0deg, ${c(14)} 0 3px, transparent 3px 8px)`
    case 'thanksgiving':
    case 'holi':
    case 'easter':
      return `radial-gradient(${c(22)} 1.2px, transparent 1.7px) 0 0 / 11px 11px`
    default:
      return undefined
  }
}

export const HOLIDAY_SET_LABEL: Record<'US' | 'IN', string> = {
  US: 'US holidays',
  IN: 'India holidays (GCC)',
}

/**
 * Where a time off label can sit without running under a holiday drawn on top
 * of it: the first gap of at least `min` px, else the widest gap. Pixels are
 * relative to the track; the result is relative to the block.
 */
export function labelSlot(
  block: { left: number; width: number },
  covers: { left: number; width: number }[],
  min = 44,
): { left: number; width: number } {
  const end = block.left + block.width
  const cuts = covers
    .map((c) => ({ from: Math.max(block.left, c.left), to: Math.min(end, c.left + c.width) }))
    .filter((c) => c.to > c.from)
    .sort((a, b) => a.from - b.from)
  const gaps: { left: number; width: number }[] = []
  let at = block.left
  for (const c of cuts) {
    if (c.from > at) gaps.push({ left: at - block.left, width: c.from - at })
    at = Math.max(at, c.to)
  }
  if (end > at) gaps.push({ left: at - block.left, width: end - at })
  if (!gaps.length) return { left: 0, width: 0 }
  return gaps.find((g) => g.width >= min) ?? gaps.reduce((a, b) => (b.width > a.width ? b : a))
}

/** Rough width of a label in Inter at this size, close enough to choose what fits. */
export const textWidth = (text: string, fontSize: number) => text.length * fontSize * 0.53

/**
 * A name that fits in `avail` px, for blocks too narrow for the whole thing.
 * Tries, in order: the full name; without parentheses ("(Chris) (Due Dec 30)");
 * the part before the first " - " or ","; then that cut short with an ellipsis.
 * Nothing when fewer than 3 letters would show: the tooltip has the full name.
 */
export function shortLabel(label: string, avail: number, fontSize: number): string {
  // A little wider than textWidth, so CSS never has to cut the short form again
  const charPx = fontSize * 0.6
  const fits = (t: string) => t.length * charPx <= avail
  const full = label.trim()
  if (fits(full)) return full
  const noParens = full.replace(/\s*\([^)]*\)/g, '').trim() || full
  if (fits(noParens)) return noParens
  const head = noParens.split(/\s+-\s+|\s+\/\s+|,\s*/)[0].trim() || noParens
  if (fits(head)) return head
  const chars = Math.floor(avail / charPx) - 1
  if (chars < 3) return ''
  return `${head.slice(0, chars).replace(/[\s,/-]+$/, "")}\u2026`
}

/** "New Year's Day" to "New Year", "Christmas Day" to "Christmas" */
export function shortHolidayName(label: string): string {
  const short = label.replace(/('s)?\s+day$/i, '').trim()
  return short || label
}

/**
 * What a holiday block shows in `avail` px: the icon and name when there is
 * room, the short name when the full one has a word that will not fit, the
 * name without the icon when only that fits, else just the icon (the name is
 * always in the tooltip and the details).
 */
export function holidayLabelFit(
  label: string,
  avail: number,
  fontSize: number,
  lines = 2,
): { text: string; icon: boolean; iconOnly: boolean; fontSize: number } {
  // Step the type down a little, never under 10px, before giving up on the name
  for (let size = fontSize; size >= Math.min(fontSize, 10); size--) {
    const fit = fitAt(label, avail, size, lines)
    if (!fit.iconOnly) return { ...fit, fontSize: size }
  }
  return { text: label, icon: true, iconOnly: true, fontSize }
}

function fitAt(label: string, avail: number, fontSize: number, lines: number): { text: string; icon: boolean; iconOnly: boolean } {
  const iconW = fontSize + 5
  const longest = (s: string) => Math.max(...s.split(/\s+/).map((w) => textWidth(w, fontSize)))
  // Lines a label takes, with the icon in front of it
  const space = textWidth(' ', fontSize)
  const linesFor = (s: string, icon: boolean) => {
    let n = 1
    let x = icon ? iconW : 0
    for (const w of s.split(/\s+/)) {
      const ww = textWidth(w, fontSize)
      if (x > 0 && x + space + ww > avail) {
        n++
        x = ww
      } else x += (x > 0 ? space : 0) + ww
    }
    return n
  }
  const names = label === shortHolidayName(label) ? [label] : [label, shortHolidayName(label)]
  for (const icon of [true, false]) {
    for (const text of names) {
      const firstFits = !icon || textWidth(text.split(/\s+/)[0], fontSize) + iconW <= avail
      if (firstFits && longest(text) <= avail && linesFor(text, icon) <= lines) return { text, icon, iconOnly: false }
    }
  }
  // Too long for the lines it has: show what fits and let it clamp
  for (const text of names) if (longest(text) <= avail) return { text, icon: false, iconOnly: false }
  return { text: label, icon: true, iconOnly: true }
}
