import { addBusinessDays, format, parseISO } from 'date-fns'
import { dpcPath, drawingProjectNumber, shortProjectName } from '@/lib/dpcFolders'
import { now, shiftISO, todayISO } from '@/lib/dates'
import { latency, newId, read, write } from '../store'
import type {
  ChangeOrderForm,
  CoFormLine,
  DemoDatabase,
  GeneratedDocKind,
  GeneratedDocument,
  GeneratedForm,
  GeneratedSource,
  Id,
  KickoffForm,
  ChangeOrder,
  ChangeOrderLine,
  LaborRole,
  PartyRef,
  Rfi,
  Project,
  RfiForm,
  Submittal,
  TransmittalForm,
} from '../types'
import { changeOrderTotals, nextChangeOrderNumber } from './changeOrders'
import { isClosed, issueNumber } from './issues'
import { rfiNumber } from './rfis'
import { submittalNumber } from './submittals'
import { partyInfo } from './workflow'
import { requireCurrentUser } from './session'

/**
 * Div document generator. A PM picks a template (change order, RFI,
 * submittal transmittal, kickoff and turnover form), the fields fill from
 * data the app already holds (project, D365 header, team, documents,
 * issues), the PM reviews it, then exports a file in the real Div layout and
 * files it to the project's SharePoint folder (mocked). Template field maps
 * are in docs/document-templates.md.
 *
 * The forms here are plain values. Other areas (the change order approval
 * flow, RFIs and submittals) feed them through small adapters, so each fact
 * is entered once.
 */

// ---------- Template catalogue ----------

export type DocFormat = 'xlsx' | 'docx' | 'pdf'

export interface DocKindMeta {
  kind: GeneratedDocKind
  label: string
  /** What the form is for, one line */
  blurb: string
  /** The real Div template it reproduces */
  template: string
  /** DPC folder number the filed copy goes in */
  folder: string
  /** The native file first, then the PDF */
  formats: DocFormat[]
  /** What can start a draft */
  sources: GeneratedSource['kind'][]
}

export const DOC_KINDS: DocKindMeta[] = [
  {
    kind: 'changeOrder',
    label: 'Change order',
    blurb: 'Contract modification with equipment and labor lines, margin, and the new contract value',
    template: 'Change Order Template.xlsx (Contract modification)',
    folder: '1600',
    formats: ['xlsx', 'pdf'],
    sources: ['issue', 'document'],
  },
  {
    kind: 'rfi',
    label: 'RFI',
    blurb: 'Request for information to the GC or consultant, one numbered question per item',
    template: 'Diversified RFI.docx',
    folder: '1450',
    formats: ['docx', 'pdf'],
    sources: ['issue'],
  },
  {
    kind: 'transmittal',
    label: 'Submittal transmittal',
    blurb: 'Cover sheet for a submittal or drawing set sent for review',
    template: 'Submittal transmittal (GC submittal register layout)',
    folder: '4100',
    formats: ['docx', 'pdf'],
    sources: ['transmittal', 'document'],
  },
  {
    kind: 'kickoff',
    label: 'Kickoff and turnover',
    blurb: 'Implementation kickoff and turnover form for fab, programming and shop testing',
    template: 'Implementation Kickoff and Turnover Form v1 2.2023',
    folder: '1500',
    formats: ['docx', 'pdf'],
    sources: ['project'],
  },
]

export const docKindMeta = (kind: GeneratedDocKind) => DOC_KINDS.find((k) => k.kind === kind)!

// ---------- Change order math (same formulas as the xlsx template) ----------

const cents = (n: number) => Math.round(n * 100) / 100

/** Unit price from cost and margin: cost / (1 - margin), the template's G column. */
export function coUnitPrice(line: Pick<CoFormLine, 'unitCost' | 'margin'>): number {
  if (line.margin >= 1) return 0
  return cents(line.unitCost / (1 - line.margin))
}

/** Extended price from the unrounded unit price, as Excel computes H = G * F */
export const coExtPrice = (line: CoFormLine) => (line.margin >= 1 ? 0 : cents((line.unitCost / (1 - line.margin)) * line.qty))
export const coExtCost = (line: CoFormLine) => cents(line.unitCost * line.qty)

/** Margin of a set of lines, as the template's blended margin: (price - cost) / price. Null when there is no price. */
function marginOf(price: number, cost: number): number | null {
  return price === 0 ? null : (price - cost) / price
}

export interface CoTotals {
  equipment: number
  equipmentCost: number
  services: number
  servicesCost: number
  /** Net modification price impact */
  net: number
  /** Base contract + prior modifications + this one */
  currentProjectValue: number
  blendedMargin: number | null
}

export function coTotals(form: Pick<ChangeOrderForm, 'equipment' | 'services' | 'baseContractValue' | 'priorModificationsValue'>): CoTotals {
  const sum = (lines: CoFormLine[], f: (l: CoFormLine) => number) => cents(lines.reduce((a, l) => a + f(l), 0))
  const equipment = sum(form.equipment, coExtPrice)
  const equipmentCost = sum(form.equipment, coExtCost)
  const services = sum(form.services, coExtPrice)
  const servicesCost = sum(form.services, coExtCost)
  const net = cents(equipment + services)
  return {
    equipment,
    equipmentCost,
    services,
    servicesCost,
    net,
    currentProjectValue: cents(net + form.baseContractValue + form.priorModificationsValue),
    blendedMargin: marginOf(net, equipmentCost + servicesCost),
  }
}

/** The template's internal rules: margin under 20% and Bill complete over $25k need approval. */
export function coApprovalFlags(form: ChangeOrderForm): string[] {
  const t = coTotals(form)
  const flags: string[] = []
  if (t.blendedMargin !== null && t.net > 0 && Math.round(t.blendedMargin * 10000) < 2000) flags.push(`Margin is ${(t.blendedMargin * 100).toFixed(1)}%. Under 20% needs approval.`)
  if (form.terms === 'billComplete' && t.net > 25000) flags.push('Bill complete over $25,000 needs approval.')
  return flags
}

/** The template's "CO Checklist" the writer initials before sending */
export const CO_CHECKLIST = [
  'Verified the total formula',
  'Added tax if applicable',
  'Added labor if applicable',
  'Added restock fees if applicable',
  'Verified all lines in Experlogix',
  'Ran spellcheck',
]

/** Labor rows the template starts with. Costs are demo rates per hour. */
export const CO_SERVICE_ROWS: { model: string; description: string; unitCost: number }[] = [
  { model: 'ENG', description: 'Engineering', unitCost: 95 },
  { model: 'PM', description: 'Project Manager', unitCost: 85 },
  { model: 'PC', description: 'Project Coordinator', unitCost: 55 },
  { model: 'INSTALL LEAD', description: 'Lead Installation Technician', unitCost: 65 },
  { model: 'INSTALL TECH', description: 'Installation Technician', unitCost: 60 },
  { model: 'G&A', description: 'General and Administrative', unitCost: 0 },
]

export const emptyCoLine = (): CoFormLine => ({ manufacturer: '', model: '', description: '', qty: 1, unitCost: 0, margin: 0.2, notes: '' })

// ---------- Numbers and file names (Div naming as used on real projects) ----------

const two = (n: number) => String(n).padStart(2, '0')
const seqOf = (s: string) => Number(/(\d+)\s*$/.exec(s)?.[1] ?? 0)
/** Same numbering as the change order log: CO-001 */
const coNumber = (n: number) => `CO-${String(n).padStart(3, '0')}`

export function nextDocNumber(db: DemoDatabase, projectId: Id, kind: GeneratedDocKind): string {
  const generated = db.generatedDocuments.filter((d) => d.projectId === projectId && d.kind === kind).map((d) => seqOf(d.number))
  if (kind === 'changeOrder') {
    const register = db.documents.filter((d) => d.projectId === projectId && d.type === 'Change Order').map((d) => seqOf(d.number))
    const records = db.changeOrders.filter((c) => c.projectId === projectId).map((c) => seqOf(c.number))
    return coNumber(Math.max(0, ...generated, ...register, ...records) + 1)
  }
  if (kind === 'rfi') {
    const register = db.rfis.filter((r) => r.projectId === projectId).map((r) => r.seq)
    return rfiNumber(Math.max(0, ...generated, ...register) + 1)
  }
  const prefix = kind === 'transmittal' ? 'TR' : 'KO'
  return `${prefix}-${two(Math.max(0, ...generated) + 1)}`
}

/** MMDDYY date stamp Div puts at the end of working file names, for example 111626 */
export const fileDateStamp = (iso: string) => format(parseISO(iso), 'MMddyy')

const clean = (s: string) => s.replace(/[\\/:*?"<>|#%]+/g, ' ').replace(/\s+/g, ' ').trim()

/** Sub folder and base file name (no extension) for a filed document, from real project folders. */
export function docFileTarget(project: Pick<Project, 'number' | 'name'>, form: GeneratedForm, date: string): { folder: string; base: string } {
  const d7 = drawingProjectNumber(project.number)
  const short = shortProjectName(project.name)
  switch (form.kind) {
    case 'changeOrder': {
      const n = seqOf(form.number)
      return {
        folder: `${dpcPath('1600')}/${clean(`${form.number} - ${form.title}`)}`,
        base: clean(`${d7} - ${short} CO${n}${form.rfiRef ? ` ${form.rfiRef.replace('-', '')}` : ''} ${form.title} ${fileDateStamp(date)}`),
      }
    }
    case 'rfi':
      return {
        folder: `${dpcPath('1450')}/${clean(`${form.number} ${form.title}`)}`,
        base: clean(`Diversified ${form.number} ${project.number} ${short} - ${form.title}`),
      }
    case 'transmittal':
      return { folder: dpcPath('4100'), base: clean(`${d7} ${short} Transmittal ${form.number} ${form.re}`) }
    case 'kickoff':
      return { folder: dpcPath('1500'), base: clean(`Implementation Kickoff and Turnover - ${d7} ${short}`) }
  }
}

// ---------- Context: what the app already knows about the project ----------

function nameOf(db: DemoDatabase, userId: Id | null | undefined) {
  return userId ? (db.users.find((u) => u.id === userId)?.name ?? '') : ''
}

export function docgenContext(db: DemoDatabase, projectId: Id) {
  const project = db.projects.find((p) => p.id === projectId)
  if (!project) throw new Error('Project not found')
  const client = db.organizations.find((o) => o.id === project.clientOrgId)
  const members = db.projectMembers.filter((m) => m.projectId === projectId)
  const clientContacts = db.contacts.filter((c) => c.company === client?.name)
  const gc = db.contacts.find((c) => /\bGC\b/.test(c.role))
  const docs = db.documents.filter((d) => d.projectId === projectId)
  const currentRev = (docId: Id) => {
    const d = docs.find((x) => x.id === docId)
    return db.revisions.find((r) => r.id === d?.currentRevisionId)
  }
  return {
    project,
    clientName: client?.name ?? '',
    clientContact: clientContacts[0] ?? null,
    gc: gc ?? null,
    pm: nameOf(db, project.pmId),
    accountExec: nameOf(db, project.accountExecId),
    coordinator: nameOf(db, project.coordinatorId),
    engineer: nameOf(db, members.find((m) => m.role === 'de')?.userId),
    lead: nameOf(db, members.find((m) => m.role === 'lead')?.userId),
    programmer: nameOf(db, members.find((m) => m.role === 'programmer')?.userId),
    leadership: nameOf(db, project.leadershipId),
    docs,
    currentRev,
  }
}

/** Site address "4100 Peachtree Pkwy, Suwanee, GA" split into the template's two address lines */
function splitAddress(address: string): [string, string] {
  const i = address.indexOf(',')
  return i < 0 ? [address, ''] : [address.slice(0, i).trim(), address.slice(i + 1).trim()]
}

// ---------- Drafts ----------

const SERVICE_MODEL: Record<LaborRole, string> = {
  Engineering: 'ENG',
  'Project management': 'PM',
  'Project coordination': 'PC',
  'Install lead': 'INSTALL LEAD',
  'Install tech': 'INSTALL TECH',
  Programmer: 'PROG',
}

const lineMargin = (l: { unitCost: number; unitPrice: number }) => (l.unitPrice ? Math.round((1 - l.unitCost / l.unitPrice) * 10000) / 10000 : 0)

/**
 * A change order record from the CO log in the Div "Contract modification"
 * template. The record stays the source of truth: lines, scope, reason,
 * schedule days and the RFI it came from are laid out, not retyped.
 */
export function changeOrderToForm(db: DemoDatabase, changeOrderId: Id, userId: Id, today = todayISO()): ChangeOrderForm {
  const co = db.changeOrders.find((x) => x.id === changeOrderId)
  if (!co) throw new Error('Change order not found')
  const base = buildChangeOrderDraft(db, co.projectId, co.requestedById || userId, null, today)
  const equipment: CoFormLine[] = co.lines
    .filter((l) => l.kind !== 'labor')
    .map((l) => ({
      manufacturer: l.manufacturer ?? (l.kind === 'other' ? 'Diversified' : ''),
      model: l.partNumber ?? (l.kind === 'other' ? 'Other' : ''),
      description: l.description,
      qty: l.qty,
      unitCost: l.unitCost,
      margin: lineMargin(l),
      notes: '',
    }))
  const services = base.services.map((r) => ({ ...r }))
  for (const l of co.lines.filter((x) => x.kind === 'labor')) {
    const model = l.laborRole ? SERVICE_MODEL[l.laborRole] : 'LABOR'
    let row = services.find((r) => r.model === model)
    if (!row) {
      row = { manufacturer: 'Diversified', model, description: l.laborRole ?? l.description, qty: 0, unitCost: l.unitCost, margin: 0, notes: '' }
      services.splice(Math.max(0, services.length - 1), 0, row)
    }
    row.qty += l.qty
    row.unitCost = l.unitCost
    row.margin = lineMargin(l)
  }
  const rfi = co.source.kind === 'rfi' && co.source.rfiId ? db.rfis.find((r) => r.id === co.source.rfiId) : null
  const prior = db.changeOrders
    .filter((x) => x.projectId === co.projectId && x.id !== co.id && x.status === 'signed')
    .reduce((sum, x) => sum + changeOrderTotals(x).price, 0)
  const completion = base.completionBefore
  return {
    ...base,
    number: co.number,
    title: co.title,
    narrative: co.scope,
    writtenBy: nameOf(db, co.requestedById) || base.writtenBy,
    impact: {
      schedule: co.scheduleDays > 0,
      equipment: co.lines.some((l) => l.kind === 'equipment'),
      services: co.lines.some((l) => l.kind === 'labor'),
      other: co.lines.some((l) => l.kind === 'other'),
    },
    reason: co.reason === 'Owner request' || co.reason === 'Owner furnished equipment' ? 'clientRequest' : 'scopeChange',
    equipment,
    services,
    priorModificationsValue: cents(prior),
    completionAfter: completion && co.scheduleDays > 0 ? format(addBusinessDays(parseISO(completion), co.scheduleDays), 'yyyy-MM-dd') : completion,
    rfiRef: rfi ? rfiNumber(rfi.seq) : co.source.kind === 'rfi' ? (co.source.ref ?? '') : '',
  }
}

export function buildChangeOrderDraft(db: DemoDatabase, projectId: Id, userId: Id, source: GeneratedSource | null = null, today = todayISO()): ChangeOrderForm {
  if (source?.kind === 'changeOrder' && db.changeOrders.some((x) => x.id === source.id)) return changeOrderToForm(db, source.id, userId, today)
  const c = docgenContext(db, projectId)
  const [a1, a2] = splitAddress(c.project.siteAddress)
  let number = nextDocNumber(db, projectId, 'changeOrder')
  let title = ''
  let narrative = ''
  let rfiRef = ''
  const equipment: CoFormLine[] = []
  if (source?.kind === 'issue') {
    const issue = db.issues.find((i) => i.id === source.id)
    if (issue) {
      title = issue.title
      narrative = `This change order covers ${issue.title.charAt(0).toLowerCase()}${issue.title.slice(1)} (${issueNumber(issue.seq)}).${issue.description ? ` ${issue.description}` : ''}`
    }
  } else if (source?.kind === 'rfi') {
    const rfi = db.rfis.find((r) => r.id === source.id)
    if (rfi) {
      rfiRef = rfiNumber(rfi.seq)
      title = `${rfi.subject} per ${rfiRef}`
      const answer = latestAnswer(db, rfi.id)
      narrative = `This change order covers the changes from the ${rfiRef} response, ${rfi.subject.charAt(0).toLowerCase()}${rfi.subject.slice(1)}.${rfi.proposal ? ` ${rfi.proposal}` : ''}${answer ? ` Response: ${answer.body}` : ''}`
    }
  } else if (source?.kind === 'document') {
    const doc = c.docs.find((d) => d.id === source.id)
    if (doc) {
      number = coNumber(seqOf(doc.number))
      title = doc.title
      const value = c.currentRev(doc.id)?.value ?? 0
      narrative = `This change order covers: ${doc.title.toLowerCase()}.`
      if (value) equipment.push({ manufacturer: 'Diversified', model: 'Hardware', description: doc.title, qty: 1, unitCost: cents(value * 0.8), margin: 0.2, notes: '' })
    }
  }
  const prior = c.docs
    .filter((d) => d.type === 'Change Order' && seqOf(d.number) !== seqOf(number))
    .reduce((a, d) => a + (c.currentRev(d.id)?.value ?? 0), 0)
  return {
    kind: 'changeOrder',
    number,
    title,
    narrative,
    client: { name: c.clientName, attn: c.clientContact?.name ?? '', address1: a1, address2: a2 },
    clientName: c.project.name,
    projectNumber: c.project.number,
    projectManager: c.pm,
    accountManager: c.accountExec,
    submissionDate: today,
    writtenBy: nameOf(db, userId),
    impact: { schedule: false, equipment: equipment.length > 0 || !!title, services: false, other: false },
    reason: 'clientRequest',
    shipTo: 'clientSite',
    shipToOther: '',
    terms: '50/40/10',
    termsOther: '',
    equipment,
    services: CO_SERVICE_ROWS.map((s) => ({ manufacturer: 'Diversified', model: s.model, description: s.description, qty: 0, unitCost: s.unitCost, margin: 0.2, notes: '' })),
    baseContractValue: c.project.contractValue ?? 0,
    priorModificationsValue: cents(prior),
    completionBefore: c.project.substantialCompletion,
    completionAfter: c.project.substantialCompletion,
    rfiRef,
  }
}

/** The latest answer logged on an RFI thread, if any */
function latestAnswer(db: DemoDatabase, rfiId: Id) {
  return db.workflowMessages
    .filter((m) => m.itemKind === 'rfi' && m.itemId === rfiId && m.kind === 'answer')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
}

const partyLine = (db: DemoDatabase, ref: Parameters<typeof partyInfo>[1]) => {
  const p = partyInfo(db, ref)
  return p ? `${p.company} / ${p.name}` : ''
}

/**
 * The RFI register entry in Div's RFI form. The register stays the record:
 * the form only lays out what the RFI already says, plus the answer once logged.
 */
export function rfiToForm(db: DemoDatabase, rfiId: Id, today = todayISO()): RfiForm {
  const rfi = db.rfis.find((r) => r.id === rfiId)
  if (!rfi) throw new Error('RFI not found')
  const c = docgenContext(db, rfi.projectId)
  const to = partyInfo(db, rfi.assignedTo)
  const answer = latestAnswer(db, rfi.id)
  const date = rfi.sentAt?.slice(0, 10) ?? today
  const reference = [rfi.specSection && `Spec ${rfi.specSection}`, rfi.drawingRef].filter(Boolean).join(', ')
  return {
    kind: 'rfi',
    number: rfiNumber(rfi.seq),
    title: rfi.subject,
    date,
    neededBy: rfi.dueDate ?? shiftISO(date, 4),
    submittedTo: to ? `${to.company} / ${to.name}` : '',
    submittedByCompany: 'One Diversified',
    submittedByPerson: nameOf(db, rfi.authorId),
    projectName: `${c.project.name} - AV`,
    projectNumber: c.project.number,
    intro: to ? `The following question is directed to ${to.company} regarding the AV system:` : 'The following question is regarding the AV system:',
    items: [{ question: rfi.question, proposal: rfi.proposal, reference }],
    closing: 'Please confirm the proposed change or advise.',
    attachments: rfi.revisionId ? (db.revisions.find((r) => r.id === rfi.revisionId)?.label ?? 'N/A') : 'N/A',
    response: answer?.body ?? '',
    responseBy: answer ? partyLine(db, answer.author) : '',
    responseDate: answer?.createdAt.slice(0, 10) ?? null,
  }
}

/**
 * An RFI laid out in Div's RFI form, with the file name Div uses ("Diversified RFI-05 ..."),
 * for the Download RFI form button on the RFI page. Reads only the register.
 */
export async function getRfiForm(rfiId: Id): Promise<{ form: RfiForm; fileName: string }> {
  await latency()
  const db = read()
  const rfi = db.rfis.find((r) => r.id === rfiId)
  const project = rfi && db.projects.find((p) => p.id === rfi.projectId)
  if (!rfi || !project) throw new Error('RFI not found')
  const form = rfiToForm(db, rfiId)
  return { form, fileName: `${docFileTarget(project, form, form.date).base}.docx` }
}

const SENDING_FOR_TYPE: Record<Submittal['type'], TransmittalForm['sending']> = {
  'Product data': 'Product Data',
  'Shop drawings': 'Shop Drawings',
  Samples: 'Samples',
  Mockup: 'Other',
  'O&M manuals': 'Other',
  Warranty: 'Other',
}

/** A submittal's current submission as a transmittal cover sheet to its reviewer. */
export function submittalToTransmittal(db: DemoDatabase, submittalId: Id, userId: Id, today = todayISO()): TransmittalForm {
  const sub = db.submittals.find((s) => s.id === submittalId)
  if (!sub) throw new Error('Submittal not found')
  const c = docgenContext(db, sub.projectId)
  const reviewer = partyInfo(db, sub.reviewer)
  const doc = sub.documentId ? c.docs.find((d) => d.id === sub.documentId) : null
  const rev = sub.revisionId ? db.revisions.find((r) => r.id === sub.revisionId) : null
  const sending = SENDING_FOR_TYPE[sub.type]
  const number = submittalNumber(sub.seq)
  return {
    kind: 'transmittal',
    number: nextDocNumber(db, sub.projectId, 'transmittal'),
    date: sub.submittedAt?.slice(0, 10) ?? today,
    projectName: c.project.name,
    projectNumber: c.project.number,
    to: { company: reviewer?.company ?? c.gc?.company ?? c.clientName, address: c.project.siteAddress, attn: reviewer?.name ?? '' },
    re: `${number} Rev ${sub.revision} ${sub.title}`,
    sending,
    submittedFor: 'Review and Approval',
    dueDate: sub.dueDate,
    items: [
      {
        number: doc?.number ?? `${number}${sub.specSection ? ` (${sub.specSection})` : ''}`,
        name: doc?.title ?? sub.title,
        revision: rev?.label ?? `Rev ${sub.revision}`,
        type: sending,
        copies: 1,
      },
    ],
    remarks: sub.revision > 0 ? `Resubmittal ${sub.revision}. Revised per the reviewer's comments on Rev ${sub.revision - 1}.` : '',
    cc: sub.distribution.map((p) => partyInfo(db, p)?.name).filter(Boolean).join(', '),
    fromName: nameOf(db, sub.preparedById || userId),
  }
}

export function buildRfiDraft(db: DemoDatabase, projectId: Id, userId: Id, source: GeneratedSource | null = null, today = todayISO()): RfiForm {
  if (source?.kind === 'rfi' && db.rfis.some((r) => r.id === source.id)) return rfiToForm(db, source.id, today)
  const c = docgenContext(db, projectId)
  const to = c.gc ? `${c.gc.company} / ${c.gc.name}` : c.clientName
  let title = ''
  const items: RfiForm['items'] = []
  if (source?.kind === 'issue') {
    const issue = db.issues.find((i) => i.id === source.id)
    if (issue) {
      title = issue.title
      const loc = db.locations.find((l) => l.id === issue.locationId)
      items.push({ question: issue.description || issue.title, proposal: '', reference: loc ? `${loc.building}, ${loc.room}` : '' })
    }
  }
  if (items.length === 0) items.push({ question: '', proposal: '', reference: '' })
  return {
    kind: 'rfi',
    number: nextDocNumber(db, projectId, 'rfi'),
    title,
    date: today,
    neededBy: shiftISO(today, 4),
    submittedTo: to,
    submittedByCompany: 'One Diversified',
    submittedByPerson: nameOf(db, userId),
    projectName: `${c.project.name} - AV`,
    projectNumber: c.project.number,
    intro: c.gc ? `The following questions are directed to ${c.gc.company} regarding the AV system:` : 'The following questions are regarding the AV system:',
    items,
    closing: 'For each item above, please confirm the proposed change or advise.',
    attachments: 'N/A',
    response: '',
    responseBy: '',
    responseDate: null,
  }
}

export function buildTransmittalDraft(db: DemoDatabase, projectId: Id, userId: Id, source: GeneratedSource | null = null, today = todayISO()): TransmittalForm {
  if (source?.kind === 'submittal' && db.submittals.some((s) => s.id === source.id)) return submittalToTransmittal(db, source.id, userId, today)
  const c = docgenContext(db, projectId)
  const items: TransmittalForm['items'] = []
  let re = ''
  let sending: TransmittalForm['sending'] = 'Product Data'
  let remarks = ''
  let cc = ''
  const addDoc = (docId: Id, revId: Id | null) => {
    const doc = c.docs.find((d) => d.id === docId)
    if (!doc) return
    const rev = db.revisions.find((r) => r.id === (revId ?? doc.currentRevisionId))
    re ||= doc.title
    sending = doc.type === 'Drawing Set' ? 'Shop Drawings' : doc.type === 'Submittal' ? 'Product Data' : 'Other'
    items.push({ number: doc.number, name: doc.title, revision: rev?.label ?? '', type: sending, copies: 1 })
    remarks ||= rev?.changeSummary ?? ''
  }
  if (source?.kind === 'transmittal') {
    const t = db.transmittals.find((x) => x.id === source.id)
    if (t) {
      addDoc(t.documentId, t.revisionId)
      remarks = t.note
      cc = t.sentTo.join(', ')
    }
  } else if (source?.kind === 'document') addDoc(source.id, null)
  return {
    kind: 'transmittal',
    number: nextDocNumber(db, projectId, 'transmittal'),
    date: today,
    projectName: c.project.name,
    projectNumber: c.project.number,
    to: { company: c.gc?.company ?? c.clientName, address: c.project.siteAddress, attn: c.gc?.name ?? c.clientContact?.name ?? '' },
    re,
    sending,
    submittedFor: 'Review and Approval',
    dueDate: shiftISO(today, 14),
    items,
    remarks,
    cc,
    fromName: nameOf(db, userId),
  }
}

/** The form's questions, word for word, grouped by its sections */
export const KICKOFF_QUESTIONS: { section: string; question: string }[] = [
  { section: 'Rack fabrication', question: 'Has equipment been released to purchasing?' },
  { section: 'Rack fabrication', question: 'Any vendor training or certifications required?' },
  { section: 'Rack fabrication', question: 'Is there an OFE gear list?' },
  { section: 'Rack fabrication', question: 'Is client asset tagging required?' },
  { section: 'Rack fabrication', question: 'Client or consultant specified fab requirements?' },
  { section: 'Rack fabrication', question: 'Is kitting required?' },
  { section: 'Control programming', question: 'Is control programming in our scope?' },
  { section: 'Control programming', question: 'What type of control system are we installing?' },
  { section: 'Control programming', question: 'Is there a programming SOW?' },
  { section: 'Control programming', question: 'Is there a preferred GUI template or layout example?' },
  { section: 'Audio DSP programming', question: 'Is DSP programming in our scope?' },
  { section: 'Audio DSP programming', question: 'What type of DSP system are we installing?' },
  { section: 'Shop testing', question: 'Will client or consultant shop testing be required?' },
  { section: 'Shop testing', question: 'Will the client require specific shop testing reports?' },
  { section: 'Shop testing', question: 'Are there client specific IP addresses?' },
  { section: 'Shop testing', question: 'Are there client specific software or firmware requirements?' },
  { section: 'Shop testing', question: 'Will remote network access be required for shop testing?' },
]

export function buildKickoffDraft(db: DemoDatabase, projectId: Id, _userId: Id, _source: GeneratedSource | null = null, today = todayISO()): KickoffForm {
  const c = docgenContext(db, projectId)
  const p = c.project
  const revDate = (type: string, purpose?: string) => {
    const doc = c.docs.find((d) => d.type === type)
    const revs = db.revisions.filter((r) => r.documentId === doc?.id && (!purpose || r.purpose === purpose)).sort((a, b) => a.issuedAt.localeCompare(b.issuedAt))
    return revs[0]?.issuedAt.slice(0, 10) ?? null
  }
  const ofe = db.issues.some((i) => i.projectId === projectId && /\bOFE\b|owner furnished/i.test(i.title))
  const answers: Record<string, string> = {
    'Has equipment been released to purchasing?': p.stage === 'handoff' || p.stage === 'engineering' ? 'N' : 'Y',
    'Is there an OFE gear list?': ofe ? 'Y' : '',
    'Is control programming in our scope?': c.programmer ? 'Y' : '',
    'Is DSP programming in our scope?': c.programmer ? 'Y' : '',
  }
  return {
    kind: 'kickoff',
    number: nextDocNumber(db, projectId, 'kickoff'),
    createdDate: today,
    modifiedDate: today,
    info: {
      customer: c.clientName,
      projectName: p.name,
      salesExec: c.accountExec,
      projectNumber: p.number,
      projectManager: c.pm,
      projectValue: p.contractValue ?? 0,
      coordinator: c.coordinator,
      shopLocation: 'Norcross, GA',
      engineer: c.engineer,
      deliveryLocation: splitAddress(p.siteAddress)[1],
      purchasingRep: '',
      fullHeightRacks: 0,
      programManager: c.leadership,
      smallRacks: 0,
      fabManager: '',
      systems: 0,
    },
    hours: { fabrication: 0, control: 0, dsp: 0, shopTesting: 0, fieldCommissioning: 0 },
    dates: { rackShip: shiftISO(p.installDate, -7), rackTest: shiftISO(p.installDate, -14), clientTurnover: p.substantialCompletion, firstOperations: p.substantialCompletion },
    deliverables: [
      { label: 'Drawing release date', date: revDate('Drawing Set', 'IFC'), notes: '' },
      { label: 'Runlist release date', date: null, notes: '' },
      { label: 'BoM release date', date: revDate('BOM'), notes: '' },
      { label: 'Project schedule release date', date: p.startDate, notes: '' },
    ],
    questions: KICKOFF_QUESTIONS.map((q) => ({ ...q, answer: answers[q.question] ?? '', notes: '' })),
    scope: '',
  }
}

export function buildDraft(db: DemoDatabase, projectId: Id, kind: GeneratedDocKind, userId: Id, source: GeneratedSource | null = null, today = todayISO()): GeneratedForm {
  switch (kind) {
    case 'changeOrder':
      return buildChangeOrderDraft(db, projectId, userId, source, today)
    case 'rfi':
      return buildRfiDraft(db, projectId, userId, source, today)
    case 'transmittal':
      return buildTransmittalDraft(db, projectId, userId, source, today)
    case 'kickoff':
      return buildKickoffDraft(db, projectId, userId, source, today)
  }
}

/** Title shown in lists: the form's title, or a sensible stand in */
export function formTitle(form: GeneratedForm, projectName = ''): string {
  switch (form.kind) {
    case 'changeOrder':
    case 'rfi':
      return form.title || 'Untitled'
    case 'transmittal':
      return form.re || 'Submittal transmittal'
    case 'kickoff':
      return `Kickoff and turnover${projectName ? `, ${projectName}` : ''}`
  }
}

// ---------- Api ----------

export interface DocgenSourceOption {
  source: GeneratedSource
  /** Extra line under the label */
  detail: string
}

/** Things in the project a draft can start from, per template */
export async function listDocgenSources(projectId: Id): Promise<Record<GeneratedDocKind, DocgenSourceOption[]>> {
  await latency()
  const db = read()
  const issues = db.issues
    .filter((i) => i.projectId === projectId && !isClosed(i.status))
    .sort((a, b) => b.seq - a.seq)
    .map((i) => ({ source: { kind: 'issue' as const, id: i.id, label: `${issueNumber(i.seq)} ${i.title}` }, detail: `Issue, ${i.status}` }))
  const docs = db.documents.filter((d) => d.projectId === projectId)
  const records = db.changeOrders.filter((x) => x.projectId === projectId && x.status !== 'void')
  const linkedDocs = new Set(records.map((x) => x.documentId).filter(Boolean))
  const coRecords = records
    .sort((a, b) => b.number.localeCompare(a.number))
    .map((x) => ({ source: { kind: 'changeOrder' as const, id: x.id, label: `${x.number} ${x.title}` }, detail: `Change order, ${x.status}` }))
  const cos = docs
    .filter((d) => d.type === 'Change Order' && !linkedDocs.has(d.id) && !records.some((x) => seqOf(x.number) === seqOf(d.number)))
    .map((d) => ({ source: { kind: 'document' as const, id: d.id, label: `${d.number} ${d.title}` }, detail: 'Change order in the document register' }))
  const transmittals = db.transmittals
    .filter((t) => docs.some((d) => d.id === t.documentId))
    .map((t) => {
      const d = docs.find((x) => x.id === t.documentId)!
      const rev = db.revisions.find((r) => r.id === t.revisionId)
      return { source: { kind: 'transmittal' as const, id: t.id, label: `${d.number} ${rev?.label ?? ''}`.trim() }, detail: `Sent ${t.sentAt.slice(0, 10)}, ${t.note}` }
    })
  const issuable = docs
    .filter((d) => d.type === 'Submittal' || d.type === 'Drawing Set')
    .map((d) => ({ source: { kind: 'document' as const, id: d.id, label: `${d.number} ${d.title}` }, detail: `${d.type}, current revision` }))
  const rfis = db.rfis
    .filter((r) => r.projectId === projectId && r.status !== 'Void')
    .sort((a, b) => b.seq - a.seq)
  const rfiOption = (r: (typeof rfis)[number]) => ({ source: { kind: 'rfi' as const, id: r.id, label: `${rfiNumber(r.seq)} ${r.subject}` }, detail: `RFI, ${r.status}` })
  // A CO usually follows an RFI answer that changed scope or cost
  const answeredRfis = rfis.filter((r) => (r.status === 'Answered' || r.status === 'Closed') && r.costImpact !== 'None').map(rfiOption)
  const submittals = db.submittals
    .filter((x) => x.projectId === projectId)
    .sort((a, b) => b.seq - a.seq)
    .map((x) => ({
      source: { kind: 'submittal' as const, id: x.id, label: `${submittalNumber(x.seq)} Rev ${x.revision} ${x.title}` },
      detail: `Submittal, ${x.status}${x.action ? `, ${x.action}` : ''}`,
    }))
  return {
    changeOrder: [...coRecords, ...answeredRfis, ...cos, ...issues],
    rfi: [...rfis.map(rfiOption), ...issues],
    transmittal: [...submittals, ...issuable, ...transmittals],
    kickoff: [],
  }
}

export async function listGeneratedDocuments(projectId: Id): Promise<GeneratedDocument[]> {
  await latency()
  return read()
    .generatedDocuments.filter((d) => d.projectId === projectId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export async function getGeneratedDocument(id: Id) {
  await latency()
  const db = read()
  const doc = db.generatedDocuments.find((d) => d.id === id)
  if (!doc) return null
  const project = db.projects.find((p) => p.id === doc.projectId)!
  const target = docFileTarget(project, doc.form, doc.filedAt?.slice(0, 10) ?? todayISO())
  return {
    doc,
    project,
    meta: docKindMeta(doc.kind),
    target,
    createdByName: nameOf(db, doc.createdById),
    filedByName: nameOf(db, doc.filedById),
  }
}

// ---------- Register links: a blank RFI or CO goes into its log ----------

const RFI_DRAFT_SUBJECT = 'Untitled RFI'
const CO_DRAFT_TITLE = 'Untitled change order'

const rfiQuestion = (form: RfiForm) => form.items.map((i) => i.question.trim()).filter(Boolean).join('\n\n')
const rfiProposal = (form: RfiForm) => form.items.map((i) => i.proposal.trim()).filter(Boolean).join('\n')

/** Who an RFI goes to when the form has nobody picked: the GC, else the client contact, else the author */
function defaultRfiParty(db: DemoDatabase, projectId: Id, actorId: Id): PartyRef {
  const c = docgenContext(db, projectId)
  const contact = c.gc ?? c.clientContact
  return contact ? { kind: 'contact', id: contact.id } : { kind: 'user', id: actorId }
}

function registerRfi(db: DemoDatabase, projectId: Id, form: RfiForm, issueId: Id | null, actorId: Id, at: string): Rfi {
  const seq = Math.max(0, ...db.rfis.filter((r) => r.projectId === projectId).map((r) => r.seq)) + 1
  const rfi: Rfi = {
    id: newId('rfi'),
    projectId,
    seq,
    subject: form.title.trim() || RFI_DRAFT_SUBJECT,
    question: rfiQuestion(form),
    proposal: rfiProposal(form),
    specSection: '',
    drawingRef: form.items[0]?.reference.trim() ?? '',
    documentId: null,
    revisionId: null,
    issueId,
    status: 'Draft',
    ballInCourt: { kind: 'user', id: actorId },
    assignedTo: defaultRfiParty(db, projectId, actorId),
    authorId: actorId,
    distribution: [],
    costImpact: 'TBD',
    scheduleImpact: 'TBD',
    dueDate: form.neededBy,
    sentAt: null,
    answeredAt: null,
    closedAt: null,
    clientVisible: false,
    createdAt: at,
    updatedAt: at,
  }
  db.rfis.push(rfi)
  db.activity.push({ id: newId('act'), entity: 'rfi', entityId: rfi.id, projectId, actorId, action: 'created', newValue: 'From the Generate tab', at })
  return rfi
}

/** Keep a draft RFI in step with its form. Once sent, the RFI page owns it. */
function syncRfi(db: DemoDatabase, rfiId: Id, form: RfiForm, actorId: Id, at: string) {
  const rfi = db.rfis.find((r) => r.id === rfiId)
  if (!rfi || rfi.status !== 'Draft') return
  const next = {
    subject: form.title.trim() || RFI_DRAFT_SUBJECT,
    question: rfiQuestion(form),
    proposal: rfiProposal(form),
    drawingRef: form.items[0]?.reference.trim() ?? '',
    dueDate: form.neededBy,
  }
  ;(Object.keys(next) as (keyof typeof next)[]).forEach((k) => {
    if (rfi[k] === next[k]) return
    db.activity.push({ id: newId('act'), entity: 'rfi', entityId: rfi.id, projectId: rfi.projectId, actorId, action: 'updated', field: k, oldValue: String(rfi[k] ?? ''), newValue: String(next[k] ?? ''), at })
    Object.assign(rfi, { [k]: next[k] })
  })
  rfi.updatedAt = at
}

const ROLE_FOR_MODEL = Object.fromEntries(Object.entries(SERVICE_MODEL).map(([role, model]) => [model, role])) as Record<string, LaborRole>

/** The form's priced lines as CO log lines. Price = cost / (1 - margin), as on the template. */
function coLinesFromForm(form: ChangeOrderForm): ChangeOrderLine[] {
  const lines: ChangeOrderLine[] = []
  for (const l of form.equipment) {
    if (!l.qty || !(l.description || l.model)) continue
    const other = l.model === 'Other'
    lines.push({
      id: newId('col'),
      kind: other ? 'other' : 'equipment',
      description: l.description || l.model,
      manufacturer: l.manufacturer || null,
      partNumber: other ? null : l.model || null,
      qty: l.qty,
      unit: other ? 'lot' : 'ea',
      unitCost: l.unitCost,
      unitPrice: coUnitPrice(l),
    })
  }
  for (const l of form.services) {
    if (!l.qty) continue
    lines.push({
      id: newId('col'),
      kind: 'labor',
      description: l.description,
      laborRole: ROLE_FOR_MODEL[l.model] ?? null,
      qty: l.qty,
      unit: 'hr',
      unitCost: l.unitCost,
      unitPrice: coUnitPrice(l),
    })
  }
  return lines
}

function registerChangeOrder(db: DemoDatabase, projectId: Id, form: ChangeOrderForm, source: GeneratedSource | null, actorId: Id, at: string): ChangeOrder {
  const rfi = source?.kind === 'rfi' ? db.rfis.find((r) => r.id === source.id) : null
  const co: ChangeOrder = {
    id: newId('co'),
    projectId,
    number: nextChangeOrderNumber(db, projectId),
    title: form.title.trim() || CO_DRAFT_TITLE,
    scope: form.narrative.trim(),
    reason: form.reason === 'clientRequest' ? 'Owner request' : 'Design change',
    source: rfi
      ? { kind: 'rfi', rfiId: rfi.id, ref: rfiNumber(rfi.seq) }
      : source?.kind === 'issue'
        ? { kind: 'issue', issueId: source.id }
        : { kind: 'field', ref: 'Generate tab' },
    status: 'requested',
    scheduleDays: 0,
    lines: coLinesFromForm(form),
    requestedById: actorId,
    requestedAt: at,
    round: 0,
    approvals: [],
    documentId: null,
    sentAt: null,
    sentById: null,
    clientDecidedAt: null,
    clientDecidedById: null,
    signatureName: null,
    declineReason: null,
    d365: null,
    updatedAt: at,
  }
  db.changeOrders.push(co)
  db.activity.push({ id: newId('act'), entity: 'changeOrder', entityId: co.id, projectId, actorId, action: 'created', newValue: 'From the Generate tab', at })
  return co
}

/** Keep a CO that is still being priced in step with its form. Once in review, the CO page owns it. */
function syncChangeOrder(db: DemoDatabase, coId: Id, form: ChangeOrderForm, actorId: Id, at: string) {
  const co = db.changeOrders.find((x) => x.id === coId)
  if (!co || (co.status !== 'requested' && co.status !== 'pricing')) return
  const audit = (field: string, oldValue: string, newValue: string) =>
    db.activity.push({ id: newId('act'), entity: 'changeOrder', entityId: co.id, projectId: co.projectId, actorId, action: 'updated', field, oldValue, newValue, at })
  const title = form.title.trim() || CO_DRAFT_TITLE
  if (co.title !== title) audit('title', co.title, title)
  if (co.scope !== form.narrative.trim()) audit('scope', co.scope, form.narrative.trim())
  const lines = coLinesFromForm(form)
  const before = changeOrderTotals(co).price
  const after = changeOrderTotals({ lines }).price
  if (before !== after || co.lines.length !== lines.length) audit('lines', String(before), String(after))
  co.title = title
  co.scope = form.narrative.trim()
  co.lines = lines
  co.updatedAt = at
}

/**
 * A blank RFI or CO (or one started from an issue or RFI answer) gets its
 * record in the RFI or CO log right away, so the form is never a second copy.
 * Returns the form numbered from the record and the source that links them.
 */
function linkToRegister(db: DemoDatabase, projectId: Id, form: GeneratedForm, source: GeneratedSource | null, actorId: Id, at: string) {
  if (form.kind === 'rfi' && source?.kind !== 'rfi') {
    const rfi = registerRfi(db, projectId, form, source?.kind === 'issue' ? source.id : null, actorId, at)
    return { form: { ...form, number: rfiNumber(rfi.seq) }, source: { kind: 'rfi' as const, id: rfi.id, label: `${rfiNumber(rfi.seq)} ${rfi.subject}` } }
  }
  if (form.kind === 'changeOrder' && source?.kind !== 'changeOrder' && source?.kind !== 'document') {
    const co = registerChangeOrder(db, projectId, form, source, actorId, at)
    return { form: { ...form, number: co.number }, source: { kind: 'changeOrder' as const, id: co.id, label: `${co.number} ${co.title}` } }
  }
  return { form, source }
}

/** Remove a record that only exists because of a deleted draft and was never worked */
function unlinkFromRegister(db: DemoDatabase, doc: GeneratedDocument) {
  const others = db.generatedDocuments.some((d) => d.id !== doc.id && d.source?.kind === doc.source?.kind && d.source?.id === doc.source?.id)
  if (others || !doc.source) return
  if (doc.source.kind === 'rfi') {
    const rfi = db.rfis.find((r) => r.id === doc.source!.id)
    const untouched = rfi?.status === 'Draft' && !db.workflowMessages.some((m) => m.itemKind === 'rfi' && m.itemId === rfi.id)
    const fromHere = db.activity.some((a) => a.entity === 'rfi' && a.entityId === rfi?.id && a.action === 'created' && a.newValue === 'From the Generate tab')
    if (rfi && untouched && fromHere) db.rfis = db.rfis.filter((r) => r.id !== rfi.id)
  }
  if (doc.source.kind === 'changeOrder') {
    const co = db.changeOrders.find((x) => x.id === doc.source!.id)
    const fromHere = db.activity.some((a) => a.entity === 'changeOrder' && a.entityId === co?.id && a.action === 'created' && a.newValue === 'From the Generate tab')
    if (co && (co.status === 'requested' || co.status === 'pricing') && co.round === 0 && fromHere) db.changeOrders = db.changeOrders.filter((x) => x.id !== co.id)
  }
}

function insertDocument(db: DemoDatabase, projectId: Id, form: GeneratedForm, source: GeneratedSource | null, actorId: Id, at: string): GeneratedDocument {
  const project = db.projects.find((p) => p.id === projectId)!
  const doc: GeneratedDocument = {
    id: newId('gd'),
    projectId,
    kind: form.kind,
    number: form.number,
    title: formTitle(form, project.name),
    status: 'draft',
    form,
    source,
    createdById: actorId,
    createdAt: at,
    updatedAt: at,
    fileNames: [],
    folderPath: null,
    sharePointUrl: null,
    filedById: null,
    filedAt: null,
    version: 0,
  }
  db.generatedDocuments.push(doc)
  db.activity.push({ id: newId('act'), entity: 'generatedDocument', entityId: doc.id, projectId, actorId, action: 'created', newValue: `${doc.number} ${doc.title}`, at })
  return doc
}

/** Start a draft from project data, optionally from an issue, a document or a transmittal */
export async function createGeneratedDocument(projectId: Id, kind: GeneratedDocKind, source: GeneratedSource | null = null): Promise<GeneratedDocument> {
  await latency()
  const user = requireCurrentUser()
  return write((db) => {
    const at = now().toISOString()
    const linked = linkToRegister(db, projectId, buildDraft(db, projectId, kind, user.id, source), source, user.id, at)
    return insertDocument(db, projectId, linked.form, linked.source, user.id, at)
  })
}

/** Seed helper and adapters from other areas: save a form that was built elsewhere */
export function addGeneratedDocument(db: DemoDatabase, projectId: Id, form: GeneratedForm, source: GeneratedSource | null, actorId: Id, at: string) {
  return insertDocument(db, projectId, form, source, actorId, at)
}

/** Save edits. Number and title changes are audited. */
export async function updateGeneratedDocument(id: Id, form: GeneratedForm): Promise<GeneratedDocument> {
  await latency()
  const user = requireCurrentUser()
  return write((db) => {
    const doc = db.generatedDocuments.find((d) => d.id === id)
    if (!doc) throw new Error('Document not found')
    if (form.kind !== doc.kind) throw new Error('Wrong form for this document')
    const project = db.projects.find((p) => p.id === doc.projectId)!
    const at = now().toISOString()
    const title = formTitle(form, project.name)
    const audit = (field: string, oldValue: string, newValue: string) => {
      if (oldValue !== newValue) db.activity.push({ id: newId('act'), entity: 'generatedDocument', entityId: id, projectId: doc.projectId, actorId: user.id, action: 'updated', field, oldValue, newValue, at })
    }
    audit('number', doc.number, form.number)
    audit('title', doc.title, title)
    if (form.kind === 'changeOrder' && doc.form.kind === 'changeOrder') audit('value', String(coTotals(doc.form).net), String(coTotals(form).net))
    doc.form = form
    doc.number = form.number
    doc.title = title
    doc.updatedAt = at
    if (form.kind === 'rfi' && doc.source?.kind === 'rfi') syncRfi(db, doc.source.id, form, user.id, at)
    if (form.kind === 'changeOrder' && doc.source?.kind === 'changeOrder') syncChangeOrder(db, doc.source.id, form, user.id, at)
    return doc
  })
}

export async function deleteGeneratedDocument(id: Id) {
  await latency()
  write((db) => {
    const doc = db.generatedDocuments.find((d) => d.id === id)
    if (!doc) return
    if (doc.status === 'filed') throw new Error('Filed documents stay on record')
    unlinkFromRegister(db, doc)
    db.generatedDocuments = db.generatedDocuments.filter((d) => d.id !== id)
  })
}

/**
 * File to SharePoint (mock): records the native file and the PDF in the
 * project's DPC folder, the way the PM saves them today. A re-file bumps the
 * version (the old copy goes to the folder's Archive). A new change order also
 * lands in the document register, so financials and the status report see it.
 */
export async function fileGeneratedDocument(id: Id): Promise<GeneratedDocument> {
  await latency()
  const user = requireCurrentUser()
  return write((db) => fileInDb(db, id, user.id, now().toISOString()))
}

export function fileInDb(db: DemoDatabase, id: Id, actorId: Id, at: string): GeneratedDocument {
  const doc = db.generatedDocuments.find((d) => d.id === id)
  if (!doc) throw new Error('Document not found')
  const project = db.projects.find((p) => p.id === doc.projectId)!
  const { folder, base } = docFileTarget(project, doc.form, at.slice(0, 10))
  const meta = docKindMeta(doc.kind)
  doc.status = 'filed'
  doc.version += 1
  doc.folderPath = folder
  doc.fileNames = meta.formats.map((f) => `${base}.${f}`)
  doc.sharePointUrl = [project.sharePointUrl.replace(/\/$/, ''), ...folder.split('/').map(encodeURIComponent)].join('/')
  doc.filedById = actorId
  doc.filedAt = at
  doc.updatedAt = at
  db.activity.push({ id: newId('act'), entity: 'generatedDocument', entityId: id, projectId: doc.projectId, actorId, action: 'filed', newValue: `${folder}/${doc.fileNames[0]}`, at })

  if (doc.form.kind === 'changeOrder') {
    const form = doc.form
    const exists =
      doc.source?.kind === 'changeOrder' ||
      db.changeOrders.some((x) => x.projectId === doc.projectId && seqOf(x.number) === seqOf(form.number)) ||
      db.documents.some((d) => d.projectId === doc.projectId && d.type === 'Change Order' && seqOf(d.number) === seqOf(form.number))
    if (!exists) {
      const docId = newId('d')
      const revId = newId('rev')
      db.documents.push({ id: docId, projectId: doc.projectId, type: 'Change Order', number: form.number, title: form.title || 'Change order', sharePointItemId: `sp-${docId}`, currentRevisionId: revId })
      db.revisions.push({
        id: revId,
        documentId: docId,
        label: 'Draft',
        purpose: 'Draft',
        status: 'current',
        issuedById: actorId,
        issuedAt: at,
        changeSummary: 'Generated from the Div change order template',
        sharePointVersionId: '1.0',
        value: coTotals(form).net,
        fileName: doc.fileNames[1] ?? doc.fileNames[0],
      })
      db.activity.push({ id: newId('act'), entity: 'document', entityId: docId, projectId: doc.projectId, actorId, action: 'created', newValue: `${form.number} ${form.title}`, at })
    }
  }
  return doc
}
