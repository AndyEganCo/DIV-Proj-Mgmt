import { addDays, format, nextDay, parseISO, type Day } from 'date-fns'
import type { IssuePriority } from '../types'

/**
 * Voice to issue. Turns what an installer said into issue fields: a short
 * title, the room, the system, priority, who it is for and when it is due.
 * Plain rules for now so it runs offline; a speech model can replace the
 * parser later with the same input and output.
 */

export interface SpokenContext {
  today: string
  locations: { id: string; room: string }[]
  systems: string[]
  activityAreas: string[]
  people: { id: string; name: string }[]
}

export interface SpokenIssue {
  title: string
  description: string
  locationId: string
  system: string
  activityArea: string
  priority: IssuePriority
  dueDate: string
  assigneeId: string
  /** Field names the parser filled, for the "filled from voice" hint */
  filled: string[]
}

const SYSTEM_WORDS: [RegExp, string, string][] = [
  [/\b(dsp|audio processor|tesira|q-?sys)\b/i, 'Audio DSP', 'Audio Systems'],
  [/\b(intercom|comms|clear-?com|beltpack)\b/i, 'Intercom', 'Audio Systems'],
  [/\b(speakers?|loudspeakers?|pa|subs?|line array)\b/i, 'PA / Loudspeakers', 'Audio Systems'],
  [/\b(cameras?|ptz)\b/i, 'Cameras', 'Broadcast & Streaming'],
  [/\b(stream|streaming|encoders?)\b/i, 'Streaming Encoders', 'Broadcast & Streaming'],
  [/\b(led wall|video wall|display wall)\b/i, 'Display Walls', 'Display & Projection'],
  [/\b(switcher|router|video switch\w*|nvx)\b/i, 'Video Switching', 'Video Routing & Switching'],
  [/\b(lighting|lights|dmx|fixtures?)\b/i, 'Lighting Control', 'Lighting & Rigging'],
  [/\b(touch ?panel|crestron|control system|control processor)\b/i, 'Control System', 'Control Systems'],
  [/\b(network|vlan|dante|switch port|poe)\b/i, 'Network', 'Network & IT'],
]

const DAYS: Record<string, Day> = { sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 }

const FILLER = /^(ok(ay)?|so|um+|uh+|hey|alright|yeah)[,\s]+/i
const LEAD_IN = /^(there'?s|there is|we'?ve got|we have|i'?ve got|i have|found|i found|looks like|new issue,?|log an issue,?)\s+(an?\s+|the\s+)?/i

function priorityOf(text: string): IssuePriority {
  if (/\b(critical|urgent|emergency|show ?stopper|asap)\b/i.test(text)) return 'Critical'
  if (/\bhigh priority\b|\bhigh\b(?= priority)|\bblocking\b/i.test(text)) return 'High'
  if (/\blow priority\b|\bnot urgent\b|\bwhen (you|we) get a chance\b/i.test(text)) return 'Low'
  return 'Medium'
}

function dueOf(text: string, today: string): string {
  const t = parseISO(today)
  if (/\b(today|end of day|eod)\b/i.test(text)) return today
  if (/\btomorrow\b/i.test(text)) return format(addDays(t, 1), 'yyyy-MM-dd')
  if (/\bnext week\b/i.test(text)) return format(addDays(t, 7), 'yyyy-MM-dd')
  const inDays = text.match(/\bin (\d+|two|three|four|five) days\b/i)
  if (inDays) {
    const n = Number(inDays[1]) || { two: 2, three: 3, four: 4, five: 5 }[inDays[1].toLowerCase() as 'two'] || 0
    return format(addDays(t, n), 'yyyy-MM-dd')
  }
  const day = text.match(/\b(?:by|before|on|this|next)\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i)
  if (day) return format(nextDay(t, DAYS[day[1].toLowerCase()]), 'yyyy-MM-dd')
  return ''
}

function personOf(text: string, people: SpokenContext['people']): string {
  const m = text.match(/\b(?:assign (?:it |this )?to|for|tell|ask|give (?:it|this) to)\s+([a-z]+)/i)
  if (!m) return ''
  const first = m[1].toLowerCase()
  return people.find((p) => p.name.toLowerCase().split(' ')[0] === first)?.id ?? ''
}

function roomOf(text: string, locations: SpokenContext['locations']): string {
  const lower = text.toLowerCase()
  // Longest room name first, so "FOH Booth" wins over "FOH"
  const sorted = [...locations].sort((a, b) => b.room.length - a.room.length)
  return sorted.find((l) => lower.includes(l.room.toLowerCase()))?.id ?? ''
}

/** The first sentence, cleaned up into a title under 90 characters */
export function titleFrom(text: string): string {
  let first = text.trim().split(/(?<=[.!?])\s+/)[0] ?? ''
  first = first
    .replace(FILLER, '')
    .replace(LEAD_IN, '')
    .replace(/[.!?]+$/, '')
    .trim()
  // Drop trailing routing words that belong in other fields
  first = first.replace(/,?\s*(high priority|low priority|critical|urgent|by (tomorrow|today|\w+day)|assign (it |this )?to \w+).*$/i, '').trim()
  if (first.length > 90) first = `${first.slice(0, 87).replace(/\s+\S*$/, '')}...`
  return first.charAt(0).toUpperCase() + first.slice(1)
}

export function parseSpokenIssue(transcript: string, ctx: SpokenContext): SpokenIssue {
  const text = transcript.trim()
  const filled: string[] = []
  const title = titleFrom(text)
  if (title) filled.push('title')
  const locationId = roomOf(text, ctx.locations)
  if (locationId) filled.push('locationId')
  let system = ''
  let activityArea = ''
  for (const [re, sys, area] of SYSTEM_WORDS) {
    if (re.test(text)) {
      if (ctx.systems.includes(sys)) system = sys
      if (ctx.activityAreas.includes(area)) activityArea = area
      break
    }
  }
  if (system) filled.push('system')
  if (activityArea) filled.push('activityArea')
  const priority = priorityOf(text)
  if (priority !== 'Medium') filled.push('priority')
  const dueDate = dueOf(text, ctx.today)
  if (dueDate) filled.push('dueDate')
  const assigneeId = personOf(text, ctx.people)
  if (assigneeId) filled.push('assigneeId')
  return { title, description: text, locationId, system, activityArea, priority, dueDate, assigneeId, filled }
}

/** What the demo "hears" when the browser has no speech recognition */
export const SAMPLE_TRANSCRIPT =
  'Okay, there is a buzz on the left main speakers in the Main Auditorium when the lighting dimmers come up. High priority, we need it fixed by Friday. Assign it to Wes.'
