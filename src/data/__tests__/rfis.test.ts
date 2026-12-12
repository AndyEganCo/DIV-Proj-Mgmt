import {
  buildRfiLog,
  buildStatusSnapshot,
  buildSubmittalLog,
  closeRfi,
  createRfi,
  createSubmittal,
  followUpRfi,
  getRfi,
  getSubmittal,
  listRfiRows,
  listSubmittalRows,
  orderByDate,
  orderRisk,
  respondToRfi,
  returnSubmittal,
  rfiDaysPastDue,
  rfiNumber,
  rfiStats,
  sendRfi,
  signInAs,
  submitSubmittal,
  submittalNumber,
  submittalStats,
  suggestNarrative,
  updateRfi,
  voidRfi,
} from '../api'
import { read, resetDemo } from '../store'
import { shiftISO, todayISO } from '@/lib/dates'

const MARCUS = 'u-marcus-bell'
const GRACE = 'p-p-1042'
const ARCHITECT = { kind: 'contact' as const, id: 'c-renee-calloway' }
const GC = { kind: 'contact' as const, id: 'c-carla-mendes' }

beforeEach(async () => {
  resetDemo()
  await signInAs(MARCUS)
})

describe('helpers', () => {
  it('numbers RFIs and submittals', () => {
    expect(rfiNumber(7)).toBe('RFI-07')
    expect(rfiNumber(112)).toBe('RFI-112')
    expect(submittalNumber(12)).toBe('SUB-012')
  })

  it('counts past due only while the answer is outstanding', () => {
    expect(rfiDaysPastDue({ status: 'Open', dueDate: '2026-01-01' }, '2026-01-05')).toBe(4)
    expect(rfiDaysPastDue({ status: 'Answered', dueDate: '2026-01-01' }, '2026-01-05')).toBe(0)
    expect(rfiDaysPastDue({ status: 'Open', dueDate: '2026-01-10' }, '2026-01-05')).toBe(0)
  })

  it('works out the order by date and the risk of ordering late', () => {
    const s = { status: 'Submitted' as const, action: null, requiredOnSite: '2026-03-01', leadTimeDays: 30 }
    expect(orderByDate(s)).toBe('2026-01-30')
    expect(orderRisk(s, '2026-02-02')).toBe('late')
    expect(orderRisk(s, '2026-01-26')).toBe('soon')
    expect(orderRisk(s, '2026-01-01')).toBeNull()
    expect(orderRisk({ ...s, status: 'Closed', action: 'Approved' }, '2026-02-02')).toBeNull()
  })
})

describe('seed', () => {
  it('gives every active project an RFI log and submittal log in mixed states', () => {
    const db = read()
    const rows = listRfiRows(db, GRACE)
    expect(rows.length).toBeGreaterThanOrEqual(6)
    expect(new Set(rows.map((r) => r.status))).toEqual(new Set(['Closed', 'Answered', 'Open', 'Draft']))
    expect(rows.some((r) => r.daysPastDue > 0)).toBe(true)
    const stats = rfiStats(rows)
    expect(stats.pastDue).toBeGreaterThan(0)
    expect(stats.avgDaysToAnswer).toBeGreaterThan(0)
    const subs = listSubmittalRows(db, GRACE)
    expect(new Set(subs.map((s) => s.status))).toEqual(new Set(['Closed', 'Submitted', 'Returned', 'Draft']))
    expect(submittalStats(subs).orderRisk).toBeGreaterThan(0)
    // SUB-001 rides on the existing Submittal document and its two revisions
    expect(subs.find((s) => s.number === 'SUB-001')).toMatchObject({ revision: 1, action: 'Approved as noted', documentLabel: 'HOWATLAN-0021142-SUB-01 Rev 1' })
  })
})

describe('RFI workflow', () => {
  it('drafts, sends, answers, follows up and closes with ball in court and notifications', async () => {
    const draft = await createRfi({ projectId: GRACE, subject: 'Mic jack heights', question: 'What height for the floor box mic jacks?', assignedTo: ARCHITECT, distribution: [GC], send: false })
    expect(draft).toMatchObject({ status: 'Draft', ballInCourt: { kind: 'user', id: MARCUS }, sentAt: null })
    const maxSeq = Math.max(...read().rfis.filter((r) => r.projectId === GRACE).map((r) => r.seq))
    expect(draft.seq).toBe(maxSeq)

    const outboxBefore = read().outbox.length
    const sent = await sendRfi(draft.id)
    expect(sent).toMatchObject({ status: 'Open', ballInCourt: ARCHITECT, dueDate: shiftISO(todayISO(), 7) })
    const emails = read().outbox.slice(0, read().outbox.length - outboxBefore).filter((m) => m.event === 'rfi.sent' && m.channel === 'email')
    expect(emails.flatMap((m) => m.to)).toEqual(expect.arrayContaining(['rcalloway@callowaylin.example', 'cmendes@brightbuild.example']))

    // A plain response keeps the ball where it is
    await respondToRfi(draft.id, { body: 'Looking at it today.', author: ARCHITECT, official: false })
    expect(read().rfis.find((r) => r.id === draft.id)!.status).toBe('Open')

    const answered = await respondToRfi(draft.id, { body: '18 inches AFF.', author: ARCHITECT, official: true, attachments: [{ name: 'SK-12.pdf', url: 'data:application/pdf;base64,AA==' }] })
    expect(answered).toMatchObject({ status: 'Answered', ballInCourt: { kind: 'user', id: MARCUS } })
    expect(answered.answeredAt).not.toBeNull()

    const again = await followUpRfi(draft.id, 'Does that hold at the stage lip too?')
    expect(again).toMatchObject({ status: 'Open', ballInCourt: ARCHITECT, answeredAt: null })
    await respondToRfi(draft.id, { body: 'Yes, same height.', author: ARCHITECT, official: true })

    const closed = await closeRfi(draft.id, 'Matches the IFC.')
    expect(closed).toMatchObject({ status: 'Closed', ballInCourt: null })

    const detail = (await getRfi(draft.id))!
    expect(detail.messages.map((m) => m.kind)).toEqual(['question', 'response', 'answer', 'question', 'answer', 'note'])
    expect(detail.messages[2]).toMatchObject({ authorName: 'Renee Calloway', loggedByName: 'Marcus Bell', attachments: [{ name: 'SK-12.pdf' }] })
    expect(detail.activity.filter((a) => a.field === 'status').map((a) => a.newValue)).toEqual(['Closed', 'Answered', 'Open', 'Answered', 'Open'])
  })

  it('refuses the wrong step for the status', async () => {
    const rfi = await createRfi({ projectId: GRACE, subject: 'A', question: 'B', assignedTo: ARCHITECT, send: true })
    await expect(sendRfi(rfi.id)).rejects.toThrow('Only a draft')
    await expect(followUpRfi(rfi.id, 'x')).rejects.toThrow('Only an answered')
    await expect(createRfi({ projectId: GRACE, subject: '', question: 'B', assignedTo: ARCHITECT, send: true })).rejects.toThrow('subject')
    await voidRfi(rfi.id, 'Covered by RFI-002')
    await expect(closeRfi(rfi.id)).rejects.toThrow()
  })

  it('audits field changes', async () => {
    const rfi = read().rfis.find((r) => r.projectId === GRACE && r.status === 'Open')!
    await updateRfi(rfi.id, { dueDate: '2030-01-01', costImpact: 'Yes' })
    const changes = read().activity.filter((a) => a.entityId === rfi.id && a.action === 'updated')
    expect(changes.map((c) => c.field).sort()).toEqual(['costImpact', 'dueDate'])
  })

  it('exports the log in Excel column order', () => {
    const log = buildRfiLog(read(), GRACE)
    expect(log.headers[0]).toBe('RFI #')
    expect(log.rows[0]['RFI #']).toBe('RFI-01')
    expect(log.rows.every((r) => Object.keys(r).length === log.headers.length)).toBe(true)
    const closed = log.rows.find((r) => r['RFI Status'] === 'Closed')!
    expect(closed['Response Summary']).not.toBe('')
    expect(closed['Response Status']).toBe('Responded')
    expect(log.rows.some((r) => r['RFI Status'] === 'Open follow-up required' && String(r['Follow-up Action']).startsWith('Follow up with'))).toBe(true)
    expect(log.rows.some((r) => r['RFI Status'] === 'Open review response')).toBe(true)
    expect(log.fileName).toMatch(/^HOWATLAN-0021142 RFI log/)
  })
})

describe('submittal workflow', () => {
  it('submits, returns for revision, resubmits and closes on approval', async () => {
    const s = await createSubmittal({ projectId: GRACE, title: 'Wireless mic product data', type: 'Product data', reviewer: ARCHITECT, requiredOnSite: shiftISO(todayISO(), 60), leadTimeDays: 21, submit: true })
    expect(s).toMatchObject({ status: 'Submitted', revision: 0, ballInCourt: ARCHITECT, dueDate: shiftISO(todayISO(), 14) })
    const doc = read().documents.find((d) => d.id === s.documentId)!
    expect(doc.type).toBe('Submittal')
    expect(read().revisions.find((r) => r.id === doc.currentRevisionId)!.label).toBe('Rev 0')

    const back = await returnSubmittal(s.id, { action: 'Revise and resubmit', body: 'Add frequency plan.' })
    expect(back).toMatchObject({ status: 'Returned', ballInCourt: { kind: 'user', id: MARCUS } })
    expect(read().notifications.some((n) => n.event === 'submittal.returned' && n.link.endsWith(s.id))).toBe(false) // never the actor

    const re = await submitSubmittal(s.id, { note: 'Frequency plan added.' })
    expect(re).toMatchObject({ status: 'Submitted', revision: 1, action: null })
    expect(read().revisions.filter((r) => r.documentId === doc.id).map((r) => `${r.label} ${r.status}`)).toEqual(['Rev 0 superseded', 'Rev 1 current'])

    const done = await returnSubmittal(s.id, { action: 'Approved', body: '' })
    expect(done).toMatchObject({ status: 'Closed', ballInCourt: null, action: 'Approved' })
    const detail = (await getSubmittal(s.id))!
    expect(detail.messages.map((m) => `${m.kind} ${m.revision}`)).toEqual(['submitted 0', 'review 0', 'submitted 1', 'review 1'])
    await expect(returnSubmittal(s.id, { action: 'Approved', body: '' })).rejects.toThrow()
  })

  it('notifies the preparer when someone else logs the review', async () => {
    const s = await createSubmittal({ projectId: GRACE, title: 'Cable schedule', type: 'Shop drawings', reviewer: ARCHITECT, submit: true })
    await signInAs('u-jordan-pike')
    await returnSubmittal(s.id, { action: 'Rejected', body: 'Wrong format.' })
    expect(read().notifications.find((n) => n.userId === MARCUS && n.event === 'submittal.returned')?.title).toMatch(/Rejected/)
  })

  it('exports the log with order by dates', () => {
    const log = buildSubmittalLog(read(), GRACE)
    expect(log.headers).toContain('Order by')
    expect(log.rows.some((r) => r['Order by'])).toBe(true)
  })
})

describe('status report', () => {
  it('lists open client visible RFIs with who has the ball', () => {
    const snap = buildStatusSnapshot(read(), GRACE)!
    const rfis = snap.actionItems.filter((a) => a.kind === 'rfi')
    expect(rfis.length).toBeGreaterThan(0)
    const open = read().rfis.filter((r) => r.projectId === GRACE && r.clientVisible && (r.status === 'Open' || r.status === 'Answered'))
    expect(rfis.map((a) => a.issueId).sort()).toEqual(open.map((r) => r.id).sort())
    expect(rfis.every((a) => a.number.startsWith('RFI-') && a.link?.includes('/rfis/'))).toBe(true)
    expect(rfis.some((a) => a.pastDue)).toBe(true)
  })

  it('asks the client for answers to RFIs in their court and flags submittals that hold up ordering', () => {
    const n = suggestNarrative(read(), GRACE)
    expect(n.needFromClient.some((l) => l.startsWith('Answer RFI-'))).toBe(true)
    expect(n.risks.some((l) => l.includes('order by date'))).toBe(true)
  })
})
