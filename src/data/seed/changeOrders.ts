import { notify } from '../api/notify'
import { changeOrderTotals, LABOR_RATES, pushChangeOrderToIr, requiredApprovalSteps } from '../api/changeOrders'
import { rfiNumber } from '../api/rfis'
import type { ChangeOrder, ChangeOrderLine, ChangeOrderReason, ChangeOrderSource, ChangeOrderStatus, DemoDatabase, Id, LaborRole } from '../types'
import { CLIENT_USER_ID } from './portal'
import { projectRefOf } from '@/lib/projectRef'

/**
 * Change order workflow data. Every project gets its three CO documents
 * (CO-001 and CO-002 signed, CO-003 with the client) backed by priced
 * change orders, and Grace Fellowship (P-1042) gets one in every other state
 * for the demo: waiting on the director, being priced, just requested from
 * the field, ready to send, and declined. Fixed values only, so nothing here
 * shifts the random stream. Runs before the status report seed, which reads
 * CO values for the billing log.
 */

type LineSpec =
  | [kind: 'labor', role: LaborRole, description: string, hours: number]
  | [kind: 'equipment', manufacturer: string, partNumber: string, description: string, qty: number, unitCost: number, unitPrice: number]
  | [kind: 'other', description: string, unitCost: number, unitPrice: number]

type Template = { scope: string; reason: ChangeOrderReason; scheduleDays: number; lines: LineSpec[] }

const TEMPLATES: Record<string, Template> = {
  'Add confidence monitor': {
    scope: 'Furnish and install one 55 inch confidence monitor on the downstage edge, fed from the program switcher over HDBaseT, with a lockable floor mount.',
    reason: 'Owner request',
    scheduleDays: 1,
    lines: [
      ['equipment', 'Samsung', 'MX-55', '55 inch commercial display, 500 nit', 1, 1180, 1595],
      ['equipment', 'Chief', 'PF12000B', 'Confidence monitor floor stand, lockable', 1, 410, 555],
      ['equipment', 'Extron', '60-1331-52', 'DTP HDMI 4K 230 transmitter and receiver kit', 1, 690, 930],
      ['labor', 'Install tech', 'Pull and terminate tie line, mount and dress display', 6],
      ['labor', 'Programmer', 'Add confidence output to switcher control', 2],
      ['labor', 'Engineering', 'Update IFC drawings and cable schedule', 2],
    ],
  },
  'Owner furnished equipment integration': {
    scope: 'Integrate owner furnished PTZ camera and video recorder into the broadcast system. Diversified provides cabling, termination, programming and testing. The owner provides the equipment and its warranty.',
    reason: 'Owner furnished equipment',
    scheduleDays: 2,
    lines: [
      ['other', 'Cable, connectors and rack hardware for OFE devices', 380, 520],
      ['labor', 'Install lead', 'Receive, inspect and document OFE condition', 4],
      ['labor', 'Install tech', 'Mount, cable and terminate OFE camera and recorder', 8],
      ['labor', 'Programmer', 'Add OFE devices to control and test', 6],
    ],
  },
  'Second IFB for talent': {
    scope: 'Add a second wireless IFB channel so the host and guest hear separate mixes. Includes transmitter, two beltpack receivers and an antenna.',
    reason: 'Owner request',
    scheduleDays: 1,
    lines: [
      ['equipment', 'Lectrosonics', 'IFBT4-VHF', 'IFB transmitter, VHF', 1, 1450, 1960],
      ['equipment', 'Lectrosonics', 'IFBR1B-VHF', 'IFB beltpack receiver', 2, 445, 605],
      ['equipment', 'RF Venue', 'CP Beam', 'Directional antenna with mount', 1, 260, 350],
      ['labor', 'Install tech', 'Install transmitter, antenna and cable', 4],
      ['labor', 'Programmer', 'Route second IFB mix and label', 3],
    ],
  },
}

type Extra = {
  n: number
  title: string
  status: ChangeOrderStatus
  daysAgo: number
  source: ChangeOrderSource
  requester: 'pm' | 'lead'
  template: Template
  declineReason?: string
}

const GRACE_EXTRAS: Omit<Extra, 'source'>[] = [
  {
    n: 4,
    title: 'Added stage pockets and stage I/O expansion',
    status: 'review',
    daysAgo: 3,
    requester: 'pm',
    template: {
      scope:
        'Furnish and install two added stage pockets, SP-14 and SP-15, downstage left and right, and expand the stage rack with a 32 by 16 Dante stagebox and a network switch to carry them. Each pocket has 8 mic lines, 2 network ports and 1 fiber pair, home run to the stage rack. Per IFC Rev 2.',
      reason: 'Design change',
      scheduleDays: 4,
      lines: [
        ['equipment', 'Whirlwind', 'SP-8XLR-2NE-1FO', 'Stage pocket, 8 XLR, 2 etherCON, 1 opticalCON', 2, 2240, 3020],
        ['equipment', 'Yamaha', 'Rio3224-D2', 'Dante stagebox, 32 in, 16 out', 1, 7400, 9990],
        ['equipment', 'Netgear', 'M4250-26G4F-PoE+', 'AV line network switch for the stage rack', 1, 1650, 2230],
        ['other', 'Mic, network and fiber trunk, 180 ft each pocket', 1380, 1860],
        ['labor', 'Install tech', 'Set pockets, pull and terminate trunks, rack the stagebox', 40],
        ['labor', 'Install lead', 'Coordinate floor cuts with GC, test and label', 16],
        ['labor', 'Engineering', 'Update stage plot, IFC, rack elevation and cable schedule', 8],
        ['labor', 'Programmer', 'Add Dante patch and console scenes', 8],
      ],
    },
  },
  {
    n: 5,
    title: 'Lobby display upgrade to 98 inch',
    status: 'pricing',
    daysAgo: 1,
    requester: 'pm',
    template: {
      scope: 'Replace the specified 75 inch lobby display with a 98 inch display and a heavier wall mount. Wall backing by GC.',
      reason: 'Owner request',
      scheduleDays: 0,
      lines: [
        ['equipment', 'Samsung', 'QM98C', '98 inch commercial display, 500 nit', 1, 6900, 9150],
        ['equipment', 'Chief', 'XTM1U', 'Fusion extra large tilt wall mount', 1, 640, 865],
        ['labor', 'Install tech', 'Two person mount and connect', 6],
      ],
    },
  },
  {
    n: 6,
    title: 'Hearing assist receivers for Youth Room',
    status: 'requested',
    daysAgo: 0,
    requester: 'lead',
    template: { scope: '', reason: 'Owner request', scheduleDays: 0, lines: [] },
  },
  {
    n: 7,
    title: 'Relocate camera 3 to catwalk mount',
    status: 'approved',
    daysAgo: 2,
    requester: 'pm',
    template: {
      scope: 'Camera 3 position is blocked by the new speaker cluster. Move it to a catwalk mount with a fiber extension back to broadcast control.',
      reason: 'Unforeseen condition',
      scheduleDays: 1,
      lines: [
        ['equipment', 'Vaddio', '535-2000-237', 'Catwalk camera mount with safety cable', 1, 780, 1050],
        ['other', 'SDI over fiber extension and cable', 420, 570],
        ['labor', 'Install tech', 'Relocate camera and pull fiber', 8],
        ['labor', 'Programmer', 'Re-home camera presets', 2],
      ],
    },
  },
  {
    n: 8,
    title: 'Four added wireless mic channels',
    status: 'declined',
    daysAgo: 12,
    requester: 'pm',
    declineReason: 'Budget is set for this fiscal year. We will revisit in Q2.',
    template: {
      scope: 'Add four channels of wireless handheld and bodypack mics for the student ministry, with charging station.',
      reason: 'Owner request',
      scheduleDays: 1,
      lines: [
        ['equipment', 'Shure', 'ULXD4Q-G50', 'Quad wireless receiver', 1, 3380, 4560],
        ['equipment', 'Shure', 'ULXD2/SM58-G50', 'Wireless handheld', 4, 640, 865],
        ['equipment', 'Shure', 'SBC450', 'Networked charging station', 1, 610, 825],
        ['labor', 'Install tech', 'Rack, antenna and test', 6],
        ['labor', 'Programmer', 'Add channels to console and DSP', 3],
      ],
    },
  },
]

const atOffset = (base: string, days: number, hour?: number) => {
  const d = new Date(new Date(base).getTime() + days * 86400000)
  if (hour !== undefined) d.setUTCHours(hour, 0, 0, 0)
  return d.toISOString()
}

function buildLines(coId: Id, specs: LineSpec[]): ChangeOrderLine[] {
  return specs.map((s, i) => {
    const id = `${coId}-l${i + 1}`
    if (s[0] === 'labor') {
      const rate = LABOR_RATES[s[1]]
      return { id, kind: 'labor', laborRole: s[1], description: s[2], qty: s[3], unit: 'hr', unitCost: rate.cost, unitPrice: rate.price }
    }
    if (s[0] === 'equipment')
      return { id, kind: 'equipment', manufacturer: s[1], partNumber: s[2], description: s[3], qty: s[4], unit: 'ea', unitCost: s[5], unitPrice: s[6], irLineId: null }
    return { id, kind: 'other', description: s[1], qty: 1, unit: 'lot', unitCost: s[2], unitPrice: s[3] }
  })
}

export function seedChangeOrders(db: DemoDatabase, todayStart: string) {
  const before = { notices: new Set(db.notifications.map((n) => n.id)), outbox: new Set(db.outbox.map((o) => o.id)) }
  const directorId = db.users.find((u) => u.title === 'Director of Engineering')?.id ?? null

  db.projects.forEach((project) => {
    const pc = project.code.toLowerCase()
    const team = db.projectMembers.filter((m) => m.projectId === project.id)
    const deId = team.find((m) => m.role === 'de')?.userId ?? project.pmId
    const leadId = team.find((m) => m.role === 'lead')?.userId ?? project.pmId
    const client = db.organizations.find((o) => o.id === project.clientOrgId)
    const signer =
      (project.code === 'P-1042' ? db.users.find((u) => u.id === CLIENT_USER_ID)?.name : undefined) ??
      db.contacts.find((c) => c.company === client?.name)?.name ??
      'Owner representative'
    const clientIds = team.filter((m) => m.role === 'client').map((m) => m.userId)

    const base = (id: Id, n: number, title: string, t: Template, status: ChangeOrderStatus, requestedAt: string, source: ChangeOrderSource, requestedById: Id): ChangeOrder => ({
      id,
      projectId: project.id,
      number: `CO-${String(n).padStart(3, '0')}`,
      title,
      scope: t.scope,
      reason: t.reason,
      source,
      status,
      scheduleDays: t.scheduleDays,
      lines: buildLines(id, t.lines),
      requestedById,
      requestedAt,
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
      updatedAt: requestedAt,
    })

    let seq = 0
    const log = (co: ChangeOrder, actorId: Id, at: string, field?: string, oldValue?: string | null, newValue?: string | null) =>
      db.activity.push({ id: `a-${co.id}-${++seq}`, entity: 'changeOrder', entityId: co.id, projectId: project.id, actorId, action: field ? 'updated' : 'created', field, oldValue, newValue, at })

    /** Walk a CO through request, pricing and internal approval up to `to`, with history */
    const walk = (co: ChangeOrder, to: ChangeOrderStatus, requestedAt: string, approvedAt: string) => {
      log(co, co.requestedById, requestedAt)
      if (to === 'requested') return
      log(co, project.pmId, atOffset(requestedAt, 0.1), 'status', 'requested', 'pricing')
      if (to === 'pricing') return
      const submitAt = atOffset(approvedAt, -1)
      co.round = 1
      log(co, project.pmId, submitAt, 'status', 'pricing', 'review')
      const steps = requiredApprovalSteps(co)
      co.approvals.push({ step: 'engineering', round: 1, decision: 'approved', byId: deId, at: atOffset(submitAt, 0.2), note: '' })
      log(co, deId, atOffset(submitAt, 0.2), 'approval', null, 'Approved engineering review')
      if (to === 'review') return
      if (steps.includes('director') && directorId) {
        co.approvals.push({ step: 'director', round: 1, decision: 'approved', byId: directorId, at: approvedAt, note: '' })
        log(co, directorId, approvedAt, 'approval', null, 'Approved director approval')
      }
      log(co, steps.includes('director') && directorId ? directorId : deId, approvedAt, 'status', 'review', 'approved')
    }

    const sendDoc = (co: ChangeOrder, docId: Id, draftRevId: Id, sentAt: string) => {
      co.documentId = docId
      co.sentAt = sentAt
      co.sentById = project.pmId
      log(co, project.pmId, sentAt, 'status', 'approved', 'sent')
      const rev = db.revisions.find((r) => r.id === draftRevId)
      if (rev) rev.value = changeOrderTotals(co).price
    }

    // ---------- The three CO documents every project already has ----------
    ;[1, 2, 3].forEach((n) => {
      const docId = `d-${pc}-co${n}`
      const doc = db.documents.find((d) => d.id === docId)
      if (!doc) return
      const t = TEMPLATES[doc.title]
      const draft = db.revisions.find((r) => r.id === `${docId}-d`)!
      const signedRev = db.revisions.find((r) => r.id === `${docId}-s`)
      const sentAt = draft.issuedAt
      const requestedAt = atOffset(sentAt, -9, 14)
      const co = base(`co-${pc}-${n}`, n, doc.title, t, signedRev ? 'signed' : 'sent', requestedAt, { kind: 'client', ref: 'Owner meeting' }, project.pmId)
      walk(co, 'approved', requestedAt, atOffset(sentAt, -1))
      sendDoc(co, docId, draft.id, sentAt)
      if (signedRev) {
        signedRev.value = changeOrderTotals(co).price
        signedRev.changeSummary = `Signed by ${signer} in the client portal`
        co.signatureName = signer
        co.clientDecidedAt = signedRev.issuedAt
        co.clientDecidedById = clientIds[0] ?? project.pmId
        log(co, co.clientDecidedById, signedRev.issuedAt, 'status', 'sent', 'signed')
        // Grace Fellowship CO-002 is signed but not yet in D365, for the demo
        if (!(project.code === 'P-1042' && n === 2)) {
          co.d365 = { number: `${project.number}-${co.number}`, syncedAt: atOffset(signedRev.issuedAt, 1, 15), syncedById: project.pmId }
          log(co, project.pmId, co.d365.syncedAt, 'd365', null, co.d365.number)
        }
      }
      co.updatedAt = db.activity.filter((a) => a.entityId === co.id).reduce((m, a) => (a.at > m ? a.at : m), requestedAt)
      db.changeOrders.push(co)
    })

    if (project.code !== 'P-1042') return

    // ---------- Grace Fellowship: one CO in every other state ----------
    const issues = db.issues.filter((i) => i.projectId === project.id)
    const issueLike = (text: string) => issues.find((i) => i.title.toLowerCase().includes(text)) ?? issues[0]
    const sources: Record<number, ChangeOrderSource> = {
      4: { kind: 'issue', issueId: issueLike('stage pocket')?.id ?? null },
      5: { kind: 'rfi', ref: 'RFI-012' },
      6: { kind: 'field', ref: 'Walk with the youth pastor' },
      7: { kind: 'issue', issueId: issueLike('camera 3')?.id ?? null },
      8: { kind: 'client', ref: 'Owner meeting' },
    }
    GRACE_EXTRAS.forEach((x) => {
      const requestedAt = atOffset(todayStart, -x.daysAgo - 3, 15)
      const approvedAt = atOffset(todayStart, -x.daysAgo, 16)
      const co = base(`co-${pc}-${x.n}`, x.n, x.title, x.template, x.status, requestedAt, sources[x.n], x.requester === 'lead' ? leadId : project.pmId)
      if (x.status === 'requested') {
        co.requestedAt = atOffset(todayStart, -1, 21)
        log(co, co.requestedById, co.requestedAt)
        co.updatedAt = co.requestedAt
      } else {
        walk(co, x.status === 'declined' ? 'approved' : x.status, requestedAt, approvedAt)
      }
      if (x.status === 'declined') {
        // It went out as a draft and came back declined: the draft revision is void and it is off the billing log
        const docId = `d-${pc}-co${x.n}`
        const sentAt = atOffset(approvedAt, 0.2)
        db.documents.push({ id: docId, projectId: project.id, type: 'Change Order', number: co.number, title: co.title, sharePointItemId: `sp-${docId}`, currentRevisionId: `${docId}-d` })
        db.revisions.push({
          id: `${docId}-d`,
          documentId: docId,
          label: 'Draft',
          purpose: 'Draft',
          status: 'void',
          issuedById: project.pmId,
          issuedAt: sentAt,
          changeSummary: 'Sent to owner for signature',
          sharePointVersionId: '1.0',
          value: changeOrderTotals(co).price,
          fileName: `${project.code} ${co.number} ${co.title}.pdf`,
        })
        sendDoc(co, docId, `${docId}-d`, sentAt)
        co.clientDecidedAt = atOffset(sentAt, 2)
        co.clientDecidedById = clientIds[0] ?? project.pmId
        co.declineReason = x.declineReason ?? null
        log(co, co.clientDecidedById, co.clientDecidedAt, 'status', 'sent', 'declined')
      }
      co.updatedAt = db.activity.filter((a) => a.entityId === co.id).reduce((m, a) => (a.at > m ? a.at : m), co.requestedAt)
      db.changeOrders.push(co)
    })

    // ---------- Notices for the demo personas ----------
    const find = (n: number) => db.changeOrders.find((c) => c.id === `co-${pc}-${n}`)!
    const co4 = find(4)
    if (directorId)
      notify(db, {
        event: 'changeOrder.submitted',
        recipientIds: [directorId],
        actorId: project.pmId,
        title: `Approve ${co4.number}: ${co4.title}`,
        body: `Over $25,000, so it needs director approval. Engineering review is done.`,
        link: `/projects/${projectRefOf(project.id)}/change-orders/${co4.id}`,
        projectId: project.id,
        at: atOffset(todayStart, -3, 16),
      })
    const co3 = find(3)
    notify(db, {
      event: 'changeOrder.sent',
      recipientIds: clientIds,
      actorId: project.pmId,
      title: `Please review ${co3.number}: ${co3.title}`,
      body: `A change order is ready for your signature.`,
      link: `/portal/projects/${projectRefOf(project.id)}/change-orders/${co3.id}`,
      projectId: project.id,
      at: co3.sentAt ?? undefined,
    })
    const co2 = find(2)
    notify(db, {
      event: 'changeOrder.signed',
      recipientIds: [project.pmId],
      actorId: clientIds[0] ?? deId,
      title: `${signer} signed ${co2.number}`,
      body: `${co2.title}. Sync it to D365 to add it to the contract.`,
      link: `/projects/${projectRefOf(project.id)}/change-orders/${co2.id}`,
      projectId: project.id,
      at: co2.clientDecidedAt ?? undefined,
    })
  })

  // Stable ids and order, like the rest of the seeded inbox
  let n = 0
  db.notifications.forEach((x) => {
    if (!before.notices.has(x.id)) x.id = `n-co-${++n}`
  })
  db.notifications.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  let m = 0
  db.outbox.forEach((x) => {
    if (!before.outbox.has(x.id)) x.id = `ob-co-${++m}`
  })
  db.outbox.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

/**
 * Second pass, once RFIs and the D365 Items Required list exist: signed COs
 * that are in D365 put their equipment on the IR (linking the CO lines the IR
 * seed already carries), and the Grace Fellowship lobby display CO points at
 * the RFI it came from.
 */
export function linkSeedChangeOrders(db: DemoDatabase) {
  db.changeOrders
    .filter((co) => co.d365)
    .forEach((co) => {
      const ir = db.itemRequirements.filter((l) => l.projectId === co.projectId)
      if (!ir.length) return
      const stamp = ir[0]
      for (const line of pushChangeOrderToIr(db, co, stamp.modifiedBy)) line.modifiedAt = co.d365!.syncedAt
    })
  const grace = db.projects.find((p) => p.code === 'P-1042')
  const lobby = grace ? db.changeOrders.find((c) => c.projectId === grace.id && c.number === 'CO-005') : undefined
  const rfi = grace ? db.rfis.find((r) => r.projectId === grace.id && r.subject.toLowerCase().includes('lobby display')) : undefined
  if (lobby && rfi) lobby.source = { kind: 'rfi', rfiId: rfi.id, ref: rfiNumber(rfi.seq) }
}
