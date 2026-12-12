import { format, isValid, parse, parseISO } from 'date-fns'
import type { InboundEmail } from '../types'
import { daysPast } from '@/lib/dates'

/**
 * Rules based extraction for forwarded vendor and carrier emails. Finds the PO
 * number, vendor, carrier, tracking number, ship date and ETA with regular
 * expressions and carrier tracking formats. The real version adds an AI step
 * for emails these rules miss; the output shape stays the same.
 */

export type ExtractedFields = InboundEmail['extracted']

export interface ParsedEmail {
  from: string
  subject: string
  body: string
}

/** Split a pasted or forwarded email into from, subject and body using its header lines. */
export function parseForwardedEmail(raw: string): ParsedEmail {
  const text = raw.replace(/\r\n/g, '\n').trim()
  const header = (name: string) => text.match(new RegExp(`^\\s*${name}:\\s*(.+)$`, 'im'))?.[1].trim() ?? ''
  // Prefer the original sender inside a forward over the person who forwarded it
  const forwarded = text.split(/^-+\s*Forwarded message\s*-+$/im)
  const inner = forwarded.length > 1 ? forwarded[forwarded.length - 1] : text
  const innerHeader = (name: string) => inner.match(new RegExp(`^\\s*${name}:\\s*(.+)$`, 'im'))?.[1].trim() ?? ''
  const from = innerHeader('From') || header('From')
  const subject = (innerHeader('Subject') || header('Subject') || text.split('\n').find((l) => l.trim()) || '').replace(/^(fwd?|fw):\s*/i, '').trim()
  const body = inner
    .split('\n')
    .filter((l) => !/^\s*(From|To|Cc|Date|Sent|Subject):/i.test(l))
    .join('\n')
    .trim()
  return { from, subject, body }
}

// ---------- Carriers and tracking numbers ----------

const CARRIER_NAMES: [RegExp, string][] = [
  [/\bUPS\b|united parcel/i, 'UPS'],
  [/\bfed\s?ex\b/i, 'FedEx'],
  [/\bestes\b/i, 'Estes Freight'],
  [/\bR\s?\+\s?L\b|\bR&L\b/i, 'R+L Carriers'],
  [/\bold dominion\b|\bODFL\b/i, 'Old Dominion'],
]

export const FREIGHT_CARRIERS = ['Estes Freight', 'R+L Carriers', 'Old Dominion']

const UPS_TRACKING = /\b1Z(?:\s?[0-9A-Z]){16}\b/i
const PRO_NUMBER = /\bPRO\s*(?:#|number|no\.?)?\s*:?\s*(\d[\d-]{5,15}\d)\b/i
const LABELLED_TRACKING = /\btracking\s*(?:#|number|no\.?|id)?\s*:?\s*(\d[\d -]{6,30}\d)/i
const FEDEX_TRACKING = /\b(\d{4}\s?\d{4}\s?\d{4}(?:\s?\d{3})?(?:\s?\d{5})?)\b/

const compact = (s: string) => s.replace(/[\s-]/g, '').toUpperCase()

export function extractCarrier(text: string): string | undefined {
  if (UPS_TRACKING.test(text)) return 'UPS'
  return CARRIER_NAMES.find(([re]) => re.test(text))?.[1]
}

export function extractTrackingNumber(text: string, carrier?: string): string | undefined {
  const ups = text.match(UPS_TRACKING)
  if (ups) return compact(ups[0])
  const pro = text.match(PRO_NUMBER)
  if (pro) return compact(pro[1])
  const labelled = text.match(LABELLED_TRACKING)
  if (labelled) return compact(labelled[1])
  if (carrier === 'FedEx') {
    const fx = text.match(FEDEX_TRACKING)
    if (fx) return compact(fx[1])
  }
  return undefined
}

// ---------- PO number and vendor ----------

const PO_NUMBER = /\b(?:P\.?O\.?|purchase\s+order)\s*(?:number|no\.?|#)?\s*[-:#]?\s*(?:PO-?)?(\d{4,6})\b/i

export function extractPoNumber(text: string): string | undefined {
  const m = text.match(PO_NUMBER)
  return m ? `PO-${m[1]}` : undefined
}

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/** A known vendor named in the text, or whose name matches the sender's domain. */
export function extractVendor(text: string, from: string, vendors: string[]): string | undefined {
  const lower = text.toLowerCase()
  const named = vendors.find((v) => lower.includes(v.toLowerCase()))
  if (named) return named
  const domain = from.match(/@([a-z0-9.-]+)/i)?.[1].split('.')[0] ?? ''
  return domain ? vendors.find((v) => squash(domain).includes(squash(v)) || squash(v).includes(squash(domain))) : undefined
}

// ---------- Dates ----------

const MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?'
const WEEKDAY = '(?:(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)[a-z]*,?\\s+)?'
const DATE = `(today|tomorrow|\\d{4}-\\d{2}-\\d{2}|\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?|${WEEKDAY}${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s*\\d{4})?)`

const SHIP_LABEL = '(?:ship(?:ped)?(?:\\s+date)?(?:\\s+on)?|pick\\s?up\\s+date|picked\\s+up(?:\\s+on)?)'
const ETA_LABEL =
  '(?:(?:new\\s+)?(?:estimated|scheduled|expected|revised)\\s+delivery(?:\\s+date)?|delivery\\s+(?:date|appointment)|eta|arriv(?:es|al|ing)(?:\\s+on|\\s+by)?|deliver(?:s|y)?\\s+(?:on|by))'

/** Turn a date as written in an email into YYYY-MM-DD. Dates with no year land on or after the email date. */
export function parseEmailDate(value: string, reference: string): string | undefined {
  const v = value
    .trim()
    .replace(/^[a-z]+,?\s+(?=[a-z]{3})/i, '')
    .replace(/(\d)(st|nd|rd|th)\b/i, '$1')
    .replace(/\./g, '')
    .replace(/\s+/g, ' ')
  if (/^today$/i.test(v)) return reference
  if (/^tomorrow$/i.test(v)) return format(new Date(parseISO(reference).getTime() + 86_400_000), 'yyyy-MM-dd')
  const ref = parseISO(reference)
  const withYear = ['yyyy-MM-dd', 'M/d/yyyy', 'M/d/yy', 'MMM d, yyyy', 'MMM d yyyy', 'MMMM d, yyyy', 'MMMM d yyyy']
  for (const f of withYear) {
    const d = parse(v, f, ref)
    if (isValid(d) && d.getFullYear() > 2000) return format(d, 'yyyy-MM-dd')
  }
  for (const f of ['M/d', 'MMM d', 'MMMM d']) {
    const d = parse(v, f, ref)
    if (!isValid(d)) continue
    const iso = format(d, 'yyyy-MM-dd')
    // A month and day well before the email means next year, like a Jan 4 ETA sent in December
    return daysPast(iso, reference) > 60 ? format(new Date(d.getFullYear() + 1, d.getMonth(), d.getDate()), 'yyyy-MM-dd') : iso
  }
  return undefined
}

function labelledDate(text: string, label: string, reference: string): string | undefined {
  const re = new RegExp(`\\b${label}\\s*[:\\-]?\\s*${DATE}`, 'gi')
  // Take the last match so a revised date wins over the original one quoted above it
  const matches = [...text.matchAll(re)]
  for (const m of matches.reverse()) {
    const d = parseEmailDate(m[1], reference)
    if (d) return d
  }
  return undefined
}

export function extractShipDate(text: string, reference: string) {
  return labelledDate(text, SHIP_LABEL, reference)
}

export function extractEta(text: string, reference: string) {
  return labelledDate(text, ETA_LABEL, reference)
}

// ---------- All together ----------

/** Pull every field we can find from a vendor or carrier email. */
export function extractShipmentFields(email: ParsedEmail, opts: { vendors: string[]; receivedOn: string }): ExtractedFields {
  const text = `${email.subject}\n${email.body}`
  const carrier = extractCarrier(text)
  const out: ExtractedFields = {
    poNumber: extractPoNumber(text),
    vendor: extractVendor(text, email.from, opts.vendors),
    carrier,
    trackingNumber: extractTrackingNumber(text, carrier),
    shipDate: extractShipDate(text, opts.receivedOn),
    eta: extractEta(text, opts.receivedOn),
  }
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v)) as ExtractedFields
}
