import { daysPast, formatDate, todayISO } from '@/lib/dates'
import { latency, read } from '../store'
import type { DemoDatabase, Id, Issue, PartyRef } from '../types'
import { rankFreePeople, type FreePerson } from './capacity'
import { compareToldVsSold, type ToldVsSoldRow } from './d365'
import { isClosed, issueNumber } from './issues'
import { highOpenRisks } from './risks'
import { createRfi, isRfiOpen } from './rfis'
import { isArrived, shipmentLateness } from './shipping'
import { suggestRequestDates } from './requests'
import { milestoneState } from './statusReports'
import { joinParts } from '@/lib/utils'

/**
 * The quiet assistant. In the demo every answer is built from project data by
 * rules, so it is instant and repeatable. The real version sends the same
 * context to a language model and shows the draft the same way: a suggestion
 * a person checks and edits before anything is sent or saved.
 */

const STAGE_WORDS: Record<string, string> = {
  handoff: 'in sales handoff',
  engineering: 'in engineering',
  procurement: 'in procurement',
  install: 'in install',
  commissioning: 'in commissioning',
  closeout: 'in closeout',
}

const money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

// ---------- Project summary ----------

export interface AssistantSummary {
  paragraph: string
  /** Short lines the paragraph was built from, so a reader can check it */
  facts: string[]
  /** What the assistant would do next */
  nextSteps: string[]
}

export function buildProjectSummary(db: DemoDatabase, projectId: Id, today = todayISO()): AssistantSummary {
  const p = db.projects.find((x) => x.id === projectId)
  if (!p) throw new Error('Project not found')
  const issues = db.issues.filter((i) => i.projectId === projectId && !isClosed(i.status))
  const pastDue = issues.filter((i) => i.dueDate && daysPast(i.dueDate, today) > 0)
  const critical = issues.filter((i) => i.priority === 'Critical')
  const waiting = issues.filter((i) => i.status === 'Waiting on Info')
  const lateGear = db.shipments.filter((s) => {
    const po = db.purchaseOrders.find((x) => x.id === s.poId)
    return po?.projectId === projectId && !isArrived(s.status) && shipmentLateness(s, po.neededBy, today).late
  })
  const risks = highOpenRisks(db, projectId)
  const rfis = (db.rfis ?? []).filter((r) => r.projectId === projectId && isRfiOpen(r.status))
  const milestones = db.milestones.filter((m) => m.projectId === projectId).sort((a, b) => a.sortOrder - b.sortOrder)
  const behind = milestones.filter((m) => milestoneState(m, today) === 'Behind')
  const next = milestones.find((m) => m.percentComplete < 100)

  const sentences: string[] = []
  sentences.push(`${p.name} is ${STAGE_WORDS[p.stage] ?? p.stage}, with substantial completion set for ${formatDate(p.substantialCompletion)}.`)
  if (issues.length === 0) sentences.push('There are no open issues.')
  else {
    const parts = [`${plural(issues.length, 'open issue')}`]
    if (pastDue.length) parts.push(`${pastDue.length} past due`)
    if (critical.length) parts.push(`${critical.length} critical`)
    sentences.push(`The team is working ${parts.join(', ')}.`)
  }
  if (behind.length) sentences.push(`${behind.map((m) => m.name).join(' and ')} ${behind.length === 1 ? 'is' : 'are'} behind the baseline.`)
  else if (next) sentences.push(`Next up is ${next.name}, due ${formatDate(next.target)} and ${next.percentComplete}% done.`)
  const watch: string[] = []
  if (lateGear.length) watch.push(plural(lateGear.length, 'late shipment'))
  if (risks.length) watch.push(plural(risks.length, 'high risk'))
  if (rfis.length) watch.push(plural(rfis.length, 'open RFI'))
  if (watch.length) sentences.push(`Watch ${watch.join(', ')}.`)
  else sentences.push('Gear, risks and RFIs look clear.')

  const facts = [
    `${issues.length} open issues, ${pastDue.length} past due, ${critical.length} critical, ${waiting.length} waiting on info`,
    `${milestones.length} milestones, ${behind.length} behind`,
    `${lateGear.length} late shipments`,
    `${risks.length} high risks, ${rfis.length} open RFIs`,
  ]
  const nextSteps: string[] = []
  const oldest = [...pastDue].sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''))[0]
  if (oldest) nextSteps.push(`Chase ${issueNumber(oldest.seq)} ${oldest.title}, ${daysPast(oldest.dueDate!, today)} days past due.`)
  if (lateGear.length) nextSteps.push('Call the vendor on the late gear and confirm a new ship date.')
  if (waiting.length) nextSteps.push(`Get answers on ${plural(waiting.length, 'issue')} waiting on info, or turn them into RFIs.`)
  if (risks[0]) nextSteps.push(`Review the mitigation for "${risks[0].title}".`)
  if (!nextSteps.length) nextSteps.push('Send the client their weekly update.')
  return { paragraph: sentences.join(' '), facts, nextSteps: nextSteps.slice(0, 3) }
}

export async function summarizeProject(projectId: Id): Promise<AssistantSummary> {
  await latency()
  return buildProjectSummary(read(), projectId)
}

// ---------- BOM vs IR check ----------

export type MismatchAction = 'Raise a CO' | 'Check the design' | 'Release extra gear'

export interface BomIrFinding extends ToldVsSoldRow {
  action: MismatchAction
  why: string
  /** Best known unit sell price, from this IR or another project's */
  price: number | null
}

export interface BomIrCheck {
  bomLabel: string | null
  findings: BomIrFinding[]
  matches: number
  /** Sell value of gear on the BOM that is not sold */
  unsoldValue: number
  headline: string
}

function knownPrice(db: DemoDatabase, partNumber: string): number | null {
  const key = partNumber.trim().toLowerCase()
  return db.itemRequirements.find((l) => l.partNumber.trim().toLowerCase() === key && l.unitPrice > 0)?.unitPrice ?? null
}

export function buildBomIrCheck(db: DemoDatabase, projectId: Id): BomIrCheck {
  const bomDoc = db.documents.find((d) => d.projectId === projectId && d.type === 'BOM')
  const rev = db.revisions.find((r) => r.id === bomDoc?.currentRevisionId)
  const result = compareToldVsSold(
    rev?.bomLines ?? [],
    db.itemRequirements.filter((l) => l.projectId === projectId),
  )
  const findings: BomIrFinding[] = result.differences.map((r) => {
    const price = r.unitPrice ?? knownPrice(db, r.partNumber)
    if (r.state === 'BOM only') return { ...r, price, action: 'Raise a CO', why: `On the BOM ${r.bomQty}, not sold in D365.` }
    if (r.state === 'More on BOM') return { ...r, price, action: 'Raise a CO', why: `BOM needs ${r.bomQty}, IR has ${r.irQty}. ${r.diff} short.` }
    if (r.state === 'IR only')
      return { ...r, price, action: 'Check the design', why: `Sold ${r.irQty} but not on the BOM. Add it to the drawings or cancel the line.` }
    return { ...r, price, action: 'Release extra gear', why: `IR has ${r.irQty}, BOM needs ${r.bomQty}. ${-r.diff} extra.` }
  })
  const unsoldValue = findings.filter((f) => f.diff > 0).reduce((s, f) => s + f.diff * (f.price ?? 0), 0)
  const cos = findings.filter((f) => f.action === 'Raise a CO').length
  const headline = !rev
    ? 'There is no BOM on this project to check.'
    : findings.length === 0
      ? `The BOM ${rev.label} and the IR match line for line.`
      : `${plural(findings.length, 'line')} differ between the BOM ${rev.label} and the IR. ${cos ? `${cos === 1 ? '1 line needs' : `${cos} lines need`} a CO, about ${money(unsoldValue)} sell.` : 'Nothing needs a CO.'}`
  return { bomLabel: rev?.label ?? null, findings, matches: result.matches, unsoldValue: Math.round(unsoldValue * 100) / 100, headline }
}

export async function checkBomAgainstIr(projectId: Id): Promise<BomIrCheck> {
  await latency()
  return buildBomIrCheck(read(), projectId)
}

// ---------- Change order draft ----------

export interface ChangeOrderDraft {
  title: string
  reason: string
  lines: { partNumber: string; description: string; qty: number; unitPrice: number | null; ext: number | null }[]
  total: number
  /** Lines with no known price that sales must price */
  unpriced: number
  text: string
}

export function buildAssistantCoDraft(db: DemoDatabase, projectId: Id): ChangeOrderDraft {
  const p = db.projects.find((x) => x.id === projectId)
  if (!p) throw new Error('Project not found')
  const check = buildBomIrCheck(db, projectId)
  const lines = check.findings
    .filter((f) => f.action === 'Raise a CO')
    .map((f) => ({
      partNumber: f.partNumber,
      description: `${f.manufacturer} ${f.description}`.trim(),
      qty: f.diff,
      unitPrice: f.price,
      ext: f.price === null ? null : Math.round(f.diff * f.price * 100) / 100,
    }))
  const total = Math.round(lines.reduce((s, l) => s + (l.ext ?? 0), 0) * 100) / 100
  const unpriced = lines.filter((l) => l.unitPrice === null).length
  const title = lines.length ? `Equipment added in design, ${p.code}` : `No change order needed, ${p.code}`
  const reason = lines.length
    ? `During engineering the design for ${p.name} added equipment that was not part of the signed scope. This change order adds ${plural(lines.length, 'line')} so the gear can be ordered and installed.`
    : 'The BOM and the sold equipment match. There is nothing to add.'
  const text = [
    title,
    '',
    reason,
    '',
    ...lines.map((l) => `${l.qty} x ${l.partNumber} ${l.description}: ${l.ext === null ? 'price TBD' : money(l.ext)}`),
    ...(lines.length ? ['', `Total ${money(total)}${unpriced ? `, plus ${plural(unpriced, 'line')} to price` : ''}. Labor not included.`] : []),
  ].join('\n')
  return { title, reason, lines, total, unpriced, text }
}

export async function draftChangeOrder(projectId: Id): Promise<ChangeOrderDraft> {
  await latency()
  return buildAssistantCoDraft(read(), projectId)
}

// ---------- RFI draft ----------

export interface RfiDraft {
  issueId: Id
  subject: string
  question: string
  proposal: string
  assignedTo: PartyRef | null
  assignedToName: string
}

export function buildAssistantRfiDraft(db: DemoDatabase, issue: Issue): RfiDraft {
  const p = db.projects.find((x) => x.id === issue.projectId)
  const loc = issue.locationId ? db.locations.find((l) => l.id === issue.locationId) : null
  const where = loc ? ` in ${loc.room} (${loc.building})` : ''
  const client = db.organizations.find((o) => o.id === p?.clientOrgId)
  const contact = db.contacts.find((c) => c.company === client?.name && !c.needsReview)
  const found = issue.description.trim() ? ` ${issue.description.trim().replace(/\.?$/, '.')}` : ''
  return {
    issueId: issue.id,
    subject: issue.title,
    question:
      `While working on ${issue.system || 'the AV systems'}${where} we found an open question: ${issue.title.replace(/\.$/, '')}.${found} ` +
      'Please confirm how you want us to proceed, and whether this changes cost or schedule on your side.',
    proposal: issue.nextStep.trim() || 'We suggest we proceed as drawn unless you direct otherwise by the due date.',
    assignedTo: contact ? { kind: 'contact', id: contact.id } : null,
    assignedToName: contact ? joinParts([contact.name, contact.company]) : 'Pick who answers',
  }
}

export async function draftRfiFromIssue(issueId: Id): Promise<RfiDraft> {
  await latency()
  const db = read()
  const issue = db.issues.find((i) => i.id === issueId)
  if (!issue) throw new Error('Issue not found')
  return buildAssistantRfiDraft(db, issue)
}

/** Issues the assistant would turn into RFIs first: waiting on info, then the oldest open */
export function rfiCandidates(db: DemoDatabase, projectId: Id) {
  return db.issues
    .filter((i) => i.projectId === projectId && !isClosed(i.status))
    .sort((a, b) => Number(b.status === 'Waiting on Info') - Number(a.status === 'Waiting on Info') || a.seq - b.seq)
    .map((i) => ({ id: i.id, label: `${issueNumber(i.seq)} ${i.title}`, waiting: i.status === 'Waiting on Info' }))
}

export async function listRfiCandidates(projectId: Id) {
  await latency()
  return rfiCandidates(read(), projectId)
}

/** Save the edited draft as an RFI draft. Nothing is sent until someone sends it from the RFI log. */
export async function saveRfiDraft(
  projectId: Id,
  draft: Pick<RfiDraft, 'issueId' | 'subject' | 'question' | 'proposal' | 'assignedTo'>,
  fallback: PartyRef,
) {
  return createRfi({
    projectId,
    subject: draft.subject,
    question: draft.question,
    proposal: draft.proposal,
    issueId: draft.issueId,
    assignedTo: draft.assignedTo ?? fallback,
    send: false,
  })
}

// ---------- Booking suggestion ----------

export interface BookingSuggestion {
  userId: Id
  name: string
  reason: string
}

/** Pick from ranked candidates: skill and room first, then people who know the project, then lightest load */
export function pickBooking(candidates: FreePerson[], knowsProject: (userId: Id) => boolean): BookingSuggestion | null {
  const fits = candidates.filter((c) => c.fits && c.skillMatch)
  const pool = fits.length ? fits : candidates.filter((c) => c.fits)
  if (!pool.length) return null
  const best = [...pool].sort((a, b) => Number(knowsProject(b.user.id)) - Number(knowsProject(a.user.id)) || a.projectedPct - b.projectedPct)[0]
  const parts = [
    best.skillMatch ? 'has the skill' : 'nobody with the skill has room, but has time',
    `would be at ${best.projectedPct}% with this booking`,
  ]
  if (knowsProject(best.user.id)) parts.push('has worked this project before')
  return { userId: best.user.id, name: best.user.name, reason: `${best.user.name} ${parts.join(', ')}.` }
}

export function buildBookingSuggestion(db: DemoDatabase, requestId: Id): BookingSuggestion | null {
  const r = db.assignmentRequests.find((x) => x.id === requestId)
  if (!r) return null
  const ids = new Set(db.assignments.map((a) => a.userId))
  const people = db.users.filter((u) => ids.has(u.id) || u.skills.includes(r.workType))
  const { start, end } = suggestRequestDates(r)
  const ranked = rankFreePeople(db, { start, end, workType: r.workType, allocation: r.allocation }, people)
  const known = new Set(db.assignments.filter((a) => a.projectId === r.projectId).map((a) => a.userId))
  return pickBooking(ranked, (id) => known.has(id))
}

export async function suggestBooking(requestId: Id): Promise<BookingSuggestion | null> {
  await latency()
  return buildBookingSuggestion(read(), requestId)
}
