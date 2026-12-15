import { shiftISO } from '@/lib/dates'
import { notify } from '../api/notify'
import type { DemoDatabase, Id, PartyRef, Project, Rfi, RfiImpact, Submittal, SubmittalAction, SubmittalType, WorkflowMessage } from '../types'
import { projectRefOf } from '@/lib/projectRef'

/*
  RFI and submittal demo data. Fixed values only (no random stream), so the
  rest of the seed does not shift. Runs before the status report seed so
  published reports carry the RFI log.
*/

const NEW_CONTACTS = [
  { id: 'c-renee-calloway', name: 'Renee Calloway', email: 'rcalloway@callowaylin.example', company: 'Calloway Lin Architects', role: 'Project architect' },
  { id: 'c-graham-whitaker', name: 'Graham Whitaker', email: 'gwhitaker@studionorth.example', company: 'Studio North Architecture', role: 'Architect of record' },
  { id: 'c-nadia-farouk', name: 'Nadia Farouk', email: 'nfarouk@keystonestructural.example', company: 'Keystone Structural Engineers', role: 'Structural engineer' },
  { id: 'c-victor-lindqvist', name: 'Victor Lindqvist', email: 'vlindqvist@meridianmep.example', company: 'Meridian MEP Engineers', role: 'Electrical engineer of record' },
]

type To = 'architect' | 'gc' | 'owner' | 'structural' | 'electrical'

interface RfiTemplate {
  subject: string
  question: string
  proposal: string
  spec: string
  drawing: string
  to: To
  cost: RfiImpact
  schedule: RfiImpact
  clientVisible: boolean
  answer: string
  /** Ask on the current drawing revision */
  onDrawings: boolean
}

const RFIS: RfiTemplate[] = [
  {
    subject: 'Backing for the lobby display wall',
    question:
      'A-401 shows the lobby wall as metal stud with no blocking. The 98 inch display and mount need 3/4 inch fire treated plywood backing, 48 by 96 inches, centered at 60 inches AFF. Will the GC provide the backing before board goes up?',
    proposal: 'GC installs backing per AV-501 detail 3 before drywall. Diversified marks the location on site.',
    spec: '27 41 16',
    drawing: 'AV-501 detail 3',
    to: 'gc',
    cost: 'None',
    schedule: 'Yes',
    clientVisible: false,
    answer: 'Confirmed. Backing goes in with the framing inspection next week. Please have your lead mark the wall by Thursday.',
    onDrawings: true,
  },
  {
    subject: 'Conduit size from FOH to stage pocket SP-14',
    question:
      'AV-201 shows two 1 inch conduits from the FOH position to stage pocket SP-14. The fiber and the audio snake need a 2 inch conduit. Can the electrical contractor upsize one run to 2 inch with long sweeps?',
    proposal: 'Upsize the north run to 2 inch EMT with 24 inch radius sweeps. Keep the second run at 1 inch for control.',
    spec: '27 05 33',
    drawing: 'AV-201',
    to: 'electrical',
    cost: 'TBD',
    schedule: 'None',
    clientVisible: false,
    answer: 'Accepted. Upsize the north run to 2 inch. The EC will price the difference, expect a small add.',
    onDrawings: true,
  },
  {
    subject: 'Dedicated circuits for the AV racks',
    question:
      'The AV closet shows one 20A circuit at rack location R-2. The two racks need two dedicated 20A isolated ground circuits from the technical power panel. Please confirm the panel has the spaces.',
    proposal: 'Add two 20A IG circuits from panel TP-1, one per rack, with quad receptacles at the top of each rack.',
    spec: '27 05 26',
    drawing: 'E-301 and AV-601',
    to: 'electrical',
    cost: 'Yes',
    schedule: 'None',
    clientVisible: true,
    answer: 'TP-1 has the spaces. Two 20A IG circuits added on revised E-301 Rev 3, attached.',
    onDrawings: true,
  },
  {
    subject: 'Ceiling height at the projection screen',
    question:
      'The reflected ceiling plan shows the bulkhead at 14 feet 6 inches. The screen case needs 16 inches above the drop to fit. Please confirm the final ceiling height in the main room.',
    proposal: 'Raise the bulkhead to 15 feet 4 inches along the screen wall, or recess the case into the ceiling.',
    spec: '11 52 13',
    drawing: 'A-601 and AV-401',
    to: 'architect',
    cost: 'TBD',
    schedule: 'Yes',
    clientVisible: true,
    answer: 'Recess the case into the ceiling. Revised RCP and detail to follow in ASI 4.',
    onDrawings: true,
  },
  {
    subject: 'Owner furnished PTZ cameras',
    question:
      'The owner plans to reuse two existing PTZ cameras. Please confirm the make and model, and whether they output NDI or SDI only, so we can finish the video flow.',
    proposal: 'If they are SDI only, add two SDI to NDI converters at the camera positions.',
    spec: '27 41 16',
    drawing: 'AV-701',
    to: 'owner',
    cost: 'TBD',
    schedule: 'None',
    clientVisible: true,
    answer: 'They are Panasonic AW-HE40 units with SDI only. Go ahead with the converters.',
    onDrawings: false,
  },
  {
    subject: 'VLAN and IP scheme for the AV networks',
    question:
      'Before IFC we need the owner IT VLAN IDs, subnets and DHCP reservations for the Dante audio network and the control network, and whether multicast is allowed between them.',
    proposal: 'Two VLANs (Dante and control) with IGMP snooping on, static addresses for DSP and control processors.',
    spec: '27 41 00',
    drawing: 'AV-801',
    to: 'owner',
    cost: 'None',
    schedule: 'Yes',
    clientVisible: true,
    answer: 'VLAN 210 for Dante and VLAN 220 for control. IP schedule attached. Multicast stays inside VLAN 210.',
    onDrawings: false,
  },
  {
    subject: 'Rigging points for the main arrays',
    question:
      'Each main L and R array weighs 1,450 pounds with the grid. Please confirm the roof steel can take the point loads at the locations on AV-301, or provide a rigging beam detail.',
    proposal: 'Two points per array on the W12 beams at grid C and E, spread with a 6 foot spreader bar.',
    spec: '27 41 16',
    drawing: 'AV-301',
    to: 'structural',
    cost: 'TBD',
    schedule: 'Yes',
    clientVisible: false,
    answer: 'Beams at C and E are good for the loads shown. Use beam clamps rated for 2,000 pounds. Calc package attached.',
    onDrawings: true,
  },
  {
    subject: 'Lighting console location at FOH',
    question: 'The FOH plan shows the lighting console left of audio. The lighting designer wants it centered. Please confirm the final FOH layout so we can set the floor boxes.',
    proposal: 'Center lighting, audio to the right, video to the left. Floor boxes FB-3 and FB-4 move 4 feet east.',
    spec: '27 41 00',
    drawing: 'AV-102',
    to: 'architect',
    cost: 'None',
    schedule: 'None',
    clientVisible: false,
    answer: 'Owner prefers lighting centered. Move FB-3 and FB-4 as proposed.',
    onDrawings: true,
  },
]

type RfiScenario = 'closed' | 'answered' | 'open' | 'pastDue' | 'draft'

/** Which RFIs each project has, by template and state. Busier jobs carry more. */
const PLAN: Record<Project['stage'], [number, RfiScenario][]> = {
  handoff: [[5, 'draft']],
  engineering: [[5, 'closed'], [3, 'answered'], [6, 'pastDue'], [4, 'open'], [7, 'draft']],
  procurement: [[0, 'closed'], [1, 'closed'], [5, 'answered'], [3, 'pastDue'], [6, 'open']],
  install: [[1, 'closed'], [0, 'closed'], [5, 'closed'], [2, 'answered'], [3, 'pastDue'], [4, 'open'], [6, 'draft']],
  commissioning: [[0, 'closed'], [1, 'closed'], [2, 'closed'], [5, 'closed'], [4, 'answered'], [7, 'open']],
  closeout: [[0, 'closed'], [1, 'closed'], [2, 'closed']],
}

interface SubmittalTemplate {
  title: string
  type: SubmittalType
  spec: string
  leadTimeDays: number
}

const SUBMITTALS: SubmittalTemplate[] = [
  { title: 'Display and mount cut sheets', type: 'Product data', spec: '27 41 16', leadTimeDays: 28 },
  { title: 'Loudspeaker, amplifier and DSP product data', type: 'Product data', spec: '27 41 16', leadTimeDays: 35 },
  { title: 'Equipment rack elevations and wiring diagrams', type: 'Shop drawings', spec: '27 41 00', leadTimeDays: 21 },
  { title: 'Projector and projection screen product data', type: 'Product data', spec: '11 52 13', leadTimeDays: 42 },
  { title: 'Touch panel GUI mockup', type: 'Mockup', spec: '27 41 00', leadTimeDays: 0 },
  { title: 'Video wall mounting structure shop drawings', type: 'Shop drawings', spec: '27 41 16', leadTimeDays: 30 },
]

type SubScenario = 'approvedAfterResubmit' | 'inReview' | 'reviseResubmit' | 'pastDueAtRisk' | 'draft' | 'approved'
const SUB_PLAN: Record<Project['stage'], [number, SubScenario][]> = {
  handoff: [],
  engineering: [[0, 'approvedAfterResubmit'], [1, 'inReview'], [2, 'reviseResubmit'], [4, 'draft']],
  procurement: [[0, 'approvedAfterResubmit'], [1, 'inReview'], [2, 'reviseResubmit'], [3, 'pastDueAtRisk'], [4, 'draft']],
  install: [[0, 'approvedAfterResubmit'], [1, 'inReview'], [2, 'reviseResubmit'], [3, 'pastDueAtRisk'], [4, 'draft'], [5, 'approved']],
  commissioning: [[0, 'approvedAfterResubmit'], [1, 'approved'], [2, 'approved'], [5, 'approved']],
  closeout: [[0, 'approvedAfterResubmit'], [1, 'approved']],
}

const REVIEW_COMMENTS: Record<SubmittalAction, string> = {
  Approved: 'No exceptions taken.',
  'Approved as noted': 'Approved as noted. Confirm the mount finish is black and provide the seismic cable kit called out on the cut sheet.',
  'Revise and resubmit': 'Revise and resubmit. Show rack power and heat load per rack, and label every patch point to match the cable schedule.',
  Rejected: 'Rejected. Product does not meet the specified brightness.',
}

const at = (today: string, offset: number, hour: number) => `${shiftISO(today, offset)}T${String(hour).padStart(2, '0')}:20:00.000Z`

export function seedRfisAndSubmittals(db: DemoDatabase, today: string) {
  const seenNotifications = new Set(db.notifications.map((n) => n.id))
  const seenOutbox = new Set(db.outbox.map((m) => m.id))
  NEW_CONTACTS.forEach((c) => {
    if (!db.contacts.some((x) => x.id === c.id)) db.contacts.push(c)
  })
  const gc: PartyRef = { kind: 'contact', id: 'c-carla-mendes' }
  const structural: PartyRef = { kind: 'contact', id: 'c-nadia-farouk' }
  const electrical: PartyRef = { kind: 'contact', id: 'c-victor-lindqvist' }

  const msg = (m: Omit<WorkflowMessage, 'id' | 'attachments'> & { attachments?: WorkflowMessage['attachments'] }) =>
    db.workflowMessages.push({ attachments: [], ...m, id: `wm-${m.itemId}-${db.workflowMessages.filter((x) => x.itemId === m.itemId).length + 1}` })
  const act = (entity: 'rfi' | 'submittal', entityId: Id, projectId: Id, actorId: Id, action: string, when: string, field?: string, oldValue?: string, newValue?: string) =>
    db.activity.push({ id: `a-${entityId}-${db.activity.filter((a) => a.entityId === entityId).length + 1}`, entity, entityId, projectId, actorId, action, field, oldValue, newValue, at: when })

  db.projects.forEach((project, pIndex) => {
    const pc = project.code.toLowerCase()
    const team = db.projectMembers.filter((m) => m.projectId === project.id)
    const de = team.find((m) => m.role === 'de')?.userId ?? project.pmId
    const lead = team.find((m) => m.role === 'lead')?.userId ?? project.pmId
    const clientName = db.organizations.find((o) => o.id === project.clientOrgId)?.name
    const owner = db.contacts.find((c) => c.company === clientName)
    const architect: PartyRef = { kind: 'contact', id: pIndex % 2 === 0 ? 'c-renee-calloway' : 'c-graham-whitaker' }
    const partyFor: Record<To, PartyRef> = { architect, gc, owner: owner ? { kind: 'contact', id: owner.id } : architect, structural, electrical }
    const ownerRef: PartyRef[] = owner ? [{ kind: 'contact', id: owner.id }] : []
    const sp = project.sharePointUrl
    const dwgRev = db.revisions.find((r) => r.id === `d-${pc}-dwg-2`)
    const shift = pIndex % 3

    // ---------- RFIs ----------
    PLAN[project.stage].forEach(([t, scenario], i) => {
      const tpl = RFIS[t]
      const seq = i + 1
      const id = `rfi-${pc}-${seq}`
      const author = tpl.to === 'gc' || tpl.to === 'structural' ? lead : de
      const assignedTo = partyFor[tpl.to]
      // Older RFIs first: each later one was sent a little more recently
      const sentOffset = { closed: -62 + i * 7 - shift, answered: -13 - shift, open: -3, pastDue: -14 - shift, draft: 0 }[scenario]
      const sentAt = scenario === 'draft' ? null : at(today, sentOffset, 14)
      const answeredOffset = scenario === 'closed' ? sentOffset + 5 : scenario === 'answered' ? -2 : null
      const answeredAt = answeredOffset != null ? at(today, answeredOffset, 16) : null
      const closedAt = scenario === 'closed' ? at(today, answeredOffset! + 1, 15) : null
      const due = scenario === 'draft' ? null : shiftISO(today, sentOffset + 7)
      const status: Rfi['status'] = { closed: 'Closed', answered: 'Answered', open: 'Open', pastDue: 'Open', draft: 'Draft' }[scenario] as Rfi['status']
      const ballInCourt: PartyRef | null = status === 'Closed' ? null : status === 'Open' ? assignedTo : { kind: 'user', id: author }
      const created = sentAt ?? at(today, -1, 17)
      db.rfis.push({
        id,
        projectId: project.id,
        seq,
        subject: tpl.subject,
        question: tpl.question,
        proposal: tpl.proposal,
        specSection: tpl.spec,
        drawingRef: tpl.drawing,
        documentId: tpl.onDrawings && dwgRev ? dwgRev.documentId : null,
        revisionId: tpl.onDrawings && dwgRev ? dwgRev.id : null,
        issueId: null,
        status,
        ballInCourt,
        assignedTo,
        authorId: author,
        distribution: [{ kind: 'user', id: project.pmId } as PartyRef, ...(tpl.to === 'owner' ? [] : ownerRef), ...(tpl.to === 'gc' ? [] : [gc])].filter((p) => !(p.kind === 'user' && p.id === author)),
        costImpact: tpl.cost,
        scheduleImpact: tpl.schedule,
        dueDate: due,
        sentAt,
        answeredAt,
        closedAt,
        clientVisible: tpl.clientVisible,
        createdAt: created,
        updatedAt: closedAt ?? answeredAt ?? created,
      })
      act('rfi', id, project.id, author, 'created', sentAt ? at(today, sentOffset, 13) : created)
      if (!sentAt) return
      msg({ itemKind: 'rfi', itemId: id, author: { kind: 'user', id: author }, loggedById: null, kind: 'question', body: tpl.question, createdAt: sentAt, attachments: tpl.onDrawings ? [{ name: `${tpl.drawing.split(' ')[0]} markup.pdf`, url: `${sp}/RFIs/${id}-markup.pdf` }] : [] })
      act('rfi', id, project.id, author, 'sent', sentAt, 'status', 'Draft', 'Open')
      if (scenario === 'pastDue')
        msg({
          itemKind: 'rfi',
          itemId: id,
          author: { kind: 'user', id: project.pmId },
          loggedById: null,
          kind: 'response',
          body: 'Following up. We need this answer to hold the install schedule. Can you give us a date?',
          createdAt: at(today, -2, 13),
        })
      if (answeredAt) {
        msg({
          itemKind: 'rfi',
          itemId: id,
          author: assignedTo,
          loggedById: author,
          kind: 'answer',
          body: tpl.answer,
          createdAt: answeredAt,
          attachments: tpl.answer.includes('attached') ? [{ name: `${tpl.to === 'structural' ? 'Rigging calc package' : tpl.to === 'owner' ? 'IP schedule' : 'E-301 Rev 3'}.pdf`, url: `${sp}/RFIs/${id}-response.pdf` }] : [],
        })
        act('rfi', id, project.id, author, 'answered', answeredAt, 'status', 'Open', 'Answered')
      }
      if (closedAt) {
        msg({ itemKind: 'rfi', itemId: id, author: { kind: 'user', id: author }, loggedById: null, kind: 'note', body: 'Answer accepted. Drawings updated in the next IFC revision.', createdAt: closedAt })
        act('rfi', id, project.id, author, 'closed', closedAt, 'status', 'Answered', 'Closed')
      }
      // The PM sees the freshest answer in the bell
      if (scenario === 'answered')
        notify(db, {
          event: 'rfi.answered',
          recipientIds: [author, project.pmId],
          actorId: assignedTo.id,
          title: `${project.code} RFI-${String(seq).padStart(2, '0')} answered`,
          body: `${db.contacts.find((c) => c.id === assignedTo.id)?.name ?? 'The reviewer'} answered "${tpl.subject}". Review and close, or ask a follow up.`,
          link: `/projects/${projectRefOf(project.id)}/rfis/${id}`,
          projectId: project.id,
          at: answeredAt!,
        })
    })

    // ---------- Submittals ----------
    SUB_PLAN[project.stage].forEach(([t, scenario], i) => {
      const tpl = SUBMITTALS[t]
      const seq = i + 1
      const id = `sub-${pc}-${seq}`
      const reviewer = architect
      const preparedById = de
      const firstDoc = t === 0 ? db.documents.find((d) => d.id === `d-${pc}-sub1`) : undefined
      const base: Submittal = {
        id,
        projectId: project.id,
        seq,
        revision: 0,
        title: tpl.title,
        type: tpl.type,
        specSection: tpl.spec,
        documentId: firstDoc?.id ?? null,
        revisionId: null,
        status: 'Draft',
        action: null,
        ballInCourt: { kind: 'user', id: preparedById },
        reviewer,
        preparedById,
        distribution: [{ kind: 'user', id: project.pmId } as PartyRef, gc, ...ownerRef].filter((p) => !(p.kind === 'user' && p.id === preparedById)),
        dueDate: null,
        requiredOnSite: tpl.leadTimeDays ? shiftISO(project.installDate, 7 * i) : null,
        leadTimeDays: tpl.leadTimeDays || null,
        submittedAt: null,
        returnedAt: null,
        closedAt: null,
        createdAt: at(today, -70 + i * 5, 12),
        updatedAt: at(today, -70 + i * 5, 12),
      }
      const s = base
      const submit = (rev: number, offset: number, note: string) => {
        const when = at(today, offset, 15)
        msg({ itemKind: 'submittal', itemId: id, author: { kind: 'user', id: preparedById }, loggedById: null, kind: 'submitted', body: note, revision: rev, createdAt: when, attachments: [{ name: `${submittalNumberSeed(seq)} Rev ${rev} ${tpl.title}.pdf`, url: `${sp}/Submittals/${id}-r${rev}.pdf` }] })
        act('submittal', id, project.id, preparedById, rev === 0 ? 'submitted' : 'resubmitted', when, 'status', rev === 0 ? 'Draft' : 'Returned', 'Submitted')
        Object.assign(s, { revision: rev, status: 'Submitted', action: null, submittedAt: when, returnedAt: null, ballInCourt: reviewer, dueDate: shiftISO(today, offset + 14), updatedAt: when })
      }
      const ret = (action: SubmittalAction, offset: number) => {
        const when = at(today, offset, 17)
        const approved = action === 'Approved' || action === 'Approved as noted'
        msg({ itemKind: 'submittal', itemId: id, author: reviewer, loggedById: preparedById, kind: 'review', action, body: REVIEW_COMMENTS[action], revision: s.revision, createdAt: when, attachments: [{ name: `${submittalNumberSeed(seq)} Rev ${s.revision} reviewed.pdf`, url: `${sp}/Submittals/${id}-r${s.revision}-reviewed.pdf` }] })
        act('submittal', id, project.id, preparedById, 'returned', when, 'action', undefined, action)
        Object.assign(s, { action, returnedAt: when, status: approved ? 'Closed' : 'Returned', closedAt: approved ? when : null, ballInCourt: approved ? null : { kind: 'user', id: preparedById }, updatedAt: when })
      }
      act('submittal', id, project.id, preparedById, 'created', s.createdAt)
      switch (scenario) {
        case 'approvedAfterResubmit':
          submit(0, -50, 'Initial submittal for review and approval.')
          ret('Revise and resubmit', -40)
          submit(1, -33, 'Resubmitted with seismic mount data per comments 1 to 4.')
          ret('Approved as noted', -25)
          if (firstDoc) s.revisionId = `${firstDoc.id}-1`
          break
        case 'approved':
          submit(0, -30 + i, 'Submitted for review and approval.')
          ret('Approved', -18 + i)
          break
        case 'inReview':
          s.requiredOnSite = shiftISO(today, 45)
          submit(0, -6 - shift, 'Submitted for review and approval. Lead times are 5 weeks, so an answer by the due date keeps us on schedule.')
          break
        case 'reviseResubmit':
          // Order by lands this week: the resubmittal has to turn fast
          s.requiredOnSite = shiftISO(today, 26)
          submit(0, -15 - shift, 'Rack elevations, power and wiring diagrams for review.')
          ret('Revise and resubmit', -3)
          if (project.code === 'P-1042')
            notify(db, {
              event: 'submittal.returned',
              recipientIds: [preparedById, project.pmId],
              actorId: reviewer.id,
              title: `${project.code} ${submittalNumberSeed(seq)} Rev 0: Revise and resubmit`,
              body: `${db.contacts.find((c) => c.id === reviewer.id)?.name ?? 'The architect'} returned "${tpl.title}". Revise and resubmit.`,
              link: `/projects/${projectRefOf(project.id)}/submittals/${id}`,
              projectId: project.id,
              at: s.returnedAt!,
            })
          break
        case 'pastDueAtRisk':
          submit(0, -18, 'Submitted for review. The screen has a 6 week lead time, please prioritize.')
          s.requiredOnSite = shiftISO(today, 30)
          break
        case 'draft':
          break
      }
      db.submittals.push(s)
    })
  })

  // Stable ids, so the same day always seeds the same data
  db.notifications.filter((n) => !seenNotifications.has(n.id)).forEach((n, i) => (n.id = `n-wf-${i + 1}`))
  db.outbox.filter((m) => !seenOutbox.has(m.id)).forEach((m, i) => (m.id = `ob-wf-${i + 1}`))
  db.notifications.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  db.outbox.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

const submittalNumberSeed = (seq: number) => `SUB-${String(seq).padStart(3, '0')}`
