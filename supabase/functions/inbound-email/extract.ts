// Pure text helpers for forwarded vendor emails. No Deno or browser APIs, so the app's tests
// import this file directly and the Edge Function deploys it as is.

/** D365 project number, e.g. HOWATLAN-0020648 (matches the projects.number check). */
const PROJECT_NUMBER = /\b([A-Z][A-Z0-9]{1,11}-\d{7})\b/i

/** The project number people put in the subject, upper case, or null. */
export function projectNumberIn(subject: string): string | null {
  const m = subject.match(PROJECT_NUMBER)
  return m ? m[1].toUpperCase() : null
}

export interface FoundTracking {
  number: string
  carrier: string
}

// Parcel formats only: freight PRO numbers have no fixed shape and would match any long number
const TRACKING_PATTERNS: { carrier: string; re: RegExp }[] = [
  { carrier: 'UPS', re: /\b1Z[ ]?[0-9A-Z]{3}[ ]?[0-9A-Z]{3}[ ]?[0-9A-Z]{2}[ ]?[0-9A-Z]{4}[ ]?[0-9A-Z]{3}[ ]?[0-9A-Z]\b/gi },
  { carrier: 'USPS', re: /\b(?:94|93|92|95)\d{2}[ ]?\d{4}[ ]?\d{4}[ ]?\d{4}[ ]?\d{4}[ ]?\d{2}\b/g },
  { carrier: 'USPS', re: /\b[A-Z]{2}\d{9}US\b/g },
  { carrier: 'FedEx', re: /\b96\d{20}\b/g },
]
// FedEx 12 and 15 digit numbers only count next to a tracking word, since order and phone
// numbers have the same shape
const FEDEX_NEAR_WORD = /(?:tracking|track|fedex|airbill|waybill)[^0-9]{0,40}(\d{4}[ ]?\d{4}[ ]?\d{4}(?:\d{3})?)\b/gi

/** Tracking numbers in the text, each once, with the carrier its format belongs to. */
export function trackingNumbersIn(text: string): FoundTracking[] {
  const out = new Map<string, FoundTracking>()
  const add = (raw: string, carrier: string) => {
    const number = raw.replace(/\s/g, '').toUpperCase()
    if (!out.has(number)) out.set(number, { number, carrier })
  }
  for (const { carrier, re } of TRACKING_PATTERNS) for (const m of text.matchAll(re)) add(m[0], carrier)
  for (const m of text.matchAll(FEDEX_NEAR_WORD)) add(m[1], 'FedEx')
  return [...out.values()].slice(0, 20)
}

// "PO 4501", "PO# 0012345", "P.O. Number: PO-0012345", "Purchase order 0012345"
const PO_NUMBER = /\b(?:P\.?O\.?|purchase\s+order)\s*(?:number|no\.?|num|#)?\s*[:#-]?\s*((?:PO-?)?[A-Z0-9]*\d[A-Z0-9-]{2,24})\b/gi

/** PO numbers in the text, as written (PO-0012345 or 0012345), each once. */
export function poNumbersIn(text: string): string[] {
  const out = new Set<string>()
  for (const m of text.matchAll(PO_NUMBER)) {
    let n = m[1].replace(/-+$/, '').toUpperCase()
    // "PO-000333267" as written: keep the PO- the keyword took
    if (!n.startsWith('PO') && /^PO-$/i.test(m[0].slice(0, m[0].length - m[1].length).replace(/\s/g, ''))) n = `PO-${n}`
    if (n.length >= 3 && n.length <= 30) out.add(n)
  }
  return [...out].slice(0, 20)
}

/** PO numbers written as PO-0012345: the ones the receiver adds to the project by itself. */
export function surePoNumbers(text: string): string[] {
  return poNumbersIn(text).filter((n) => /^PO-\d{4,}$/.test(n))
}

const OWN_DOMAIN = 'onediversified.com'
// Big mail hosts say nothing about the company
const FREE_MAIL = new Set(['gmail', 'outlook', 'hotmail', 'yahoo', 'icloud', 'aol', 'live', 'msn', 'comcast', 'att'])

/**
 * The vendor, from the first outside address in the forwarded chain ("From: Pat <pat@shure.com>"
 * gives Shure). Null when everyone in the chain is Diversified or uses a free mail host.
 */
export function vendorIn(text: string): string | null {
  // A vendor's reply has them on From. A PO Diversified sent has them on To, so look there next.
  for (const field of ['From', 'To']) {
    const lines = text.matchAll(new RegExp(`^\\s*${field}:([^\\n]*)`, 'gim'))
    for (const line of lines) {
      for (const m of line[1].matchAll(/[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g)) {
        const domain = m[1].toLowerCase()
        if (domain === OWN_DOMAIN || domain.endsWith(`.${OWN_DOMAIN}`) || domain.endsWith('diversifiedus.com')) continue
        const parts = domain.split('.')
        const name = parts.length > 2 && ['co', 'com', 'org', 'net'].includes(parts[parts.length - 2]) ? parts[parts.length - 3] : parts[parts.length - 2]
        if (!name || FREE_MAIL.has(name)) continue
        return name.length <= 4 ? name.toUpperCase() : name[0].toUpperCase() + name.slice(1)
      }
    }
  }
  return null
}

/** Does a PO number found in an email name this PO? Ignores a PO- prefix and leading zeros. */
export function samePoNumber(found: string, po: string): boolean {
  const norm = (s: string) => s.toUpperCase().replace(/^P\.?O\.?[-\s#]*/, '').replace(/[\s-]/g, '').replace(/^0+/, '')
  const a = norm(found)
  return a.length > 0 && a === norm(po)
}

/** Plain text from an HTML email body, for when the email has no text part. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|head)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6]|table)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** The bare address from a From value like "Pat Moore <pat@x.com>". */
export function bareAddress(from: string): string {
  const m = from.match(/<([^>]+)>/)
  return (m ? m[1] : from).trim().toLowerCase()
}

/** A file name safe for a Storage path. */
export function safeFileName(name: string): string {
  const cleaned = name.normalize('NFKD').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[._]+/, '').slice(-100)
  return cleaned || 'attachment'
}
