import { shiftISO, todayISO } from '@/lib/dates'
import {
  assignHandoffRole,
  canManageHandoff,
  countNewConversions,
  getHandoffCandidates,
  handoffStage,
  isNewSince,
  listConversions,
  listConversionsIn,
  markConversionsSeen,
  setHandoffCheck,
  signInAs,
  startEngineering,
  syncConversionsFromD365,
} from '../api'
import { read, resetDemo } from '../store'

const row = async (code: string, days = 90) => (await listConversions({ days })).rows.find((r) => r.project.code === code)!

describe('recently converted projects', () => {
  beforeEach(() => {
    resetDemo()
    localStorage.clear()
  })

  it('seeds recent conversions, newest first, with contract value and team gaps', async () => {
    await signInAs('u-dana-whitfield')
    const list = await listConversions()
    expect(list.rows.map((r) => r.project.code)).toEqual(['HOWATLAN-0021301', 'HOWATLAN-0021305', 'HOWATLAN-0021309', 'HOWATLAN-0021185'])
    expect(list.totals.contractValue).toBe(486250 + 212800 + 1148000 + 1872400)
    expect(list.pendingInD365).toBe(2)
    const cornerstone = list.rows[0]
    expect(cornerstone.unfilled).toEqual(['de', 'lead'])
    expect(cornerstone.stage).toBe('Not started')
    expect(cornerstone.team.pm[0].name).toBe('Erin Castillo')
    expect(cornerstone.daysSinceConvert).toBe(1)
    const summit = list.rows.find((r) => r.project.code === 'HOWATLAN-0021309')!
    expect(summit.unfilled).toEqual([])
    expect(summit.stepsDone).toBe(3)
    expect(summit.stage).toBe('In progress')
    // The 90 day window adds a project already in engineering
    const wide = await listConversions({ days: 90 })
    expect(wide.rows.find((r) => r.project.code === 'HOWATLAN-0021163')?.stage).toBe('Handed off')
  })

  it('filters by region, stage and unfilled roles', () => {
    const db = read()
    expect(listConversionsIn(db, { region: 'Corporate' }).rows.map((r) => r.project.code)).toEqual(['HOWATLAN-0021305'])
    expect(listConversionsIn(db, { stage: 'Not started' }).rows.map((r) => r.project.code)).toEqual(['HOWATLAN-0021301'])
    expect(listConversionsIn(db, { unfilledOnly: true }).rows.every((r) => r.unfilled.length > 0)).toBe(true)
    expect(listConversionsIn(db, { days: 14 }).rows.map((r) => r.project.code)).toEqual(['HOWATLAN-0021301', 'HOWATLAN-0021305', 'HOWATLAN-0021309'])
  })

  it('works out the handoff stage', () => {
    expect(handoffStage({ stage: 'handoff' }, 0)).toBe('Not started')
    expect(handoffStage({ stage: 'handoff' }, 2)).toBe('In progress')
    expect(handoffStage({ stage: 'handoff' }, 4)).toBe('Ready for engineering')
    expect(handoffStage({ stage: 'engineering' }, 4)).toBe('Handed off')
  })

  it('marks what is new since the last visit', async () => {
    const today = todayISO()
    expect(isNewSince({ syncedAt: `${shiftISO(today, -3)}T10:00:00.000Z` }, null, today)).toBe(true)
    expect(isNewSince({ syncedAt: `${shiftISO(today, -9)}T10:00:00.000Z` }, null, today)).toBe(false)
    expect(isNewSince({ syncedAt: '2026-01-02T10:00:00.000Z' }, '2026-01-01T10:00:00.000Z')).toBe(true)

    await signInAs('u-marcus-bell')
    expect(await countNewConversions()).toBe(2)
    await markConversionsSeen()
    expect(await countNewConversions()).toBe(0)
    expect((await listConversions()).lastSeenAt).not.toBeNull()
    await syncConversionsFromD365()
    expect(await countNewConversions()).toBe(2)
  })

  it('syncs new conversions from D365 once and tells directors and PMs', async () => {
    await signInAs('u-marcus-bell')
    const result = await syncConversionsFromD365()
    expect(result.added.map((p) => p.code)).toEqual(['HOWATLAN-0021313', 'HOWATLAN-0021317'])
    const db = read()
    const newHope = db.projects.find((p) => p.code === 'HOWATLAN-0021313')!
    expect(newHope.stage).toBe('handoff')
    expect(newHope.pmId).toBe('u-marcus-bell')
    const notices = db.notifications.filter((n) => n.event === 'project.converted' && n.projectId === newHope.id)
    const told = notices.map((n) => n.userId)
    expect(told).toContain('u-dana-whitfield')
    expect(told).toContain('u-marcus-bell')
    expect(told).toContain('u-erin-castillo')
    expect(notices[0].body).toContain('$318,400')
    expect(notices[0].body).toContain('DE and install lead still to assign')
    expect(db.outbox.some((m) => m.event === 'project.converted' && m.subject.includes('HOWATLAN-0021313'))).toBe(true)
    // Running it again adds nothing
    expect((await syncConversionsFromD365()).added).toEqual([])
    expect(db.projects.filter((p) => p.code === 'HOWATLAN-0021313')).toHaveLength(1)
    expect((await listConversions()).pendingInD365).toBe(0)
  })

  it('lets the PM or a director fill roles, and tells the person', async () => {
    const db = read()
    const users = db.users
    const by = (id: string) => users.find((u) => u.id === id)!
    const project = db.projects.find((p) => p.code === 'HOWATLAN-0021301')!
    expect(canManageHandoff(by('u-erin-castillo'), project)).toBe(true)
    expect(canManageHandoff(by('u-dana-whitfield'), project)).toBe(true)
    expect(canManageHandoff(by('u-marcus-bell'), project)).toBe(false)

    await signInAs('u-marcus-bell')
    await expect(assignHandoffRole(project.id, 'de', 'u-sam-rivera')).rejects.toThrow(/PM or a director/)

    await signInAs('u-erin-castillo')
    const des = await getHandoffCandidates(project.id, 'de')
    expect(des[0].region).toBe('Faith & Performance')
    expect(des.some((u) => u.id === 'u-sam-rivera')).toBe(true)
    await assignHandoffRole(project.id, 'de', 'u-sam-rivera')
    await assignHandoffRole(project.id, 'lead', 'u-wes-harlan')
    const r = await row('HOWATLAN-0021301')
    expect(r.unfilled).toEqual([])
    expect(r.steps.find((s) => s.key === 'team')?.done).toBe(true)
    expect(read().notifications.some((n) => n.userId === 'u-wes-harlan' && n.event === 'project.roleAssigned' && n.title.includes('install lead'))).toBe(true)
    const audit = read().activity.filter((a) => a.entity === 'conversion' && a.field === 'team.de')
    expect(audit[0]).toMatchObject({ actorId: 'u-erin-castillo', oldValue: null, newValue: 'Sam Rivera' })
  })

  it('replaces the PM and hands ownership over', async () => {
    await signInAs('u-dana-whitfield')
    const project = read().projects.find((p) => p.code === 'HOWATLAN-0021301')!
    await assignHandoffRole(project.id, 'pm', 'u-marcus-bell')
    expect(read().projects.find((p) => p.id === project.id)!.pmId).toBe('u-marcus-bell')
    const r = await row('HOWATLAN-0021301')
    expect(r.team.pm.map((u) => u.id)).toEqual(['u-marcus-bell'])
    expect(read().activity[0]).toMatchObject({ field: 'team.pm', oldValue: 'Erin Castillo', newValue: 'Marcus Bell' })
  })

  it('runs the handoff checklist through to engineering', async () => {
    await signInAs('u-priya-raman')
    const summit = await row('HOWATLAN-0021309')
    await expect(startEngineering(summit.project.id)).rejects.toThrow(/Finish the handoff checklist/)
    await setHandoffCheck(summit.conversion.id, 'toldVsSold', true)
    const ready = await row('HOWATLAN-0021309')
    expect(ready.stage).toBe('Ready for engineering')
    expect(ready.steps.find((s) => s.key === 'toldVsSold')?.doneBy).toBe('Priya Raman')
    await startEngineering(summit.project.id)
    expect(read().projects.find((p) => p.id === summit.project.id)!.stage).toBe('engineering')
    expect((await row('HOWATLAN-0021309')).stage).toBe('Handed off')
    expect(read().notifications.some((n) => n.userId === 'u-tasha-king' && n.title.includes('into engineering'))).toBe(true)
  })

  it('needs a date to schedule kickoff', async () => {
    await signInAs('u-erin-castillo')
    const r = await row('HOWATLAN-0021301')
    await expect(setHandoffCheck(r.conversion.id, 'kickoff', true)).rejects.toThrow(/kickoff date/)
    const date = shiftISO(todayISO(), 5)
    await setHandoffCheck(r.conversion.id, 'kickoff', true, { kickoffDate: date })
    const after = await row('HOWATLAN-0021301')
    expect(after.conversion.kickoffDate).toBe(date)
    expect(after.stage).toBe('In progress')
    await setHandoffCheck(r.conversion.id, 'kickoff', false)
    expect((await row('HOWATLAN-0021301')).conversion.kickoffDate).toBeNull()
  })
})
