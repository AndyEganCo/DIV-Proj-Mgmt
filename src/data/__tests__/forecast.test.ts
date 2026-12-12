import { pinToday } from '@/lib/dates'
import { forecastCapacity, forecastProjects } from '../api'
import { read, resetDemo } from '../store'

const TODAY = '2026-12-12'

describe('portfolio forecast', () => {
  beforeEach(() => {
    pinToday(new Date(`${TODAY}T12:00:00`))
    resetDemo()
  })
  afterEach(() => pinToday(null))

  it('builds 13 weeks of free capacity per skill group', () => {
    const f = forecastCapacity(read(), TODAY)
    expect(f.weeks).toHaveLength(13)
    expect(f.weeks[0] > TODAY).toBe(true)
    for (const s of f.skills) {
      expect(s.weeks).toHaveLength(13)
      for (const c of s.weeks) expect(c.freeFte).toBeLessThanOrEqual(c.people)
    }
    expect(f.freePeople.every((p, i, a) => i === 0 || a[i - 1].freeDays >= p.freeDays)).toBe(true)
  })

  it('more bookings means less free time', () => {
    const db = structuredClone(read())
    const before = forecastCapacity(db, TODAY).skills.find((s) => s.key === 'programming')!
    const programmers = db.users.filter((u) => u.skills.includes('Programming'))
    programmers.forEach((u, i) =>
      db.assignments.push({
        ...db.assignments[0],
        id: `x-${i}`,
        userId: u.id,
        start: '2026-12-01',
        end: '2027-04-30',
        allocation: 100,
        status: 'Planned',
      }),
    )
    const after = forecastCapacity(db, TODAY).skills.find((s) => s.key === 'programming')!
    expect(after.avgFree).toBeLessThan(before.avgFree)
  })

  it('flags a project whose milestone is well behind pace', () => {
    const db = structuredClone(read())
    const p = db.projects.find((x) => (x.key ?? x.code) === 'P-1042')!
    db.milestones = db.milestones.filter((m) => m.projectId !== p.id)
    db.risks = db.risks.filter((r) => r.projectId !== p.id)
    db.shipments = []
    db.milestones.push({
      id: 'm-x',
      projectId: p.id,
      name: 'Rack build',
      start: '2026-11-12',
      target: '2026-12-12',
      percentComplete: 20,
      sortOrder: 1,
    })
    const f = forecastProjects(db, TODAY).find((x) => x.id === 'p-p-1042')!
    expect(f.slipDays).toBeGreaterThan(14)
    expect(f.level).toBe('Likely to slip')
    expect(f.reasons.join(' ')).toMatch(/Rack build is 20% done/)
    expect(f.forecast > f.planned).toBe(true)
  })

  it('a project on pace stays on plan', () => {
    const db = structuredClone(read())
    const p = db.projects.find((x) => (x.key ?? x.code) === 'P-1063')!
    db.milestones = db.milestones.filter((m) => m.projectId !== p.id)
    db.risks = db.risks.filter((r) => r.projectId !== p.id)
    db.shipments = []
    db.milestones.push({ id: 'm-y', projectId: p.id, name: 'IFC', start: '2026-11-12', target: '2026-12-12', percentComplete: 95, sortOrder: 1 })
    expect(forecastProjects(db, TODAY).find((x) => x.id === 'p-p-1063')!.level).toBe('On plan')
  })
})
