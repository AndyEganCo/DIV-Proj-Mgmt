import { buildSeed } from '../seed'

describe('demo seed', () => {
  const db = buildSeed()

  it('is deterministic', () => {
    expect(JSON.stringify(buildSeed().issues.map((i) => i.title))).toBe(JSON.stringify(db.issues.map((i) => i.title)))
  })

  it('has realistic volume', () => {
    expect(db.projects).toHaveLength(16)
    expect(db.teams).toHaveLength(8)
    expect(db.users.length).toBeGreaterThan(25)
    expect(db.issues.length).toBeGreaterThan(80)
    expect(db.assignments.length).toBeGreaterThan(150)
    expect(db.shipments.length).toBeGreaterThan(10)
    expect(db.revisions.length).toBeGreaterThan(30)
  })

  it('keeps referential integrity', () => {
    const userIds = new Set(db.users.map((u) => u.id))
    const projectIds = new Set(db.projects.map((p) => p.id))
    db.issues.forEach((i) => {
      expect(projectIds.has(i.projectId)).toBe(true)
      expect(userIds.has(i.ownerPmId)).toBe(true)
      if (i.assigneeId) expect(userIds.has(i.assigneeId)).toBe(true)
    })
    db.assignments.forEach((a) => {
      expect(userIds.has(a.userId)).toBe(true)
      if (a.projectId !== null) expect(projectIds.has(a.projectId)).toBe(true)
    })
    db.users.filter((u) => u.teamId).forEach((u) => expect(db.teams.some((t) => t.id === u.teamId)).toBe(true))
    db.documents.forEach((d) => expect(db.revisions.some((r) => r.id === d.currentRevisionId)).toBe(true))
  })

  it('sets closed date only on closed issues', () => {
    db.issues.forEach((i) => {
      const closed = i.status === 'Complete' || i.status === 'Cancelled'
      expect(Boolean(i.closedDate)).toBe(closed)
    })
  })

  it('numbers issues per project without gaps', () => {
    db.projects.forEach((p) => {
      const seqs = db.issues.filter((i) => i.projectId === p.id).map((i) => i.seq).sort((a, b) => a - b)
      expect(seqs).toEqual(seqs.map((_, idx) => idx + 1))
    })
  })
})
