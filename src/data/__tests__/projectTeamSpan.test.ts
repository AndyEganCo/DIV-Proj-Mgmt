import { describe, expect, it } from 'vitest'
import { bookedSpans, d365Finished, projectTeamSpan, UNDATED_DAYS } from '@/data/api/scheduling'
import type { ProjectD365Info } from '@/data/types'

const today = '2026-12-15'
const d365 = (over: Partial<ProjectD365Info> = {}): ProjectD365Info => ({
  status: 'Integration',
  stage: 'In process',
  projectType: null,
  legalEntity: null,
  contractId: null,
  customerName: null,
  salesEngineer: null,
  coordinator: null,
  programManager: null,
  actualStart: null,
  actualEnd: null,
  importedAt: '2026-12-14T00:00:00Z',
  ...over,
})
// What a D365 import stores: the import day as every project date
const imported = (over: Partial<ProjectD365Info> = {}) => ({ startDate: '2026-12-14', substantialCompletion: '2026-12-14', d365: d365(over) })
const noMember = { start: undefined, end: undefined }

describe('project teams span', () => {
  it('reads finished from the D365 status or stage', () => {
    expect(d365Finished({ d365: d365({ status: 'Complete' }) })).toBe(true)
    expect(d365Finished({ d365: d365({ status: 'Integration', stage: 'Cost Complete' }) })).toBe(true)
    expect(d365Finished({ d365: d365({ status: 'Close-out' }) })).toBe(false)
    expect(d365Finished({ d365: d365({ status: 'Planning' }) })).toBe(false)
    expect(d365Finished({})).toBe(false)
  })

  it('never uses the import day as project dates', () => {
    const s = projectTeamSpan(imported(), noMember, undefined, today)
    expect(s.undated).toBe(true)
    expect(s.start).toBe(today)
    expect(s.finished).toBe(false)
  })

  it('gives an open project with no dates a stand in bar from today', () => {
    const s = projectTeamSpan(imported({ status: 'New' }), noMember, undefined, today)
    expect(s).toMatchObject({ start: today, end: '2027-02-08', undated: true, custom: false })
    expect(UNDATED_DAYS).toBe(56)
  })

  it('uses D365 actual dates when the export has them', () => {
    const s = projectTeamSpan(imported({ actualStart: '2026-10-01', actualEnd: '2027-03-31' }), noMember, undefined, today)
    expect(s).toMatchObject({ start: '2026-10-01', end: '2027-03-31' })
    expect(s.undated).toBeUndefined()
  })

  it('falls back to the first and last day booked on the team schedule', () => {
    const booked = bookedSpans([
      { projectId: 'p1', start: '2026-11-02', end: '2026-11-20' },
      { projectId: 'p1', start: '2027-01-04', end: '2027-02-12' },
      { projectId: null, start: '2026-01-01', end: '2026-01-02' },
    ])
    expect(booked.get('p1')).toEqual({ start: '2026-11-02', end: '2027-02-12' })
    expect(projectTeamSpan(imported(), noMember, booked.get('p1'), today)).toMatchObject({ start: '2026-11-02', end: '2027-02-12' })
  })

  it('keeps a project still open in D365 on the board through today', () => {
    const s = projectTeamSpan(imported(), noMember, { start: '2026-09-01', end: '2026-10-30' }, today)
    expect(s).toMatchObject({ start: '2026-09-01', end: today, finished: false })
  })

  it('leaves a finished project where its dates end', () => {
    const s = projectTeamSpan(imported({ status: 'Complete' }), noMember, { start: '2026-09-01', end: '2026-10-30' }, today)
    expect(s).toMatchObject({ start: '2026-09-01', end: '2026-10-30', finished: true })
  })

  it('prefers dates set by hand on the member', () => {
    const s = projectTeamSpan(imported(), { start: '2027-01-05', end: '2027-02-01' }, { start: '2026-09-01', end: '2026-10-30' }, today)
    expect(s).toMatchObject({ start: '2027-01-05', end: '2027-02-01', custom: true })
  })

  it('uses the project dates for projects added in the app', () => {
    expect(projectTeamSpan({ startDate: '2026-11-01', substantialCompletion: '2027-04-01' }, noMember, undefined, today)).toMatchObject({ start: '2026-11-01', end: '2027-04-01' })
  })
})
