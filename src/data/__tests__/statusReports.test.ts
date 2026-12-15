import {
  buildStatusSnapshot,
  createStatusReportDraft,
  deleteStatusReportDraft,
  financialTotals,
  getProjectStatus,
  getStatusReport,
  listStatusReports,
  milestoneState,
  paymentStatus,
  publishProblems,
  publishStatusReport,
  reportWeekOf,
  signInAs,
  suggestNarrative,
  updateMilestone,
  updateStatusReportDraft,
} from '../api'
import { read, resetDemo, write } from '../store'
import { shiftISO, todayISO } from '@/lib/dates'

const MARCUS = 'u-marcus-bell'
const GRACE = 'p-p-1042'
const METRO = 'p-p-1085'

beforeEach(async () => {
  resetDemo()
  await signInAs(MARCUS)
})

describe('helpers', () => {
  it('derives milestone state from percent and dates', () => {
    expect(milestoneState({ start: '2026-01-01', target: '2026-02-01', percentComplete: 100 }, '2026-03-01')).toBe('Complete')
    expect(milestoneState({ start: '2026-01-01', target: '2026-02-01', percentComplete: 80 }, '2026-03-01')).toBe('Behind')
    expect(milestoneState({ start: '2026-01-01', target: '2026-02-01', percentComplete: 40 }, '2026-01-15')).toBe('In progress')
    expect(milestoneState({ start: '2026-01-01', target: '2026-02-01', percentComplete: 0 }, '2025-12-15')).toBe('Not started')
  })

  it('derives payment status', () => {
    expect(paymentStatus(0, 0)).toBe('Not invoiced')
    expect(paymentStatus(100, 0)).toBe('Invoiced')
    expect(paymentStatus(100, 40)).toBe('Partly paid')
    expect(paymentStatus(100, 100)).toBe('Paid')
  })

  it('adds change orders to the contract and works out what is left to invoice', () => {
    const t = financialTotals(1000, [{ invoiced: 500, paid: 500 }, { invoiced: 100.1, paid: 0 }], [100.1, 50])
    expect(t).toEqual({ contract: 1150.1, invoiced: 600.1, paid: 500, remaining: 550 })
  })

  it('reports run Monday to Monday', () => {
    expect(reportWeekOf('2026-12-10')).toBe('2026-12-07')
  })

  it('needs a summary, completed and looking ahead before publishing', () => {
    expect(publishProblems({ narrative: { summary: ' ', completed: [''], lookingAhead: [], risks: [], needFromClient: [] } })).toHaveLength(3)
    expect(publishProblems({ narrative: { summary: 'Fine', completed: ['A'], lookingAhead: ['B'], risks: [], needFromClient: [] } })).toEqual([])
  })
})

describe('seed', () => {
  it('gives every project the report data: key people, six milestones, a billing log', () => {
    const db = read()
    for (const p of db.projects) {
      expect(p.accountExecId && p.coordinatorId && p.leadershipId && p.techOpsId).toBeTruthy()
      expect(p.contractValue).toBeGreaterThan(0)
      expect(db.milestones.filter((m) => m.projectId === p.id)).toHaveLength(6)
      const lines = db.billingLines.filter((l) => l.projectId === p.id)
      expect(lines.filter((l) => l.kind === 'milestone').reduce((a, l) => a + (l.percentOfContract ?? 0), 0)).toBe(100)
      // Change order lines come from live CO documents (a declined CO's voided draft is off the log); the team schedule projects have none yet
      const cos = db.documents.filter(
        (d) => d.projectId === p.id && d.type === 'Change Order' && db.revisions.find((r) => r.id === d.currentRevisionId)?.status !== 'void',
      ).length
      expect(lines.filter((l) => l.kind === 'changeOrder')).toHaveLength(cos)
    }
  })

  it('seeds three published weeks for projects past handoff, none for handoff', () => {
    const db = read()
    expect(db.statusReports.filter((r) => r.projectId === GRACE && r.status === 'published')).toHaveLength(3)
    expect(db.statusReports.filter((r) => r.projectId === METRO)).toHaveLength(0)
    expect(db.statusReports.every((r) => r.snapshot)).toBe(true)
  })
})

describe('snapshot', () => {
  it('names the key team with contact details and the client phase', () => {
    const s = buildStatusSnapshot(read(), GRACE)!
    expect(s.team.map((t) => t.role)).toEqual(expect.arrayContaining(['leadership', 'techOps', 'accountExec', 'pm', 'coordinator', 'designEngineer', 'siteLead']))
    expect(s.team.find((t) => t.role === 'pm')).toMatchObject({ name: 'Marcus Bell' })
    expect(s.team.find((t) => t.role === 'accountExec')?.phone).toMatch(/555/)
    expect(s.phaseIndex).toBe(2)
    expect(s.milestones).toHaveLength(6)
  })

  it('takes change order values and status from the CO documents', () => {
    const db = read()
    const s = buildStatusSnapshot(db, GRACE)!
    const cos = s.financials.lines.filter((l) => l.label.startsWith('CO-'))
    expect(cos).toHaveLength(3)
    const unsigned = db.documents.find((d) => d.projectId === GRACE && d.number === 'CO-003')!
    expect(cos.find((l) => l.label.startsWith('CO-003'))!.contractStatus).toBe(db.revisions.find((r) => r.id === unsigned.currentRevisionId)!.purpose === 'Signed' ? 'Executed' : 'Pending')
    const coSum = cos.reduce((a, l) => a + l.value, 0)
    expect(s.financials.totals.contract).toBeCloseTo(s.financials.originalContract + coSum, 2)
    expect(s.financials.totals.remaining).toBeCloseTo(s.financials.totals.contract - s.financials.totals.invoiced, 2)
  })

  it('lists open client visible issues as action items', () => {
    const db = read()
    const s = buildStatusSnapshot(db, GRACE)!
    const expected = db.issues.filter((i) => i.projectId === GRACE && i.clientVisible && i.status !== 'Complete' && i.status !== 'Cancelled')
    expect(s.actionItems.filter((a) => a.kind !== 'rfi').map((a) => a.issueId).sort()).toEqual(expected.map((i) => i.id).sort())
  })
})

describe('drafts and publishing', () => {
  it('starts a draft that carries over health and client asks from the last report', async () => {
    const last = read().statusReports.filter((r) => r.projectId === GRACE).sort((a, b) => b.weekOf.localeCompare(a.weekOf))[0]
    const draft = await createStatusReportDraft(GRACE)
    expect(draft.status).toBe('draft')
    expect(draft.weekOf).toBe(reportWeekOf(todayISO()))
    expect(draft.health).toEqual(last.health)
    expect(draft.narrative.summary).toBe(last.narrative.summary)
    expect(draft.narrative.needFromClient).toEqual(last.narrative.needFromClient)
    // Only one draft at a time
    expect((await createStatusReportDraft(GRACE)).id).toBe(draft.id)
  })

  it('saves edits, then publish freezes the data and emails the team and owner rep', async () => {
    const draft = await createStatusReportDraft(GRACE)
    await updateStatusReportDraft(draft.id, {
      health: { schedule: 'At risk' },
      narrative: { summary: 'Racks are in.', completed: ['Set racks', ' '], lookingAhead: ['Program the DSP'] },
    })
    const outboxBefore = read().outbox.length
    const published = await publishStatusReport(draft.id)
    expect(published.status).toBe('published')
    expect(published.health.schedule).toBe('At risk')
    expect(published.narrative.completed).toEqual(['Set racks'])
    expect(published.snapshot?.project.name).toBe('Grace Fellowship Worship Center')
    const email = read().outbox.slice(0, read().outbox.length - outboxBefore).find((m) => m.channel === 'email' && m.event === 'statusReport.published')
    expect(email?.to).toContain('jholloway@gracefellowship.example')
    expect(email?.link).toBe(`/projects/${GRACE}/status/${draft.id}`)
    await expect(updateStatusReportDraft(draft.id, { narrative: { summary: 'x' } })).rejects.toThrow(/published/)

    const list = await listStatusReports(GRACE)
    expect(list[0]).toMatchObject({ id: draft.id, status: 'published', publishedByName: 'Marcus Bell' })
  })

  it('keeps a published report as sent when project data changes later', async () => {
    const id = read().statusReports.find((r) => r.projectId === GRACE)!.id
    const before = (await getStatusReport(id))!.snapshot.milestones[2].percentComplete
    await updateMilestone('ms-p-1042-2', { percentComplete: before === 100 ? 50 : 100 })
    expect((await getStatusReport(id))!.snapshot.milestones[2].percentComplete).toBe(before)
  })

  it('refuses to publish an empty report and can delete a draft', async () => {
    // Marcus is not on Metro: an admin runs this one
    await signInAs('u-andy-egan')
    const draft = await createStatusReportDraft(METRO)
    await updateStatusReportDraft(draft.id, { narrative: { summary: '', completed: [], lookingAhead: [] } })
    await expect(publishStatusReport(draft.id)).rejects.toThrow(/summary/)
    await deleteStatusReportDraft(draft.id)
    expect((await getProjectStatus(METRO))!.draft).toBeNull()
  })
})

describe('milestones and suggestions', () => {
  it('audits schedule changes and rejects a target before the start', async () => {
    const m = read().milestones.find((x) => x.id === 'ms-p-1042-3')!
    await updateMilestone(m.id, { percentComplete: 25 })
    expect(read().activity.some((a) => a.entity === 'milestone' && a.entityId === m.id && a.field === 'percentComplete' && a.newValue === '25')).toBe(true)
    await expect(updateMilestone(m.id, { target: shiftISO(m.start, -1) })).rejects.toThrow(/before the start/)
  })

  it('suggests completed items from issues closed this week and risks from blocking items', () => {
    write((db) => {
      const i = db.issues.find((x) => x.projectId === GRACE && x.status === 'In Progress')!
      i.status = 'Complete'
      i.closedDate = todayISO()
      i.title = 'Swap the failed DSP card'
      const j = db.issues.find((x) => x.projectId === GRACE && x.status === 'Not Started')!
      j.tags = ['blocking commissioning']
      j.title = 'Stage box fiber is damaged'
    })
    const s = suggestNarrative(read(), GRACE)
    expect(s.completed).toContain('Swap the failed DSP card')
    expect(s.risks.some((r) => r.startsWith('Stage box fiber is damaged'))).toBe(true)
  })
})
