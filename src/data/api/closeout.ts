import { daysPast, now, shiftISO, todayISO } from '@/lib/dates'
import { dpcFolderUrl, dpcPath, drawingProjectNumber, issuedSetFileName, shortProjectName } from '@/lib/dpcFolders'
import { latency, newId, read, write } from '../store'
import type {
  CloseoutPackageItem,
  CloseoutPackageKey,
  CloseoutSignature,
  CloseoutTask,
  DemoDatabase,
  DocumentRevision,
  Id,
  Project,
  ProjectCloseout,
  TrainingSession,
  User,
} from '../types'
import { checklistStatus } from './checklists'
import { isClosed, issueNumber } from './issues'
import { notify } from './notify'
import { clientProjectIds, isClientUser } from './portal'
import { isPunch } from './punch'
import { HANDOFF_ITEMS, newHandoff } from './service'
import { requireCurrentUser } from './session'
import { projectRefOf } from '@/lib/projectRef'
import { joinParts } from '@/lib/utils'

/**
 * Project closeout. Takes a job from punch list to final acceptance: the
 * closeout package (As Built, O&M manual, device configs, warranty letters)
 * filed to the DPC SharePoint folders, owner training sign in sheets, the
 * owner's final acceptance, a closeout checklist that reads most of its
 * steps from the rest of the project, and the handoff into Warranty and
 * service. The client signs training and final acceptance on site (the PM
 * records it) or in the portal (signCloseoutAsClient).
 */

// ---------- Defaults ----------

export const CLOSEOUT_PACKAGE: { key: CloseoutPackageKey; label: string; dpcFolder: string }[] = [
  { key: 'asbuilt', label: 'As Built drawings', dpcFolder: '4310' },
  { key: 'om', label: 'O&M manual', dpcFolder: '4320' },
  { key: 'configs', label: 'Device configs and passwords', dpcFolder: '4330' },
  { key: 'warranty', label: 'Warranty letters and registrations', dpcFolder: '4340' },
]

/** Closeout steps nothing else in the app tracks. The rest are read from the project. */
export const CLOSEOUT_TASKS: Omit<CloseoutTask, 'done' | 'doneById' | 'doneAt'>[] = [
  { key: 'spares', label: 'Spare parts and attic stock turned over' },
  { key: 'site', label: 'Keys, lift and badges returned, job box off site' },
  { key: 'invoice', label: 'Final invoice and retainage requested in D365' },
]

/** Where closeout records land on SharePoint */
export const CLOSEOUT_FOLDER = '4340'

const blankSignature = (): CloseoutSignature => ({
  requestedFromId: null,
  requestedById: null,
  requestedAt: null,
  signedName: null,
  signedById: null,
  recordedById: null,
  signedAt: null,
  note: '',
})

export const newCloseout = (projectId: Id): ProjectCloseout => ({
  projectId,
  package: CLOSEOUT_PACKAGE.map((p) => ({
    ...p,
    ownerId: null,
    status: 'Not started',
    fileName: null,
    filedById: null,
    filedAt: null,
    sentAt: null,
    sentToIds: [],
  })),
  training: [],
  tasks: CLOSEOUT_TASKS.map((t) => ({ ...t, done: false, doneById: null, doneAt: null })),
  finalAcceptance: blankSignature(),
  exceptionIssueIds: [],
  closedAt: null,
  closedById: null,
  certificateFileName: null,
})

/** File names follow the DPC naming standard: 7 digit project number, short name, what it is */
export function closeoutFileName(project: Pick<Project, 'number' | 'name'>, key: CloseoutPackageKey | 'training' | 'certificate', date?: string): string {
  const n = drawingProjectNumber(project.number)
  const short = shortProjectName(project.name)
  switch (key) {
    case 'asbuilt':
      return issuedSetFileName(project.number, project.name, 'As Built')
    case 'om':
      return `${n} ${short} O&M Manual.pdf`
    case 'configs':
      return `${n} Device Configs.zip`
    case 'warranty':
      return `${n} Warranty Letters.pdf`
    case 'training':
      return `${n} Training Sign In ${date ?? todayISO()}.pdf`
    case 'certificate':
      return `${n} Certificate of Completion.pdf`
  }
}

// ---------- Reads ----------

export type CloseoutStepState = 'done' | 'open' | 'blocked'

export interface CloseoutStep {
  key: string
  label: string
  state: CloseoutStepState
  /** Short evidence, for example "3 open, 1 high" */
  detail: string
  /** Read from the project, or ticked by hand */
  source: 'auto' | 'manual'
  /** Tab that owns it, relative to the project */
  link: string | null
}

export interface CloseoutPunch {
  total: number
  open: number
  openHigh: number
  clientVisibleOpen: number
  openItems: { id: Id; number: string; title: string; priority: string; status: string }[]
}

export interface CloseoutView {
  closeout: ProjectCloseout
  project: Pick<Project, 'id' | 'number' | 'name' | 'stage' | 'substantialCompletion' | 'sharePointUrl' | 'pmId'>
  punch: CloseoutPunch
  steps: CloseoutStep[]
  done: number
  percent: number
  package: (CloseoutPackageItem & { folderPath: string; folderUrl: string; owner: Pick<User, 'id' | 'name' | 'avatarColor'> | null })[]
  training: (TrainingSession & { trainer: Pick<User, 'id' | 'name' | 'avatarColor'> | null; requestedFromName: string | null; recordedByName: string | null })[]
  finalAcceptance: CloseoutSignature & { requestedFromName: string | null; recordedByName: string | null }
  /** Who can sign for the owner: project contacts and client accounts */
  signers: { id: Id; name: string; detail: string }[]
  service: { accepted: boolean; acceptedAt: string | null; handoffDone: number; handoffTotal: number; serviceLeadName: string | null; warranties: number }
  /** Days to substantial completion. Negative when past. */
  daysToCompletion: number
  canRequestFinal: boolean
  /** Every step done but the close itself */
  canClose: boolean
  closeoutFolderUrl: string
}

const person = (db: DemoDatabase, id: Id | null) => {
  const u = id ? db.users.find((x) => x.id === id) : null
  return u ? { id: u.id, name: u.name, avatarColor: u.avatarColor } : null
}

/** A contact or a user, by id */
export function signerName(db: DemoDatabase, id: Id | null): string | null {
  if (!id) return null
  return db.users.find((u) => u.id === id)?.name ?? db.contacts.find((c) => c.id === id)?.name ?? null
}

export function punchSummary(db: DemoDatabase, projectId: Id): CloseoutPunch {
  const items = db.issues.filter((i) => i.projectId === projectId && isPunch(i))
  const open = items.filter((i) => !isClosed(i.status))
  return {
    total: items.length,
    open: open.length,
    openHigh: open.filter((i) => i.priority === 'High' || i.priority === 'Critical').length,
    clientVisibleOpen: open.filter((i) => i.clientVisible).length,
    openItems: open
      .sort((a, b) => a.seq - b.seq)
      .map((i) => ({ id: i.id, number: issueNumber(i.seq), title: i.title, priority: i.priority, status: i.status })),
  }
}

/** Contacts at the client company and client accounts on the project */
function signersFor(db: DemoDatabase, project: Project) {
  const company = db.organizations.find((o) => o.id === project.clientOrgId)?.name
  const contacts = db.contacts.filter((c) => c.company === company).map((c) => ({ id: c.id, name: c.name, detail: joinParts([c.role, c.company]) }))
  const accounts = db.projectMembers
    .filter((m) => m.projectId === project.id && m.role === 'client')
    .map((m) => db.users.find((u) => u.id === m.userId))
    .filter((u): u is User => !!u)
    .map((u) => ({ id: u.id, name: u.name, detail: joinParts([u.title, 'portal account']) }))
  return [...accounts, ...contacts]
}

const signed = (s: CloseoutSignature) => !!s.signedAt

/** Pure, exported for tests */
export function buildCloseoutView(db: DemoDatabase, projectId: Id, today: string): CloseoutView {
  const project = db.projects.find((p) => p.id === projectId)
  if (!project) throw new Error('Project not found')
  const c = db.closeouts.find((x) => x.projectId === projectId) ?? newCloseout(projectId)
  const punch = punchSummary(db, projectId)
  const pkg = (key: CloseoutPackageKey) => c.package.find((p) => p.key === key)!
  const checklists = db.checklists.filter((x) => x.projectId === projectId)
  const unsigned = checklists.filter((x) => checklistStatus(x) !== 'Signed off').length
  const handoff = db.serviceHandoffs.find((h) => h.projectId === projectId) ?? newHandoff(projectId)
  const trainingSigned = c.training.filter((t) => signed(t.signature)).length
  const lessons = db.lessons.filter((l) => l.projectId === projectId).length
  const warranties = db.warranties.filter((w) => w.projectId === projectId).length
  const exceptions = c.exceptionIssueIds.length

  const pkgStep = (key: CloseoutPackageKey, label: string, needSent: boolean): CloseoutStep => {
    const p = pkg(key)
    const ok = needSent ? p.status === 'Sent' : p.status === 'Filed' || p.status === 'Sent'
    return {
      key,
      label,
      state: ok ? 'done' : 'open',
      detail: p.status === 'Not started' ? 'Not started' : p.status === 'Sent' ? 'Sent to the owner' : p.status === 'Filed' ? `Filed in ${p.dpcFolder}` : 'In progress',
      source: 'auto',
      link: null,
    }
  }

  const steps: CloseoutStep[] = [
    {
      key: 'commissioning',
      label: 'Commissioning checklists signed off',
      state: checklists.length && !unsigned ? 'done' : 'open',
      detail: checklists.length ? (unsigned ? `${unsigned} of ${checklists.length} not signed off` : `${checklists.length} signed off`) : 'No checklists yet',
      source: 'auto',
      link: 'checklists',
    },
    {
      key: 'punch',
      label: 'Punch list closed or accepted as exceptions',
      state: punch.open === 0 || (signed(c.finalAcceptance) && punch.open <= exceptions) ? 'done' : punch.openHigh ? 'blocked' : 'open',
      detail: punch.total === 0 ? 'No punch items' : punch.open === 0 ? `All ${punch.total} closed` : `${punch.open} open${punch.openHigh ? `, ${punch.openHigh} high` : ''}${exceptions ? `, ${exceptions} accepted as exceptions` : ''}`,
      source: 'auto',
      link: 'punch',
    },
    pkgStep('asbuilt', 'As Built drawings filed in 4310', false),
    pkgStep('om', 'O&M manual delivered to the owner', true),
    pkgStep('configs', 'Device configs and passwords backed up in 4330', false),
    {
      key: 'training',
      label: 'Owner training signed',
      state: c.training.length && trainingSigned === c.training.length ? 'done' : 'open',
      detail: c.training.length ? `${trainingSigned} of ${c.training.length} sessions signed` : 'No sessions scheduled',
      source: 'auto',
      link: null,
    },
    pkgStep('warranty', 'Warranty letters sent and registrations done', true),
    ...c.tasks.map((t): CloseoutStep => ({ key: `task:${t.key}`, label: t.label, state: t.done ? 'done' : 'open', detail: t.done ? 'Done' : '', source: 'manual', link: null })),
    {
      key: 'final',
      label: 'Final acceptance signed by the owner',
      state: signed(c.finalAcceptance) ? 'done' : 'open',
      detail: signed(c.finalAcceptance)
        ? `${c.finalAcceptance.signedName}, ${c.finalAcceptance.signedAt!.slice(0, 10)}`
        : c.finalAcceptance.requestedAt
          ? `Waiting on ${signerName(db, c.finalAcceptance.requestedFromId) ?? 'the owner'}`
          : 'Not requested',
      source: 'auto',
      link: null,
    },
    {
      key: 'service',
      label: 'Service accepted the handoff',
      state: handoff.acceptedAt ? 'done' : 'open',
      detail: handoff.acceptedAt
        ? `Accepted ${handoff.acceptedAt.slice(0, 10)}`
        : `${handoff.items.filter((i) => i.done).length} of ${handoff.items.length} handoff items`,
      source: 'auto',
      link: 'service',
    },
    {
      key: 'lessons',
      label: 'Lessons learned logged',
      state: lessons ? 'done' : 'open',
      detail: lessons ? `${lessons} logged` : 'None yet',
      source: 'auto',
      link: 'lessons',
    },
  ]
  const done = steps.filter((s) => s.state === 'done').length
  const lib = project.sharePointUrl

  return {
    closeout: c,
    project: {
      id: project.id,
      number: project.number,
      name: project.name,
      stage: project.stage,
      substantialCompletion: project.substantialCompletion,
      sharePointUrl: project.sharePointUrl,
      pmId: project.pmId,
    },
    punch,
    steps,
    done,
    percent: Math.round((done / steps.length) * 100),
    package: c.package.map((p) => ({ ...p, folderPath: dpcPath(p.dpcFolder), folderUrl: dpcFolderUrl(lib, p.dpcFolder), owner: person(db, p.ownerId) })),
    training: [...c.training]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((t) => ({
        ...t,
        trainer: person(db, t.trainerId),
        requestedFromName: signerName(db, t.signature.requestedFromId),
        recordedByName: signerName(db, t.signature.recordedById),
      })),
    finalAcceptance: {
      ...c.finalAcceptance,
      requestedFromName: signerName(db, c.finalAcceptance.requestedFromId),
      recordedByName: signerName(db, c.finalAcceptance.recordedById),
    },
    signers: signersFor(db, project),
    service: {
      accepted: !!handoff.acceptedAt,
      acceptedAt: handoff.acceptedAt,
      handoffDone: handoff.items.filter((i) => i.done).length,
      handoffTotal: handoff.items.length,
      serviceLeadName: signerName(db, handoff.serviceLeadId),
      warranties,
    },
    daysToCompletion: -daysPast(project.substantialCompletion, today),
    canRequestFinal: !c.closedAt && !signed(c.finalAcceptance) && punch.openHigh === 0,
    canClose: !c.closedAt && steps.every((s) => s.state === 'done'),
    closeoutFolderUrl: dpcFolderUrl(lib, CLOSEOUT_FOLDER),
  }
}

export async function getCloseout(projectId: Id): Promise<CloseoutView> {
  await latency()
  requireCurrentUser()
  return buildCloseoutView(read(), projectId, todayISO())
}

// ---------- Writes (staff) ----------

function requireStaff(db: DemoDatabase): User {
  const me = requireCurrentUser()
  if (isClientUser(me, db)) throw new Error('Client accounts cannot do this')
  return me
}

function ensureCloseout(db: DemoDatabase, projectId: Id): ProjectCloseout {
  let c = db.closeouts.find((x) => x.projectId === projectId)
  if (!c) {
    c = newCloseout(projectId)
    db.closeouts.push(c)
  }
  return c
}

function audit(db: DemoDatabase, projectId: Id, actorId: Id, action: string, field: string, oldValue: string | null, newValue: string | null, at = now().toISOString()) {
  db.activity.push({ id: newId('a'), entity: 'closeout', entityId: projectId, projectId, actorId, action, field, oldValue, newValue, at })
}

function projectOf(db: DemoDatabase, projectId: Id): Project {
  const p = db.projects.find((x) => x.id === projectId)
  if (!p) throw new Error('Project not found')
  return p
}

function assertOpen(c: ProjectCloseout) {
  if (c.closedAt) throw new Error('This project is already closed out')
}

export async function setCloseoutTask(projectId: Id, key: string, done: boolean): Promise<void> {
  await latency()
  write((db) => {
    const me = requireStaff(db)
    const c = ensureCloseout(db, projectId)
    assertOpen(c)
    const t = c.tasks.find((x) => x.key === key)
    if (!t) throw new Error('Unknown closeout step')
    audit(db, projectId, me.id, 'updated', `task:${key}`, String(t.done), String(done))
    Object.assign(t, { done, doneById: done ? me.id : null, doneAt: done ? now().toISOString() : null })
  })
}

export async function setPackageOwner(projectId: Id, key: CloseoutPackageKey, userId: Id | null): Promise<void> {
  await latency()
  write((db) => {
    const me = requireStaff(db)
    const c = ensureCloseout(db, projectId)
    const p = c.package.find((x) => x.key === key)!
    audit(db, projectId, me.id, 'updated', `package:${key}:owner`, p.ownerId, userId)
    p.ownerId = userId
    if (p.status === 'Not started' && userId) p.status = 'In progress'
  })
}

/**
 * Mock of uploading the deliverable to its DPC folder on the project's
 * SharePoint site. For the As Built set this also issues an As Built
 * revision on the project's drawing set, so Documents shows it too.
 */
export async function fileCloseoutItem(projectId: Id, key: CloseoutPackageKey): Promise<CloseoutPackageItem> {
  await latency()
  return write((db) => {
    const me = requireStaff(db)
    const project = projectOf(db, projectId)
    const c = ensureCloseout(db, projectId)
    assertOpen(c)
    const p = c.package.find((x) => x.key === key)!
    if (p.status === 'Filed' || p.status === 'Sent') throw new Error(`${p.label} is already filed`)
    const at = now().toISOString()
    const fileName = closeoutFileName(project, key)
    audit(db, projectId, me.id, 'filed', `package:${key}`, p.status, 'Filed', at)
    Object.assign(p, { status: 'Filed', fileName, filedById: me.id, filedAt: at, ownerId: p.ownerId ?? me.id })

    if (key === 'asbuilt') {
      const set = db.documents.find((d) => d.projectId === projectId && d.type === 'Drawing Set')
      const current = set ? db.revisions.find((r) => r.id === set.currentRevisionId) : null
      if (set && current?.purpose !== 'As Built') {
        const count = db.revisions.filter((r) => r.documentId === set.id).length
        const rev: DocumentRevision = {
          id: newId('rev'),
          documentId: set.id,
          label: 'AB',
          purpose: 'As Built',
          status: 'current',
          issuedById: me.id,
          issuedAt: at,
          changeSummary: 'As Built set with field redlines picked up',
          sharePointVersionId: `${count + 1}.0`,
          fileName,
        }
        if (current) current.status = 'superseded'
        db.revisions.push(rev)
        set.currentRevisionId = rev.id
        set.clientVisible = true
        db.activity.push({ id: newId('a'), entity: 'document', entityId: set.id, projectId, actorId: me.id, action: 'revised', field: 'currentRevision', oldValue: current?.label ?? null, newValue: 'AB', at })
      }
    }
    return p
  })
}

/** Sends a filed deliverable to the owner: an email with the SharePoint link, and it shows in the portal */
export async function sendCloseoutItem(projectId: Id, key: CloseoutPackageKey, toIds: Id[]): Promise<void> {
  await latency()
  write((db) => {
    const me = requireStaff(db)
    const project = projectOf(db, projectId)
    const c = ensureCloseout(db, projectId)
    assertOpen(c)
    const p = c.package.find((x) => x.key === key)!
    if (p.status !== 'Filed' && p.status !== 'Sent') throw new Error('File it to SharePoint first')
    if (!toIds.length) throw new Error('Pick who gets it')
    const at = now().toISOString()
    audit(db, projectId, me.id, 'sent', `package:${key}`, p.status, 'Sent', at)
    Object.assign(p, { status: 'Sent', sentAt: at, sentToIds: [...new Set([...p.sentToIds, ...toIds])] })
    notify(db, {
      event: 'closeout.signoffRequested',
      recipientIds: toIds,
      actorId: me.id,
      title: `${project.number} ${p.label}`,
      body: `${me.name} sent the ${p.label} for ${project.name}: ${p.fileName}. It is also in your project portal.`,
      link: `/portal/projects/${projectRefOf(projectId)}?tab=closeout`,
      projectId,
      at,
    })
  })
}

export interface TrainingInput {
  system: string
  title: string
  date: string
  hours: number
  trainerId: Id
  attendees: string[]
}

export async function addTrainingSession(projectId: Id, input: TrainingInput): Promise<TrainingSession> {
  await latency()
  if (!input.title.trim()) throw new Error('Name the session')
  return write((db) => {
    const me = requireStaff(db)
    const c = ensureCloseout(db, projectId)
    assertOpen(c)
    const t: TrainingSession = {
      id: newId('trn'),
      ...input,
      title: input.title.trim(),
      attendees: input.attendees.map((a) => a.trim()).filter(Boolean),
      signature: blankSignature(),
    }
    c.training.push(t)
    audit(db, projectId, me.id, 'created', `training:${t.id}`, null, t.title)
    return t
  })
}

export type CloseoutSignTarget = { kind: 'training'; sessionId: Id } | { kind: 'final' }

function signatureFor(c: ProjectCloseout, target: CloseoutSignTarget): { sig: CloseoutSignature; what: string } {
  if (target.kind === 'final') return { sig: c.finalAcceptance, what: 'final acceptance' }
  const t = c.training.find((x) => x.id === target.sessionId)
  if (!t) throw new Error('Training session not found')
  return { sig: t.signature, what: `training sign in for ${t.title}` }
}

function checkFinalReady(db: DemoDatabase, c: ProjectCloseout) {
  if (punchSummary(db, c.projectId).openHigh) throw new Error('Close the high priority punch items first')
}

/** Asks the owner to sign. Contacts get an email; client accounts also see it in the portal. */
export async function requestCloseoutSignoff(projectId: Id, target: CloseoutSignTarget, fromId: Id): Promise<void> {
  await latency()
  write((db) => {
    const me = requireStaff(db)
    const project = projectOf(db, projectId)
    const c = ensureCloseout(db, projectId)
    assertOpen(c)
    const { sig, what } = signatureFor(c, target)
    if (sig.signedAt) throw new Error('Already signed')
    if (target.kind === 'final') checkFinalReady(db, c)
    const at = now().toISOString()
    Object.assign(sig, { requestedFromId: fromId, requestedById: me.id, requestedAt: at })
    audit(db, projectId, me.id, 'requested', target.kind === 'final' ? 'final' : `training:${target.sessionId}`, null, signerName(db, fromId))
    const open = punchSummary(db, projectId).open
    notify(db, {
      event: 'closeout.signoffRequested',
      recipientIds: [fromId],
      actorId: me.id,
      title: `Please sign: ${what} on ${project.name}`,
      body:
        target.kind === 'final'
          ? `${me.name} is asking for final acceptance of ${project.name}.${open ? ` ${open} open punch ${open === 1 ? 'item is' : 'items are'} listed as exceptions we will finish.` : ''} Warranty starts on the date you sign.`
          : `${me.name} is asking you to confirm the training took place. Sign in your project portal.`,
      link: `/portal/projects/${projectRefOf(projectId)}?tab=closeout`,
      projectId,
      at,
    })
  })
}

function applySignature(db: DemoDatabase, c: ProjectCloseout, target: CloseoutSignTarget, sig: CloseoutSignature, by: { name: string; userId: Id | null; recordedById: Id | null; note: string }, at: string) {
  Object.assign(sig, { signedName: by.name, signedById: by.userId, recordedById: by.recordedById, signedAt: at, note: by.note })
  if (target.kind === 'final') {
    // Open punch items at acceptance stay on the certificate as exceptions
    c.exceptionIssueIds = punchSummary(db, c.projectId).openItems.map((i) => i.id)
  }
}

function afterSigned(db: DemoDatabase, project: Project, target: CloseoutSignTarget, signedName: string, actorId: Id, at: string) {
  const what = target.kind === 'final' ? 'Final acceptance' : 'Training sign in'
  notify(db, {
    event: 'closeout.signed',
    recipientIds: [project.pmId],
    actorId,
    title: `${what} signed on ${project.number}`,
    body: `${signedName} signed the ${what.toLowerCase()} for ${project.name}.${target.kind === 'final' ? ' Warranty starts today.' : ''}`,
    link: `/projects/${projectRefOf(project.id)}/closeout`,
    projectId: project.id,
    at,
  })
}

/** The PM records a signature taken on site, on paper or on a tablet */
export async function recordCloseoutSignature(projectId: Id, target: CloseoutSignTarget, signedName: string, note = ''): Promise<void> {
  await latency()
  if (!signedName.trim()) throw new Error('Type the name of the person who signed')
  write((db) => {
    const me = requireStaff(db)
    const project = projectOf(db, projectId)
    const c = ensureCloseout(db, projectId)
    assertOpen(c)
    const { sig } = signatureFor(c, target)
    if (sig.signedAt) throw new Error('Already signed')
    if (target.kind === 'final') checkFinalReady(db, c)
    const at = now().toISOString()
    applySignature(db, c, target, sig, { name: signedName.trim(), userId: null, recordedById: me.id, note: note.trim() }, at)
    audit(db, projectId, me.id, 'signed', target.kind === 'final' ? 'final' : `training:${target.sessionId}`, null, signedName.trim(), at)
    afterSigned(db, project, target, signedName.trim(), me.id, at)
  })
}

/**
 * Moves the job to service: ticks the matching items on the Warranty and
 * service handoff from closeout evidence, starts warranties at final
 * acceptance when none are recorded, reads hypercare from D365 (mocked) and
 * tells the service lead. Service still accepts the handoff on their tab.
 */
export async function handOffToService(projectId: Id): Promise<{ ticked: number }> {
  await latency()
  return write((db) => {
    const me = requireStaff(db)
    const project = projectOf(db, projectId)
    const view = buildCloseoutView(db, projectId, todayISO())
    const c = ensureCloseout(db, projectId)
    if (!c.finalAcceptance.signedAt) throw new Error('Get final acceptance first')
    let h = db.serviceHandoffs.find((x) => x.projectId === projectId)
    if (!h) {
      h = newHandoff(projectId)
      db.serviceHandoffs.push(h)
    }
    const stepDone = (k: string) => view.steps.find((s) => s.key === k)?.state === 'done'
    const evidence: Record<(typeof HANDOFF_ITEMS)[number]['key'], boolean> = {
      asbuilts: stepDone('asbuilt'),
      manuals: stepDone('om') && stepDone('warranty'),
      training: stepDone('training'),
      spares: stepDone('task:spares'),
      passwords: stepDone('configs'),
      punch: stepDone('punch'),
      contacts: true,
      registration: stepDone('warranty'),
    }
    const at = now().toISOString()
    let ticked = 0
    for (const item of h.items) {
      if (item.done || !evidence[item.key as keyof typeof evidence]) continue
      Object.assign(item, { done: true, doneById: me.id, doneAt: at })
      ticked++
      db.activity.push({ id: newId('a'), entity: 'service', entityId: projectId, projectId, actorId: me.id, action: 'updated', field: `handoff:${item.key}`, oldValue: 'false', newValue: 'true', at })
    }
    const start = c.finalAcceptance.signedAt.slice(0, 10)
    if (!db.warranties.some((w) => w.projectId === projectId)) {
      const systems = [...new Set(db.issues.filter((i) => i.projectId === projectId && i.system).map((i) => i.system))].sort()
      systems.forEach((system, i) =>
        db.warranties.push({
          id: `w-${projectId}-${i}`,
          projectId,
          system,
          coverage: 'Diversified labor',
          provider: 'Diversified',
          start,
          end: shiftISO(start, 365),
          terms: 'Labor and programming fixes, next business day response',
        }),
      )
    }
    if (!h.hypercareStart) {
      h.hypercareStart = start
      h.hypercareEnd = shiftISO(start, 90)
      h.d365SyncedAt = at
    }
    if (!h.serviceLeadId) h.serviceLeadId = db.users.find((u) => u.id === 'u-paul-jensen')?.id ?? null
    notify(db, {
      event: 'service.handoff',
      recipientIds: [h.serviceLeadId ?? ''],
      actorId: me.id,
      title: `${project.number} is ready for service`,
      body: `${me.name} handed ${project.name} to service after final acceptance. ${h.items.filter((i) => i.done).length} of ${h.items.length} handoff items are done. Review and accept on the Warranty and service tab.`,
      link: `/projects/${projectRefOf(projectId)}/service`,
      projectId,
      at,
    })
    return { ticked }
  })
}

/** Files the certificate of completion and the closeout checklist in 4340 and marks the project closed out */
export async function closeOutProject(projectId: Id): Promise<void> {
  await latency()
  write((db) => {
    const me = requireStaff(db)
    const project = projectOf(db, projectId)
    const view = buildCloseoutView(db, projectId, todayISO())
    if (!view.canClose) throw new Error('Finish every closeout step first')
    const c = ensureCloseout(db, projectId)
    const at = now().toISOString()
    c.closedAt = at
    c.closedById = me.id
    c.certificateFileName = closeoutFileName(project, 'certificate')
    const oldStage = project.stage
    project.stage = 'closeout'
    audit(db, projectId, me.id, 'closed', 'closeout', null, c.certificateFileName, at)
    if (oldStage !== 'closeout')
      db.activity.push({ id: newId('a'), entity: 'closeout', entityId: projectId, projectId, actorId: me.id, action: 'updated', field: 'stage', oldValue: oldStage, newValue: 'closeout', at })
    const team = db.projectMembers.filter((m) => m.projectId === projectId && m.role !== 'client' && m.role !== 'viewer').map((m) => m.userId)
    notify(db, {
      event: 'closeout.closed',
      recipientIds: [...team, project.pmId],
      actorId: me.id,
      title: `${project.number} is closed out`,
      body: `${project.name} is closed out. The certificate of completion is filed in ${dpcPath(CLOSEOUT_FOLDER)}.`,
      link: `/projects/${projectRefOf(projectId)}/closeout`,
      projectId,
      at,
    })
  })
}

// ---------- Client portal ----------

export interface PortalCloseout {
  projectId: Id
  percent: number
  stepsDone: number
  stepsTotal: number
  punch: { open: number; closed: number }
  package: { key: CloseoutPackageKey; label: string; status: 'Coming' | 'Ready'; fileName: string | null; sentAt: string | null }[]
  training: { id: Id; title: string; system: string; date: string; hours: number; trainerName: string; signedName: string | null; signedAt: string | null; waitingOnYou: boolean }[]
  finalAcceptance: { requested: boolean; waitingOnYou: boolean; signedName: string | null; signedAt: string | null; exceptions: number }
  warranty: { systems: number; starts: string | null; firstEnd: string | null }
  closedAt: string | null
}

function clientCloseoutAccess(db: DemoDatabase, projectId: Id): User {
  const me = requireCurrentUser()
  if (!isClientUser(me, db) || !clientProjectIds(db, me).has(projectId)) throw new Error('Project not found')
  return me
}

/** What the owner sees of closeout. Only client visible punch, only deliverables we sent, no internal steps or names beyond the trainer. */
export async function getPortalCloseout(projectId: Id): Promise<PortalCloseout> {
  await latency()
  const db = read()
  const me = clientCloseoutAccess(db, projectId)
  const view = buildCloseoutView(db, projectId, todayISO())
  const c = view.closeout
  const visible = db.issues.filter((i) => i.projectId === projectId && isPunch(i) && i.clientVisible)
  const warranties = db.warranties.filter((w) => w.projectId === projectId).sort((a, b) => a.end.localeCompare(b.end))
  const waiting = (s: CloseoutSignature) => !s.signedAt && !!s.requestedAt
  return {
    projectId,
    percent: view.percent,
    stepsDone: view.done,
    stepsTotal: view.steps.length,
    punch: { open: visible.filter((i) => !isClosed(i.status)).length, closed: visible.filter((i) => isClosed(i.status)).length },
    package: c.package.map((p) => ({
      key: p.key,
      label: p.label,
      status: p.status === 'Sent' ? 'Ready' : 'Coming',
      fileName: p.status === 'Sent' ? p.fileName : null,
      sentAt: p.sentAt,
    })),
    training: view.training.map((t) => ({
      id: t.id,
      title: t.title,
      system: t.system,
      date: t.date,
      hours: t.hours,
      trainerName: t.trainer?.name ?? 'Diversified',
      signedName: t.signature.signedName,
      signedAt: t.signature.signedAt,
      waitingOnYou: waiting(t.signature) && (t.signature.requestedFromId === me.id || !db.users.some((u) => u.id === t.signature.requestedFromId)),
    })),
    finalAcceptance: {
      requested: !!c.finalAcceptance.requestedAt,
      waitingOnYou: waiting(c.finalAcceptance),
      signedName: c.finalAcceptance.signedName,
      signedAt: c.finalAcceptance.signedAt,
      exceptions: c.finalAcceptance.signedAt ? c.exceptionIssueIds.length : view.punch.open,
    },
    warranty: { systems: warranties.length, starts: warranties[0]?.start ?? null, firstEnd: warranties[0]?.end ?? null },
    closedAt: c.closedAt,
  }
}

/** The owner signs training or final acceptance in the portal by typing their name */
export async function signCloseoutAsClient(projectId: Id, target: CloseoutSignTarget, typedName: string, note = ''): Promise<void> {
  await latency()
  if (!typedName.trim()) throw new Error('Type your name to sign')
  write((db) => {
    const me = clientCloseoutAccess(db, projectId)
    const project = projectOf(db, projectId)
    const c = ensureCloseout(db, projectId)
    assertOpen(c)
    const { sig } = signatureFor(c, target)
    if (sig.signedAt) throw new Error('Already signed')
    if (!sig.requestedAt) throw new Error('Your project manager has not asked for this yet')
    const at = now().toISOString()
    applySignature(db, c, target, sig, { name: typedName.trim(), userId: me.id, recordedById: null, note: note.trim() }, at)
    audit(db, projectId, me.id, 'signed', target.kind === 'final' ? 'final' : `training:${target.sessionId}`, null, typedName.trim(), at)
    afterSigned(db, project, target, typedName.trim(), me.id, at)
  })
}
