import { latency, read } from '../store'
import type { DemoDatabase, Id, IssueStatus } from '../types'
import { isClosed, issueNumber } from './issues'
import { projectRefOf } from '@/lib/projectRef'

/**
 * Global search (Cmd K). One call finds projects, issues, documents, POs,
 * shipments by tracking number and people. Exact id matches (an issue number,
 * PO number or tracking number) rank above loose text matches.
 */

export type SearchKind = 'issue' | 'project' | 'document' | 'po' | 'shipment' | 'person'

export interface SearchResult {
  kind: SearchKind
  id: Id
  /** The id people say out loud: HOWATLAN-0021142 T-0012, PO-4501, a tracking number */
  ref: string
  title: string
  subtitle: string
  link: string
  score: number
  status?: IssueStatus
}

export interface SearchGroup {
  kind: SearchKind
  label: string
  results: SearchResult[]
  /** Matches before the per group limit */
  total: number
}

export interface SearchResponse {
  query: string
  total: number
  groups: SearchGroup[]
}

export const SEARCH_GROUP_LABEL: Record<SearchKind, string> = {
  issue: 'Issues',
  project: 'Projects',
  document: 'Documents',
  po: 'Purchase orders',
  shipment: 'Shipments',
  person: 'People',
}

const KIND_ORDER: SearchKind[] = ['issue', 'project', 'document', 'po', 'shipment', 'person']

/** Lowercase with everything but letters and digits removed: "PO-4501" and "po 4501" compare equal. */
const compact = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

export interface IssueRef {
  /** Project number as typed, e.g. HOWATLAN-0021142 (or a legacy P-1042). Absent for a bare T-0012. */
  projectCode?: string
  seq: number
}

/**
 * Read an issue number the way people type it:
 * T-0012, T12, HOWATLAN-0021142 T-0012, HOWATLAN-0021142-012, and the old P-1042-012 form.
 */
export function parseIssueRef(input: string): IssueRef | null {
  const q = input.trim().toUpperCase()
  const withNumber = /^([A-Z0-9]{3,}-\d{5,8})\s*(?:[-\s]\s*T?-?|T-?)(\d{1,5})$/.exec(q)
  if (withNumber) return { projectCode: withNumber[1], seq: Number(withNumber[2]) }
  const withProject = /^P-?(\d+)\s*(?:[-\s]\s*T?-?|T-?)(\d{1,5})$/.exec(q)
  if (withProject) return { projectCode: `P-${withProject[1]}`, seq: Number(withProject[2]) }
  const bare = /^T-?(\d{1,5})$/.exec(q)
  if (bare) return { seq: Number(bare[1]) }
  return null
}

interface Query {
  raw: string
  compact: string
  tokens: string[]
}

function toQuery(q: string): Query {
  const raw = q.trim().toLowerCase()
  return { raw, compact: compact(raw), tokens: raw.split(/\s+/).filter(Boolean) }
}

/**
 * Score one record. ids are short codes (numbers, tracking), text is everything
 * else worth matching. 0 means no match: every word typed must appear somewhere.
 */
export function scoreMatch(q: Query, ids: string[], text: string[]): number {
  if (!q.compact) return 0
  const idKeys = ids.filter(Boolean).map(compact)
  if (idKeys.some((k) => k === q.compact)) return 100
  if (idKeys.some((k) => k.startsWith(q.compact))) return 80
  if (q.compact.length >= 3 && idKeys.some((k) => k.includes(q.compact))) return 60

  const hay = [...ids, ...text].filter(Boolean).join(' ').toLowerCase()
  const hayCompact = compact(hay)
  const found = q.tokens.every((t) => hay.includes(t) || (compact(t).length > 0 && hayCompact.includes(compact(t))))
  if (!found) return 0
  const title = (text[0] ?? '').toLowerCase()
  let score = 20
  if (title.startsWith(q.raw)) score += 20
  else if (title.includes(q.raw)) score += 10
  for (const t of q.tokens) if (new RegExp(`(^|[^a-z0-9])${escapeRegExp(t)}`).test(hay)) score += 3
  return score
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Pure search over a database snapshot. searchEverything wraps this. */
export function searchDatabase(db: DemoDatabase, input: string, limitPerGroup = 5): SearchResponse {
  const q = toQuery(input)
  if (!q.compact) return { query: input, total: 0, groups: [] }

  const projectById = new Map(db.projects.map((p) => [p.id, p]))
  const orgById = new Map(db.organizations.map((o) => [o.id, o]))
  const codeOf = (projectId: Id) => projectById.get(projectId)?.code ?? ''
  const results: SearchResult[] = []
  const issueRef = parseIssueRef(input)

  for (const i of db.issues) {
    const code = codeOf(i.projectId)
    const ref = `${code} ${issueNumber(i.seq)}`
    let score = 0
    if (issueRef && issueRef.seq === i.seq) {
      if (!issueRef.projectCode) score = 90
      else if (issueRef.projectCode === code.toUpperCase() || issueRef.projectCode === projectById.get(i.projectId)?.key) score = 120
    }
    if (!score) {
      score = scoreMatch(q, [ref, `${code}-${String(i.seq).padStart(3, '0')}`, issueNumber(i.seq)], [i.title, i.system, i.activityArea, ...i.tags])
      // A bare number reads as an issue number too, after exact id hits
      if (!score && /^\d{1,5}$/.test(q.raw) && Number(q.raw) === i.seq) score = 50
    }
    if (!score) continue
    if (isClosed(i.status)) score -= 15
    results.push({
      kind: 'issue',
      id: i.id,
      ref,
      title: i.title,
      subtitle: projectById.get(i.projectId)?.name ?? '',
      link: `/projects/${projectRefOf(i.projectId)}/issues/${i.id}`,
      score,
      status: i.status,
    })
  }

  for (const p of db.projects) {
    const client = orgById.get(p.clientOrgId)?.name ?? ''
    const score = scoreMatch(q, [p.code, p.number], [p.name, client, p.siteAddress, p.region])
    if (score)
      results.push({ kind: 'project', id: p.id, ref: p.code, title: p.name, subtitle: client, link: `/projects/${projectRefOf(p.id)}`, score })
  }

  for (const d of db.documents) {
    const code = codeOf(d.projectId)
    const rev = db.revisions.find((r) => r.id === d.currentRevisionId)
    const score = scoreMatch(q, [d.number], [d.title, d.type, code])
    if (score)
      results.push({
        kind: 'document',
        id: d.id,
        ref: d.number,
        title: d.title,
        subtitle: [code, d.type, rev ? `Rev ${rev.label}` : null].filter(Boolean).join(' · '),
        link: `/projects/${projectRefOf(d.projectId)}/documents/${d.id}`,
        score,
      })
  }

  for (const po of db.purchaseOrders) {
    const code = codeOf(po.projectId)
    const score = scoreMatch(q, [po.number], [po.vendor, code])
    if (score)
      results.push({
        kind: 'po',
        id: po.id,
        ref: po.number,
        title: po.vendor,
        subtitle: `${code} · ${projectById.get(po.projectId)?.name ?? ''}`,
        link: `/projects/${projectRefOf(po.projectId)}/shipping`,
        score,
      })
  }

  const poById = new Map(db.purchaseOrders.map((po) => [po.id, po]))
  for (const s of db.shipments) {
    if (!s.trackingNumber) continue
    const po = (s.poId ? poById.get(s.poId) : undefined)
    // Tracking numbers are long digit strings: only match on the number itself, from 4 characters
    if (q.compact.length < 4) continue
    const score = scoreMatch(q, [s.trackingNumber], [])
    if (score && po)
      results.push({
        kind: 'shipment',
        id: s.id,
        ref: s.trackingNumber,
        title: `${s.carrier} · ${s.status}`,
        subtitle: `${po.number} · ${po.vendor} · ${codeOf(po.projectId)}`,
        link: `/projects/${projectRefOf(po.projectId)}/shipping`,
        score,
      })
  }

  for (const u of db.users) {
    const score = scoreMatch(q, [], [u.name, u.title, u.email, u.region])
    if (score)
      results.push({
        kind: 'person',
        id: u.id,
        ref: '',
        title: u.name,
        subtitle: `${u.title} · ${u.region}`,
        link: `/schedule?q=${encodeURIComponent(u.name)}`,
        score,
      })
  }

  const groups: SearchGroup[] = KIND_ORDER.map((kind) => {
    const hits = results.filter((r) => r.kind === kind).sort((a, b) => b.score - a.score || a.ref.localeCompare(b.ref, undefined, { numeric: true }))
    return { kind, label: SEARCH_GROUP_LABEL[kind], results: hits.slice(0, limitPerGroup), total: hits.length }
  })
    .filter((g) => g.total > 0)
    // The group holding the best match goes first, so an exact PO or issue number lands on top
    .sort((a, b) => b.results[0].score - a.results[0].score || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind))

  return { query: input, total: results.length, groups }
}

/** Search every project, issue, document, PO, shipment and person. */
export async function searchEverything(q: string, opts: { limitPerGroup?: number } = {}): Promise<SearchResponse> {
  await latency()
  return searchDatabase(read(), q, opts.limitPerGroup ?? 5)
}
