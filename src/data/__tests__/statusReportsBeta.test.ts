import {
  buildStatusSnapshot,
  canEditProjectIn,
  createStatusReportDraft,
  getStatusReport,
  publishProblems,
  publishStatusReport,
  scheduleProblem,
  signInAs,
  standardKeyDates,
  updateStatusReportDraft,
} from '../api'
import { CLOUD_TABLES, toRow } from '../cloud/tables'
import { read, resetDemo, write } from '../store'
import { shiftISO, todayISO } from '@/lib/dates'

const MARCUS = 'u-marcus-bell'
const GRACE = 'p-p-1042'

/** A project like the beta's: no project schedule, no reports yet */
function asBetaProject(projectId: string) {
  write((db) => {
    db.milestones = db.milestones.filter((m) => m.projectId !== projectId)
    db.statusReports = db.statusReports.filter((r) => r.projectId !== projectId)
  })
}

beforeEach(async () => {
  resetDemo()
  await signInAs(MARCUS)
})

describe('key dates on the report (beta)', () => {
  it('spreads the standard milestones from today to est. completion', () => {
    const rows = standardKeyDates('2027-01-04', '2027-03-01')
    expect(rows.map((r) => r.name)).toEqual([
      'Design completed and approved',
      'Equipment procurement and delivery',
      'On site installation',
      'On site commissioning',
      'Client training and turnover',
      'Punch list',
    ])
    expect(rows[0].start).toBe('2027-01-04')
    expect(rows.at(-1)!.target).toBe('2027-03-01')
    for (const r of rows) expect(r.target >= r.start).toBe(true)
    for (let i = 1; i < rows.length; i++) expect(rows[i].start > rows[i - 1].start).toBe(true)
    // A completion date in the past still gives a sensible plan
    const late = standardKeyDates('2027-01-04', '2026-12-01')
    expect(late.at(-1)!.target > '2027-01-04').toBe(true)
  })

  it('checks typed dates before publishing', () => {
    expect(scheduleProblem([{ name: 'Rough in', start: '2027-01-10', target: '2027-01-05', percentComplete: 0 }])).toBe('Rough in ends before it starts.')
    expect(scheduleProblem([{ name: '', start: '', target: '', percentComplete: 0 }])).toBeNull()
    const narrative = { summary: 'x', completed: ['a'], lookingAhead: ['b'], risks: [], needFromClient: [] }
    expect(publishProblems({ narrative, schedule: [{ name: 'Rough in', start: '', target: '2027-01-05', percentComplete: 0 }] })[0]).toMatch(/start and target/)
  })

  it('uses the report key dates and phase pick in the snapshot', () => {
    const snap = buildStatusSnapshot(read(), GRACE, todayISO(), {
      phaseIndex: 3,
      schedule: [
        { name: 'Rough in', start: '2026-12-01', target: '2026-12-20', percentComplete: 50 },
        { name: '  ', start: '2026-12-01', target: '2026-12-20', percentComplete: 0 },
      ],
    })!
    expect(snap.phaseIndex).toBe(3)
    expect(snap.milestones.map((m) => m.name)).toEqual(['Rough in'])
    expect(snap.phaseEstCompletion).toBeNull()
    // A bad phase pick falls back to the project stage
    expect(buildStatusSnapshot(read(), GRACE, todayISO(), { phaseIndex: 9 })!.phaseIndex).toBe(buildStatusSnapshot(read(), GRACE)!.phaseIndex)
  })

  it('starts a draft with key dates on a project with no schedule, and carries them to next week', async () => {
    asBetaProject(GRACE)
    const draft = await createStatusReportDraft(GRACE)
    expect(draft.schedule).toEqual([])
    const view = await getStatusReport(draft.id)
    expect(view?.projectSchedule).toBe(false)
    expect(view?.canEdit).toBe(true)
    expect(view?.snapshot.milestones).toEqual([])

    const rows = standardKeyDates(todayISO(), shiftISO(todayISO(), 90))
    await updateStatusReportDraft(draft.id, {
      phaseIndex: 2,
      schedule: [...rows.slice(0, 2), { name: 'Extra', start: todayISO(), target: todayISO(), percentComplete: 140 }],
      narrative: { summary: 'Racks set.', completed: ['Racks set'], lookingAhead: ['Terminate FOH'] },
    })
    expect(read().statusReports.find((r) => r.id === draft.id)?.schedule?.[2].percentComplete).toBe(100)

    const published = await publishStatusReport(draft.id)
    expect(published.snapshot?.milestones).toHaveLength(3)
    expect(published.snapshot?.phaseIndex).toBe(2)

    const next = await createStatusReportDraft(GRACE)
    expect(next.id).not.toBe(draft.id)
    expect(next.phaseIndex).toBe(2)
    expect(next.schedule?.map((r) => r.name)).toEqual([rows[0].name, rows[1].name, 'Extra'])
  })

  it('keeps people off the team and not leads from starting or changing reports', async () => {
    const db = read()
    const outsider = db.users.find((u) => u.orgId === 'org-div' && !canEditProjectIn(db, u, GRACE))!
    expect(outsider).toBeTruthy()
    const draft = await createStatusReportDraft(GRACE)
    await signInAs(outsider.id)
    await expect(createStatusReportDraft(GRACE)).resolves.toMatchObject({ id: draft.id })
    await expect(updateStatusReportDraft(draft.id, { narrative: { summary: 'x' } })).rejects.toThrow(/project team and leads/)
    await expect(publishStatusReport(draft.id)).rejects.toThrow(/project team and leads/)
    expect((await getStatusReport(draft.id))?.canEdit).toBe(false)
    write((db) => {
      db.statusReports = db.statusReports.filter((r) => r.projectId !== GRACE)
    })
    await expect(createStatusReportDraft(GRACE)).rejects.toThrow(/project team and leads/)
  })
})

describe('status reports in Supabase', () => {
  it('saves reports to status_reports with their project', () => {
    const t = CLOUD_TABLES.find((x) => x.key === 'statusReports')!
    expect(t.table).toBe('status_reports')
    const r = read().statusReports[0]
    expect(toRow(t, r)).toMatchObject({ id: r.id, project_id: r.projectId })
  })

  it('sends a project only for status report history', () => {
    const t = CLOUD_TABLES.find((x) => x.key === 'activity')!
    expect(toRow(t, { id: 'a1', entity: 'statusReport', entityId: 'sr-1', projectId: 'p-1' }).project_id).toBe('p-1')
    expect(toRow(t, { id: 'a2', entity: 'issue', entityId: 'i-1', projectId: 'p-1' }).project_id).toBeNull()
    expect(toRow(t, { id: 'a3', entity: 'assignment', entityId: 'as-1' }).project_id).toBeNull()
  })
})
