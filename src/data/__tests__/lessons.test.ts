import { pinToday } from '@/lib/dates'
import { applyProjectTemplate, relevantLessons, saveProjectAsTemplate, signInAs, templateFromProject, toggleLessonHelpful, venueOf } from '../api'
import { read, resetDemo } from '../store'

const TODAY = '2026-12-12'

describe('lessons learned and templates', () => {
  beforeEach(async () => {
    pinToday(new Date(`${TODAY}T12:00:00`))
    resetDemo()
    await signInAs('u-marcus-bell')
  })
  afterEach(() => pinToday(null))

  it('guesses the venue from the name', () => {
    expect(venueOf({ name: 'Grace Fellowship Worship Center' })).toBe('House of worship')
    expect(venueOf({ name: 'Riverside Performing Arts Center' })).toBe('Performing arts')
    expect(venueOf({ name: 'Lakeside University Esports and Media Lab' })).toBe('Education and esports')
  })

  it('suggests lessons from other jobs that fit the stage and systems, never its own', () => {
    const p = read().projects.find((x) => (x.key ?? x.code) === 'P-1042')!
    const got = relevantLessons(read(), p.id)
    expect(got.length).toBeGreaterThan(0)
    expect(got.every((l) => l.projectId !== p.id)).toBe(true)
    expect(got[0].why?.length).toBeGreaterThan(0)
    // P-1042 is in install, so install or commissioning lessons rank
    expect(got.some((l) => l.phase === 'Install' || l.phase === 'Commissioning')).toBe(true)
  })

  it('marks a lesson helpful and back', async () => {
    expect(await toggleLessonHelpful('ls-1')).toBe(true)
    expect(read().lessons.find((l) => l.id === 'ls-1')!.helpfulIds).toContain('u-marcus-bell')
    expect(await toggleLessonHelpful('ls-1')).toBe(false)
  })

  it('captures a job as a template', async () => {
    const draft = templateFromProject(read(), 'p-p-1042')
    expect(draft.venueType).toBe('House of worship')
    expect(draft.milestones.length).toBeGreaterThan(0)
    expect(draft.milestones.every((m) => m.endDay >= m.startDay)).toBe(true)
    const t = await saveProjectAsTemplate('p-p-1042', 'Worship center, large')
    expect(read().projectTemplates.map((x) => x.id)).toContain(t.id)
  })

  it('applies a template once, and a second time adds nothing', async () => {
    const pid = read().projects.find((p) => p.stage === 'engineering')!.id
    const first = await applyProjectTemplate('pt-hw-mid', pid)
    expect(first.checklists + first.milestones + first.risks).toBeGreaterThan(0)
    const second = await applyProjectTemplate('pt-hw-mid', pid)
    expect(second).toEqual({ checklists: 0, milestones: 0, risks: 0 })
  })
})
