import {
  applyChecklistTemplate,
  canSignOff,
  checklistProgress,
  checklistStatus,
  getChecklist,
  getProjectChecklistSummary,
  issueTitleForLine,
  listChecklists,
  logIssueFromChecklistLine,
  signInAs,
  signOffChecklist,
  summarizeProjectChecklists,
  updateChecklistLine,
} from '../api'
import { CHECKLIST_TEMPLATES } from '../seed/checklists'
import { read, resetDemo } from '../store'
import type { ChecklistItem, ChecklistResult } from '../types'

const PROJECT = 'p-p-1042' // Marcus Bell PM, Wes Harlan install lead
const PHOTO = { name: 'Rack 2 PDU.jpg', url: 'data:image/jpeg;base64,AAAA' }

const lines = (...results: (ChecklistResult | null)[]) => results.map((result, i) => ({ result, issueId: result === 'fail' && i % 2 ? 'i-x' : null }))

describe('checklistProgress', () => {
  it('counts pass and N/A as complete, fail as checked but not complete', () => {
    const p = checklistProgress(lines('pass', 'na', 'fail', null))
    expect(p).toMatchObject({ total: 4, passed: 1, na: 1, failed: 1, open: 1, checked: 3, percent: 50 })
  })

  it('rounds down so a room with work left never reads 100', () => {
    const items = [...Array(199).fill({ result: 'pass', issueId: null }), { result: null, issueId: null }]
    expect(checklistProgress(items).percent).toBe(99)
    expect(checklistProgress(lines('pass', 'pass', null)).percent).toBe(66)
  })

  it('reads 100 only when every line passed or is N/A', () => {
    expect(checklistProgress(lines('pass', 'na', 'pass')).percent).toBe(100)
    expect(checklistProgress(lines('pass', 'fail')).percent).toBe(50)
  })

  it('is 0 for an empty checklist', () => {
    expect(checklistProgress([]).percent).toBe(0)
  })

  it('counts failed lines that still need an issue', () => {
    const items = [
      { result: 'fail' as const, issueId: null },
      { result: 'fail' as const, issueId: 'i-1' },
    ]
    expect(checklistProgress(items).failsWithoutIssue).toBe(1)
  })
})

describe('room roll up', () => {
  it('pools every line in a room, so a big checklist weighs more than a small one', () => {
    const mk = (id: string, locationId: string | null, results: (ChecklistResult | null)[]) => ({
      id,
      projectId: 'p',
      templateId: 't',
      name: 'x',
      category: 'Audio' as const,
      locationId,
      scope: '',
      items: results.map((result, i) => ({ id: `${id}-${i}`, result, issueId: null }) as ChecklistItem),
      signoffs: [],
      createdAt: '',
      createdById: '',
      updatedAt: '',
    })
    const locs = [{ id: 'l1', projectId: 'p', building: 'Main', floor: '1', room: 'FOH Booth' }]
    const summary = summarizeProjectChecklists(
      [mk('a', 'l1', ['pass', 'pass', 'pass', 'pass', 'pass', 'pass']), mk('b', 'l1', [null, null]), mk('c', null, ['pass'])],
      locs,
    )
    expect(summary.rooms.find((r) => r.room === 'FOH Booth')?.progress.percent).toBe(75)
    expect(summary.rooms.find((r) => r.room === 'No room')?.progress.percent).toBe(100)
    expect(summary.progress.percent).toBe(77)
    expect(summary.checklists).toBe(3)
  })
})

describe('checklistStatus and canSignOff', () => {
  const user = (id: string, appRole: 'admin' | 'member' = 'member') => ({ id, appRole })
  const members = [
    { userId: 'lead', role: 'lead' as const },
    { userId: 'de', role: 'de' as const },
  ]
  const project = { pmId: 'pm' }
  const done = { items: lines('pass', 'na'), signoffs: [] }

  it('moves from not started to signed off', () => {
    expect(checklistStatus({ items: lines(null, null), signoffs: [] })).toBe('Not started')
    expect(checklistStatus({ items: lines('pass', null), signoffs: [] })).toBe('In progress')
    expect(checklistStatus({ items: [{ result: 'fail', issueId: null }], signoffs: [] })).toBe('Needs fixes')
    expect(checklistStatus(done)).toBe('Ready for sign off')
    expect(checklistStatus({ ...done, signoffs: [{ role: 'lead', userId: 'lead', at: '' }] })).toBe('Signing')
    const all = (['lead', 'de', 'pm'] as const).map((role) => ({ role, userId: role, at: '' }))
    expect(checklistStatus({ ...done, signoffs: all })).toBe('Signed off')
  })

  it('needs every line answered and every fail logged', () => {
    expect(canSignOff(user('lead'), 'lead', { items: lines('pass', null), signoffs: [] }, members, project)).toEqual({ ok: false, reason: '1 line needs a result first' })
    expect(canSignOff(user('lead'), 'lead', { items: [{ result: 'fail', issueId: null }], signoffs: [] }, members, project)).toEqual({
      ok: false,
      reason: 'Log an issue for the failed line first',
    })
    expect(canSignOff(user('lead'), 'lead', { items: [{ result: 'fail', issueId: 'i-1' }], signoffs: [] }, members, project).ok).toBe(true)
  })

  it('signs in order, lead then DE then PM, each by their own role', () => {
    expect(canSignOff(user('de'), 'de', done, members, project)).toEqual({ ok: false, reason: 'Waiting on the install lead' })
    expect(canSignOff(user('de'), 'lead', done, members, project)).toEqual({ ok: false, reason: 'Only the install lead on the team can sign' })
    const leadSigned = { ...done, signoffs: [{ role: 'lead' as const, userId: 'lead', at: '' }] }
    expect(canSignOff(user('de'), 'de', leadSigned, members, project).ok).toBe(true)
    expect(canSignOff(user('lead'), 'lead', leadSigned, members, project)).toEqual({ ok: false, reason: 'Already signed' })
    const deSigned = { ...done, signoffs: [...leadSigned.signoffs, { role: 'de' as const, userId: 'de', at: '' }] }
    expect(canSignOff(user('pm'), 'pm', deSigned, members, project).ok).toBe(true)
    expect(canSignOff(user('someone', 'admin'), 'pm', deSigned, members, project).ok).toBe(true)
  })
})

describe('issueTitleForLine', () => {
  it('uses the first sentence of the note, with the room', () => {
    expect(issueTitleForLine({ name: 'Audio commissioning' }, { text: 'No hum', note: 'Zone 3 hums at idle. Check amp 4.' }, 'Main Auditorium')).toBe(
      'Main Auditorium: Zone 3 hums at idle',
    )
  })
  it('falls back to the step when there is no note', () => {
    expect(issueTitleForLine({ name: 'Rack build' }, { text: 'Blank panels installed', note: '' })).toBe('Rack build failed: Blank panels installed')
  })
})

describe('checklist api', () => {
  beforeEach(() => resetDemo())

  async function fresh() {
    await signInAs('u-wes-harlan')
    const loc = read().locations.find((l) => l.projectId === PROJECT && l.room === 'FOH Booth')!
    return applyChecklistTemplate({ projectId: PROJECT, templateId: 'tpl-rack', locationId: loc.id, scope: 'Rack 3' })
  }

  it('seeds five DPC templates and checklists on the install and commissioning projects', async () => {
    expect(read().checklistTemplates.map((t) => t.name)).toEqual(['Rack build', 'Audio commissioning', 'Video commissioning', 'Control system', 'Network'])
    await signInAs('u-marcus-bell')
    const list = await listChecklists('p-p-1057')
    expect(list.length).toBeGreaterThan(3)
    expect(list.some((c) => c.status === 'Signed off')).toBe(true)
    // Seeded linked issues point back at their line
    const linked = read().issues.filter((i) => i.checklistSource)
    expect(linked.length).toBe(2)
    for (const i of linked) {
      const c = read().checklists.find((x) => x.id === i.checklistSource!.checklistId)!
      expect(c.items.find((x) => x.id === i.checklistSource!.itemId)?.issueId).toBe(i.id)
    }
  })

  it('applies a template as a copy of its lines, with no results', async () => {
    const c = await fresh()
    const tpl = CHECKLIST_TEMPLATES.find((t) => t.id === 'tpl-rack')!
    expect(c.items).toHaveLength(tpl.sections.flatMap((s) => s.lines).length)
    expect(c.items.every((i) => i.result === null)).toBe(true)
    expect(c.scope).toBe('Rack 3')
    expect(read().activity.some((a) => a.entity === 'checklist' && a.entityId === c.id && a.action === 'created')).toBe(true)
  })

  it('records results, notes and photos with an audit trail, and tells the PM about a fail', async () => {
    const c = await fresh()
    const line = c.items[0]
    await updateChecklistLine(c.id, line.id, { result: 'pass' })
    await updateChecklistLine(c.id, line.id, { result: 'fail', note: 'Rack is not bolted down', photo: PHOTO })
    const saved = read().checklists.find((x) => x.id === c.id)!.items[0]
    expect(saved).toMatchObject({ result: 'fail', note: 'Rack is not bolted down', photo: PHOTO, updatedById: 'u-wes-harlan' })
    const trail = read().activity.filter((a) => a.entityId === c.id && a.field === `line:${line.text}`)
    expect(trail.map((a) => [a.oldValue, a.newValue])).toEqual([
      [null, 'Pass'],
      ['Pass', 'Fail'],
    ])
    const n = read().notifications.find((x) => x.event === 'checklist.failed' && x.link.endsWith(c.id))
    expect(n?.userId).toBe('u-marcus-bell')
  })

  it('turns a failed line into a linked, prefilled issue in one call', async () => {
    const c = await fresh()
    const line = c.items[7]
    await updateChecklistLine(c.id, line.id, { result: 'fail', note: 'Measured 86 percent on circuit 14. Needs a second circuit.', photo: PHOTO })
    const issue = await logIssueFromChecklistLine(c.id, line.id)

    expect(issue).toMatchObject({
      projectId: PROJECT,
      title: 'FOH Booth: Measured 86 percent on circuit 14',
      system: 'Network',
      activityArea: 'Power & Infrastructure',
      locationId: c.locationId,
      priority: 'High',
      assigneeId: 'u-wes-harlan',
      meetingAgenda: true,
      checklistSource: { checklistId: c.id, itemId: line.id },
    })
    expect(issue.description).toContain(line.text)
    expect(issue.description).toContain('Rack 3')
    expect(read().checklists.find((x) => x.id === c.id)!.items[7].issueId).toBe(issue.id)
    expect(read().attachments.filter((a) => a.issueId === issue.id).map((a) => a.name)).toEqual(['Rack 2 PDU.jpg'])

    const detail = await getChecklist(c.id)
    expect(detail?.issues[issue.id]?.number).toMatch(/^T-\d{4}$/)
    await expect(logIssueFromChecklistLine(c.id, line.id)).rejects.toThrow('already logged')
    await expect(logIssueFromChecklistLine(c.id, c.items[0].id)).rejects.toThrow('Only a failed line')
  })

  it('signs off in order and clears sign offs when a result changes', async () => {
    const c = await fresh()
    for (const item of c.items) await updateChecklistLine(c.id, item.id, { result: 'pass' })

    await signInAs('u-marcus-bell')
    await expect(signOffChecklist(c.id, 'pm')).rejects.toThrow('Waiting on the install lead')
    await signInAs('u-wes-harlan')
    await signOffChecklist(c.id, 'lead')
    const de = read().projectMembers.find((m) => m.projectId === PROJECT && m.role === 'de')!.userId
    await signInAs(de)
    await signOffChecklist(c.id, 'de')
    await signInAs('u-marcus-bell')
    const signed = await signOffChecklist(c.id, 'pm')
    expect(checklistStatus(signed)).toBe('Signed off')
    expect(signed.signoffs.map((s) => [s.role, s.userId])).toEqual([
      ['lead', 'u-wes-harlan'],
      ['de', de],
      ['pm', 'u-marcus-bell'],
    ])
    expect(read().notifications.some((n) => n.event === 'checklist.signedOff' && n.userId === 'u-wes-harlan')).toBe(true)

    await updateChecklistLine(c.id, c.items[0].id, { result: 'fail' })
    expect(read().checklists.find((x) => x.id === c.id)!.signoffs).toEqual([])
    expect(read().activity.some((a) => a.entityId === c.id && a.action === 'signoffs cleared')).toBe(true)
  })

  it('a note alone does not clear sign offs', async () => {
    const c = await fresh()
    for (const item of c.items) await updateChecklistLine(c.id, item.id, { result: 'pass' })
    await signOffChecklist(c.id, 'lead')
    await updateChecklistLine(c.id, c.items[0].id, { note: 'Torqued to spec' })
    expect(read().checklists.find((x) => x.id === c.id)!.signoffs).toHaveLength(1)
  })

  it('rolls progress up per room for the project overview', async () => {
    await signInAs('u-marcus-bell')
    const s = await getProjectChecklistSummary('p-p-1057')
    expect(s.checklists).toBe(6)
    expect(s.rooms.map((r) => r.room)).toContain('Amp Room')
    expect(s.rooms.find((r) => r.room === 'Amp Room')?.progress.percent).toBe(100)
    expect(s.progress.percent).toBeGreaterThan(0)
    expect(s.progress.percent).toBeLessThan(100)
  })
})
