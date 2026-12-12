import { pinToday } from '@/lib/dates'
import {
  buildBomIrCheck,
  buildBookingSuggestion,
  buildAssistantCoDraft,
  buildProjectSummary,
  buildAssistantRfiDraft,
  pickBooking,
  rfiCandidates,
  saveRfiDraft,
  signInAs,
  type FreePerson,
} from '../api'
import { read, resetDemo } from '../store'

const TODAY = '2026-12-12'

describe('assistant', () => {
  beforeEach(async () => {
    pinToday(new Date(`${TODAY}T12:00:00`))
    resetDemo()
    await signInAs('u-marcus-bell')
  })
  afterEach(() => pinToday(null))

  const project = (code = 'P-1042') => read().projects.find((p) => (p.key ?? p.code) === code)!

  it('summarizes a project from its data', () => {
    const s = buildProjectSummary(read(), project().id, TODAY)
    expect(s.paragraph).toContain('Grace Fellowship Worship Center')
    expect(s.paragraph).toMatch(/open issue/)
    expect(s.paragraph).not.toMatch(/[–—!]/)
    expect(s.facts).toHaveLength(4)
    expect(s.nextSteps.length).toBeGreaterThan(0)
  })

  it('checks the BOM against the IR and says what to do', () => {
    const results = read().projects.map((p) => ({ code: p.code, check: buildBomIrCheck(read(), p.id) }))
    const withGaps = results.find((r) => r.check.findings.length > 0)
    expect(withGaps).toBeTruthy()
    for (const f of withGaps!.check.findings) {
      if (f.diff > 0) expect(f.action).toBe('Raise a CO')
      else expect(['Check the design', 'Release extra gear']).toContain(f.action)
      expect(f.why.length).toBeGreaterThan(5)
    }
    expect(withGaps!.check.headline).toMatch(/differ/)
  })

  it('drafts a change order from the gear that is not sold', () => {
    const code = read().projects.find((p) => buildBomIrCheck(read(), p.id).findings.some((f) => f.diff > 0))!.key ?? ''
    const co = buildAssistantCoDraft(read(), project(code).id)
    expect(co.lines.length).toBeGreaterThan(0)
    expect(co.lines.every((l) => l.qty > 0)).toBe(true)
    expect(co.total).toBe(Math.round(co.lines.reduce((s, l) => s + (l.ext ?? 0), 0) * 100) / 100)
    expect(co.text).toContain(co.title)
  })

  it('drafts an RFI from an issue and saves it as a draft', async () => {
    const [first] = rfiCandidates(read(), project().id)
    const issue = read().issues.find((i) => i.id === first.id)!
    const draft = buildAssistantRfiDraft(read(), issue)
    expect(draft.subject).toBe(issue.title)
    expect(draft.question).toMatch(/Please confirm/)
    const rfi = await saveRfiDraft(project().id, draft, { kind: 'user', id: 'u-marcus-bell' })
    expect(rfi.status).toBe('Draft')
    expect(rfi.issueId).toBe(issue.id)
  })

  it('suggests who to book: skill and room, then people who know the job, then lightest load', () => {
    const user = (id: string) => ({ id, name: id }) as FreePerson['user']
    const c = (id: string, pct: number, skill = true, fits = true) => ({ user: user(id), projectedPct: pct, skillMatch: skill, fits }) as FreePerson
    expect(pickBooking([c('a', 40), c('b', 70)], () => false)?.userId).toBe('a')
    expect(pickBooking([c('a', 40), c('b', 70)], (id) => id === 'b')?.userId).toBe('b')
    expect(pickBooking([c('a', 20, false), c('b', 90)], () => false)?.userId).toBe('b')
    expect(pickBooking([c('a', 120, true, false)], () => false)).toBeNull()
    const req = read().assignmentRequests.find((r) => r.status === 'Pending')
    if (req) expect(buildBookingSuggestion(read(), req.id)?.reason).toMatch(/%/)
  })
})
