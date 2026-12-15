import {
  listProjectChecklistTasks,
  moveChecklistLine,
  moveLineIn,
  addChecklistLine,
  applyChecklistTemplate,
  canDeleteChecklist,
  deleteChecklist,
  canSignOff,
  checklistProgress,
  checklistStatus,
  getChecklist,
  getProjectChecklistSummary,
  issueTitleForLine,
  listChecklistAssignees,
  listChecklists,
  logIssueFromChecklistLine,
  markSectionDone,
  removeChecklistLine,
  signInAs,
  signOffChecklist,
  summarizeProjectChecklists,
  updateChecklistLine,
} from '../api'
import { CHECKLIST_TEMPLATES, SEED_CHECKLISTS } from '../seed/checklists'
import { read, resetDemo } from '../store'
import type { ChecklistItem, ChecklistResult } from '../types'

const PROJECT = 'p-p-1042' // Marcus Bell PM, Wes Harlan install lead
const PHOTO = { name: 'Router patchbay.jpg', url: 'data:image/jpeg;base64,AAAA' }

const lines = (...results: (ChecklistResult | null)[]) => results.map((result, i) => ({ result, issueId: result === 'fail' && i % 2 ? 'i-x' : null }))

describe('checklistProgress', () => {
  it('counts done and N/A as complete, a problem as checked but not complete', () => {
    const p = checklistProgress(lines('pass', 'na', 'fail', null))
    expect(p).toMatchObject({ total: 4, passed: 1, na: 1, failed: 1, open: 1, checked: 3, percent: 50 })
  })

  it('rounds down so a checklist with work left never reads 100', () => {
    const items = [...Array(199).fill({ result: 'pass', issueId: null }), { result: null, issueId: null }]
    expect(checklistProgress(items).percent).toBe(99)
    expect(checklistProgress(lines('pass', 'pass', null)).percent).toBe(66)
  })

  it('reads 100 only when every task is done or N/A', () => {
    expect(checklistProgress(lines('pass', 'na', 'pass')).percent).toBe(100)
    expect(checklistProgress(lines('pass', 'fail')).percent).toBe(50)
  })

  it('is 0 for an empty checklist', () => {
    expect(checklistProgress([]).percent).toBe(0)
  })

  it('counts problems that are not on the punch list yet', () => {
    const items = [
      { result: 'fail' as const, issueId: null },
      { result: 'fail' as const, issueId: 'i-1' },
    ]
    expect(checklistProgress(items).failsWithoutIssue).toBe(1)
  })
})

describe('project roll up', () => {
  const mk = (id: string, locationId: string | null, results: (ChecklistResult | null)[], category: 'Video' | 'Pre-commissioning' = 'Video') => ({
    id,
    projectId: 'p',
    templateId: 't',
    name: category,
    category,
    locationId,
    scope: '',
    items: results.map((result, i) => ({ id: `${id}-${i}`, result, issueId: null }) as ChecklistItem),
    signoffs: [],
    createdAt: '',
    createdById: '',
    updatedAt: '',
  })
  const locs = [{ id: 'l1', projectId: 'p', building: 'Main', floor: '1', room: 'FOH Booth' }]

  it('pools every task in a group, so a big checklist weighs more than a small one', () => {
    const summary = summarizeProjectChecklists(
      [mk('a', 'l1', ['pass', 'pass', 'pass', 'pass', 'pass', 'pass']), mk('b', 'l1', [null, null]), mk('c', null, ['pass'])],
      locs,
    )
    expect(summary.rooms.find((r) => r.room === 'FOH Booth')?.progress.percent).toBe(75)
    expect(summary.rooms.find((r) => r.room === 'Whole site')?.progress.percent).toBe(100)
    expect(summary.progress.percent).toBe(77)
    expect(summary.checklists).toBe(3)
  })

  it('lists whole site first and checklists in workbook order', () => {
    const summary = summarizeProjectChecklists([mk('a', 'l1', ['pass']), mk('b', null, ['pass'], 'Pre-commissioning')], locs)
    expect(summary.rooms.map((r) => r.room)).toEqual(['Whole site', 'FOH Booth'])
    expect(summary.byChecklist.map((c) => [c.name, c.where])).toEqual([
      ['Pre-commissioning', 'Whole site'],
      ['Video', 'FOH Booth'],
    ])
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
    expect(checklistStatus({ items: [{ result: 'fail', issueId: null }], signoffs: [] })).toBe('Needs issues')
    expect(checklistStatus(done)).toBe('Ready for sign off')
    expect(checklistStatus({ ...done, signoffs: [{ role: 'lead', userId: 'lead', at: '' }] })).toBe('Signing')
    const all = (['lead', 'de', 'pm'] as const).map((role) => ({ role, userId: role, at: '' }))
    expect(checklistStatus({ ...done, signoffs: all })).toBe('Signed off')
  })

  it('needs every task checked and every problem on the punch list', () => {
    expect(canSignOff(user('lead'), 'lead', { items: lines('pass', null), signoffs: [] }, members, project)).toEqual({ ok: false, reason: '1 task is still open' })
    expect(canSignOff(user('lead'), 'lead', { items: [{ result: 'fail', issueId: null }], signoffs: [] }, members, project)).toEqual({
      ok: false,
      reason: 'Log an issue for the problem first',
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
    expect(issueTitleForLine({ name: 'Audio and intercom' }, { text: 'FOH console', note: 'Zone 3 hums at idle. Check amp 4.' }, 'Main Auditorium')).toBe(
      'Main Auditorium: Zone 3 hums at idle',
    )
  })
  it('falls back to the task when there is no note', () => {
    expect(issueTitleForLine({ name: 'Video' }, { text: 'Tally', note: '' })).toBe('Video: Tally')
  })
})

describe('templates and seed', () => {
  it('follows the Div workbook: one template per discipline plus prep and computer set up', () => {
    expect(CHECKLIST_TEMPLATES.map((t) => t.name)).toEqual(['Pre-commissioning', 'Network and KVM', 'Video', 'Audio and intercom', 'Lighting', 'Control', 'Computer set up', 'Installer punch list'])
    const video = CHECKLIST_TEMPLATES.find((t) => t.id === 'tpl-video')!
    expect(video.dpcFolder).toBe('3200-VIDEO')
    expect(video.sections.map((s) => s.title)).toContain('Router')
    // No dashes in task copy
    const text = CHECKLIST_TEMPLATES.flatMap((t) => t.sections.flatMap((s) => s.lines.flatMap((l) => [l.text, l.hint ?? ''])))
    expect(text.filter((t) => / [-–—] /.test(t))).toEqual([])
  })

  it('has seed result and assignee strings that fit their templates', () => {
    for (const s of SEED_CHECKLISTS) {
      const n = CHECKLIST_TEMPLATES.find((t) => t.id === s.templateId)!.sections.reduce((a, x) => a + x.lines.length, 0)
      expect(s.results.length, s.id).toBeLessThanOrEqual(n)
      if (s.assign) expect(s.assign.length, s.id).toBeLessThanOrEqual(n)
      if (s.loggedFail) expect(s.results[s.loggedFail.index], s.id).toBe('f')
      for (const i of Object.keys(s.notes ?? {})) expect(Number(i), s.id).toBeLessThan(n)
    }
  })
})

describe('checklist api', () => {
  beforeEach(() => resetDemo())

  async function fresh() {
    await signInAs('u-wes-harlan')
    return applyChecklistTemplate({ projectId: PROJECT, templateId: 'tpl-video', locationId: null, scope: 'Worship center' })
  }

  it('seeds the commissioning project by discipline with real assignees', async () => {
    await signInAs('u-marcus-bell')
    const list = await listChecklists('p-p-1057')
    expect(list.map((c) => c.checklist.name)).toEqual(['Pre-commissioning', 'Network and KVM', 'Video', 'Audio and intercom', 'Control', 'Lighting', 'Computer set up'])
    expect(list.some((c) => c.status === 'Signed off')).toBe(true)
    const video = list.find((c) => c.checklist.id === 'cl-1057-3')!.checklist
    const names = new Set(video.items.map((i) => i.assignee?.name).filter(Boolean))
    expect(names.has('Lumen Camera Services')).toBe(true)
    expect([...names].some((n) => n!.startsWith('Client ('))).toBe(true)
    expect(video.items.filter((i) => i.custom).map((i) => i.sectionTitle)).toEqual(['Other', 'Other'])
    // Seeded problems with an issue point back at their task and sit on the punch list
    const linked = read().issues.filter((i) => i.checklistSource)
    expect(linked.length).toBe(2)
    for (const i of linked) {
      expect(i.tags).toContain('punch')
      const c = read().checklists.find((x) => x.id === i.checklistSource!.checklistId)!
      expect(c.items.find((x) => x.id === i.checklistSource!.itemId)?.issueId).toBe(i.id)
    }
  })

  it('starts a whole site checklist as a copy of the template, with nothing checked', async () => {
    const c = await fresh()
    const tpl = CHECKLIST_TEMPLATES.find((t) => t.id === 'tpl-video')!
    expect(c.items).toHaveLength(tpl.sections.flatMap((s) => s.lines).length)
    expect(c.items.every((i) => i.result === null && i.assignee === null)).toBe(true)
    expect(c.locationId).toBeNull()
    expect(read().activity.some((a) => a.entity === 'checklist' && a.entityId === c.id && a.action === 'created')).toBe(true)
  })

  it('records results, notes, photos and assignees with an audit trail, and tells the PM about a problem', async () => {
    const c = await fresh()
    const line = c.items[0]
    await updateChecklistLine(c.id, line.id, { result: 'pass', assignee: { userId: null, name: 'Lumen Camera Services' } })
    await updateChecklistLine(c.id, line.id, { result: 'fail', note: 'ENG PC 2 will not take a static IP', photo: PHOTO })
    const saved = read().checklists.find((x) => x.id === c.id)!.items[0]
    expect(saved).toMatchObject({ result: 'fail', note: 'ENG PC 2 will not take a static IP', photo: PHOTO, updatedById: 'u-wes-harlan', assignee: { name: 'Lumen Camera Services' } })
    const trail = read().activity.filter((a) => a.entityId === c.id && a.field === `line:${line.text}`)
    expect(trail.map((a) => [a.oldValue, a.newValue])).toEqual([
      [null, 'Done'],
      ['Done', 'Problem'],
    ])
    expect(read().activity.some((a) => a.entityId === c.id && a.field === `assignee:${line.text}` && a.newValue === 'Lumen Camera Services')).toBe(true)
    const n = read().notifications.find((x) => x.event === 'checklist.failed' && x.link.endsWith(c.id))
    expect(n?.userId).toBe('u-marcus-bell')
  })

  it('sends a problem to the punch list as a linked, prefilled issue in one call', async () => {
    const c = await fresh()
    const line = c.items[12] // Router: confirm patchbay labeling matches the database
    await updateChecklistLine(c.id, line.id, {
      result: 'fail',
      note: 'Patchbay rows 3 and 4 do not match the database. Reprint from rev C.',
      photo: PHOTO,
      assignee: { userId: 'u-jordan-pike', name: 'Jordan Pike' },
    })
    const issue = await logIssueFromChecklistLine(c.id, line.id)

    expect(issue).toMatchObject({
      projectId: PROJECT,
      title: 'Patchbay rows 3 and 4 do not match the database',
      system: 'Video Switching',
      activityArea: 'Video Routing & Switching',
      locationId: null,
      priority: 'High',
      assigneeId: 'u-jordan-pike',
      meetingAgenda: true,
      checklistSource: { checklistId: c.id, itemId: line.id },
    })
    expect(issue.tags).toEqual(['checklist', 'punch'])
    expect(issue.description).toContain('Router: Confirm patchbay labeling matches the database')
    expect(issue.description).toContain('Worship center')
    expect(read().checklists.find((x) => x.id === c.id)!.items[12].issueId).toBe(issue.id)
    expect(read().attachments.filter((a) => a.issueId === issue.id).map((a) => a.name)).toEqual(['Router patchbay.jpg'])

    const detail = await getChecklist(c.id)
    expect(detail?.issues[issue.id]?.number).toMatch(/^T-\d{4}$/)
    await expect(logIssueFromChecklistLine(c.id, line.id)).rejects.toThrow('already logged')
    await expect(logIssueFromChecklistLine(c.id, c.items[0].id)).rejects.toThrow('marked Problem')
  })

  it('assigns a problem from an outside party to the install lead and says who had it', async () => {
    const c = await fresh()
    const line = c.items[22] // Cameras: build rigs
    await updateChecklistLine(c.id, line.id, { result: 'fail', assignee: { userId: null, name: 'Lumen Camera Services' } })
    const issue = await logIssueFromChecklistLine(c.id, line.id)
    expect(issue.assigneeId).toBe('u-wes-harlan')
    expect(issue.description).toContain('Assigned on the checklist to Lumen Camera Services.')
  })

  it('adds tasks on site in a section or Other, and deletes any task not on the punch list', async () => {
    const c = await fresh()
    const routerSection = c.items[9].sectionId
    const added = await addChecklistLine(c.id, 'Label router frame rear', routerSection)
    const other = await addChecklistLine(c.id, 'Media server director setup')
    const items = read().checklists.find((x) => x.id === c.id)!.items
    const lastRouter = items.map((i) => i.sectionId).lastIndexOf(routerSection)
    expect(items[lastRouter].id).toBe(added.id)
    expect(items.at(-1)).toMatchObject({ id: other.id, sectionTitle: 'Other', custom: true })
    const [first, second] = c.items.map((i) => i.id)
    await removeChecklistLine(c.id, other.id)
    await removeChecklistLine(c.id, first)
    const after = read().checklists.find((x) => x.id === c.id)!
    expect(after.items.some((i) => i.id === other.id || i.id === first)).toBe(false)
    expect(after.removedItemIds).toEqual([other.id, first])
    await updateChecklistLine(c.id, second, { result: 'fail' })
    await logIssueFromChecklistLine(c.id, second)
    await expect(removeChecklistLine(c.id, second)).rejects.toThrow('on the punch list')
    await expect(addChecklistLine(c.id, '   ')).rejects.toThrow('Type the task')
  })

  it('moves a task up, down and into another group, with Other kept last', async () => {
    const c = await fresh()
    const [a, b] = c.items.map((i) => ({ ...i }))
    const router = { ...c.items[9] }
    const ids = () => read().checklists.find((x) => x.id === c.id)!.items.map((i) => i.id)
    await moveChecklistLine(c.id, b.id, { sectionId: a.sectionId, index: 0 })
    expect(ids().slice(0, 2)).toEqual([b.id, a.id])
    const moved = await moveChecklistLine(c.id, b.id, { sectionId: router.sectionId, index: Number.MAX_SAFE_INTEGER })
    expect(moved).toMatchObject({ sectionId: router.sectionId, sectionTitle: router.sectionTitle })
    const items = read().checklists.find((x) => x.id === c.id)!.items
    expect(items.map((i) => i.sectionId).lastIndexOf(router.sectionId)).toBe(items.findIndex((i) => i.id === b.id))
    await moveChecklistLine(c.id, a.id, { sectionId: 'other', index: 0 })
    expect(ids().at(-1)).toBe(a.id)
    // A group that is not on the checklist is refused
    await expect(moveChecklistLine(c.id, a.id, { sectionId: 'nope', index: 0 })).rejects.toThrow('not on this checklist')
    expect(read().activity.some((x) => x.entityId === c.id && x.action === 'line moved')).toBe(true)
  })

  it('moves into an empty Other while keeping Other after every group', () => {
    const t = (id: string, sectionId: string): ChecklistItem => ({ id, sectionId, sectionTitle: sectionId, text: id, result: null, note: '', photo: null, issueId: null, assignee: null, updatedAt: null, updatedById: null })
    const items = [t('a', 's1'), t('b', 's2'), t('o', 'other')]
    expect(moveLineIn(items, 'a', { sectionId: 's2', index: 1 }).map((i) => i.id)).toEqual(['b', 'a', 'o'])
    expect(moveLineIn(items, 'o', { sectionId: 's1', index: 0 }).map((i) => i.id)).toEqual(['o', 'a', 'b'])
  })

  it('lists every task on a project across its checklists', async () => {
    await fresh()
    const all = await listProjectChecklistTasks(PROJECT)
    expect(all.checklists.length).toBe(read().checklists.filter((c) => c.projectId === PROJECT).length)
    expect(all.canEdit).toBe(true)
  })

  it('signs off in order and clears sign offs when a result changes or a task is added', async () => {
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

    await updateChecklistLine(c.id, c.items[0].id, { result: 'pass' })
    await signInAs('u-wes-harlan')
    await signOffChecklist(c.id, 'lead')
    await addChecklistLine(c.id, 'One more thing')
    expect(read().checklists.find((x) => x.id === c.id)!.signoffs).toEqual([])
  })

  it('a note or assignee alone does not clear sign offs', async () => {
    const c = await fresh()
    for (const item of c.items) await updateChecklistLine(c.id, item.id, { result: 'pass' })
    await signOffChecklist(c.id, 'lead')
    await updateChecklistLine(c.id, c.items[0].id, { note: 'Firmware 9.2.2', assignee: { userId: 'u-wes-harlan', name: 'Wes Harlan' } })
    expect(read().checklists.find((x) => x.id === c.id)!.signoffs).toHaveLength(1)
  })

  it('offers the project team, the client and partners as assignees', async () => {
    await signInAs('u-marcus-bell')
    const list = await listChecklistAssignees(PROJECT)
    expect(list.find((a) => a.userId === 'u-marcus-bell')?.detail).toBe('PM')
    expect(list.find((a) => a.userId === 'u-wes-harlan')?.detail).toBe('Install lead')
    expect(list.filter((a) => !a.userId).map((a) => a.name)).toEqual(['Client (Grace Fellowship Church)', 'Lumen Camera Services', 'Summit Rigging Group'])
    // Viewers like Andy and Dana are not offered
    expect(list.some((a) => a.userId === 'u-andy-egan')).toBe(false)
  })

  it('rolls progress up by discipline for the project overview', async () => {
    await signInAs('u-marcus-bell')
    const s = await getProjectChecklistSummary('p-p-1057')
    expect(s.checklists).toBe(7)
    expect(s.rooms.map((r) => r.room)).toEqual(['Whole site', 'Control Booth'])
    expect(s.byChecklist[0]).toMatchObject({ name: 'Pre-commissioning', where: 'Whole site', progress: { percent: 100 } })
    expect(s.byChecklist.find((c) => c.name === 'Computer set up')?.where).toBe('Control Booth, ENG PC 1')
    expect(s.progress.percent).toBeGreaterThan(0)
    expect(s.progress.percent).toBeLessThan(100)
  })
})

describe('markSectionDone', () => {
  beforeEach(() => {
    resetDemo()
    signInAs('u-wes-harlan')
  })

  it('marks only the open tasks in one section done, with an audit row each', async () => {
    const before = read().checklists.find((c) => c.id === 'cl-1042-3')!
    const sectionId = before.items[14].sectionId
    const others = before.items.filter((i) => i.sectionId !== sectionId).map((i) => i.result)
    const open = before.items.filter((i) => i.sectionId === sectionId && !i.result).length
    const activity = read().activity.length
    expect(await markSectionDone('cl-1042-3', sectionId)).toBe(open)
    const after = read().checklists.find((c) => c.id === 'cl-1042-3')!
    const section = after.items.filter((i) => i.sectionId === sectionId)
    expect(section.every((i) => i.result)).toBe(true)
    expect(after.items[14].result).toBe('fail')
    expect(after.items.filter((i) => i.sectionId !== sectionId).map((i) => i.result)).toEqual(others)
    expect(read().activity.length).toBe(activity + open)
    expect(await markSectionDone('cl-1042-3', sectionId)).toBe(0)
  })
})

describe('deleting a checklist and removing tasks', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs('u-marcus-bell')
  })

  it('lets the person who started it delete it before any result, and admins any time', async () => {
    const c = await applyChecklistTemplate({ projectId: PROJECT, templateId: 'tpl-audio', locationId: null })
    expect(canDeleteChecklist({ id: 'u-marcus-bell', appRole: 'member' }, c, true)).toBe(true)
    expect(canDeleteChecklist({ id: 'u-someone', appRole: 'member' }, c, true)).toBe(false)
    expect(canDeleteChecklist({ id: 'u-marcus-bell', appRole: 'member' }, c, false)).toBe(false)
    const ticked = { ...c, items: c.items.map((i, n) => (n === 0 ? { ...i, result: 'pass' as const } : i)) }
    expect(canDeleteChecklist({ id: 'u-marcus-bell', appRole: 'member' }, ticked, true)).toBe(false)
    expect(canDeleteChecklist({ id: 'u-x', appRole: 'admin' }, ticked, true)).toBe(true)

    await deleteChecklist(c.id)
    expect(read().checklists.some((x) => x.id === c.id)).toBe(false)
    expect(read().activity.some((a) => a.entityId === c.id && a.action === 'deleted')).toBe(true)
  })

  it('refuses to delete a checklist with results', async () => {
    const c = await applyChecklistTemplate({ projectId: PROJECT, templateId: 'tpl-audio', locationId: null })
    await updateChecklistLine(c.id, c.items[0].id, { result: 'pass' })
    await expect(deleteChecklist(c.id)).rejects.toThrow(/before any task has a result/)
  })

  it('tells the server which task added on site was removed', async () => {
    const c = await applyChecklistTemplate({ projectId: PROJECT, templateId: 'tpl-audio', locationId: null })
    const added = await addChecklistLine(c.id, 'Label the amp rack')
    await removeChecklistLine(c.id, added.id)
    expect(read().checklists.find((x) => x.id === c.id)!.removedItemIds).toEqual([added.id])
  })
})
