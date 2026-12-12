import { pinToday } from '@/lib/dates'
import { buildClientUpdate, daysSinceLastUpdate, listClientUpdates, sendClientUpdate, signInAs } from '../api'
import { read, resetDemo } from '../store'

const TODAY = '2026-12-12'

describe('weekly client update', () => {
  beforeEach(async () => {
    pinToday(new Date(`${TODAY}T12:00:00`))
    resetDemo()
    await signInAs('u-marcus-bell')
  })
  afterEach(() => pinToday(null))

  it('builds the email from the latest published report', () => {
    const db = read()
    const draft = buildClientUpdate(db, 'p-p-1042', 'u-marcus-bell')
    const report = db.statusReports.filter((r) => r.projectId === 'p-p-1042' && r.status === 'published').sort((a, b) => b.weekOf.localeCompare(a.weekOf))[0]
    expect(draft.blocked).toBeNull()
    expect(draft.statusReportId).toBe(report.id)
    expect(draft.subject).toContain('Grace Fellowship Worship Center: weekly update')
    expect(draft.body).toContain(report.narrative.summary.trim())
    expect(draft.body).toContain('Marcus Bell')
    expect(draft.body).not.toMatch(/[–—]/)
    expect(draft.recipients.length).toBeGreaterThan(0)
    expect(draft.lastSent?.id).toBe('cu-seed-1')
  })

  it('blocks when there is no published report', () => {
    const db = structuredClone(read())
    db.statusReports = []
    expect(buildClientUpdate(db, 'p-p-1042', 'u-marcus-bell').blocked).toMatch(/Publish a status report/)
  })

  it('sends to the client contacts by email and keeps history', async () => {
    const draft = buildClientUpdate(read(), 'p-p-1042', 'u-marcus-bell')
    await expect(sendClientUpdate('p-p-1042', { ...draft, toContactIds: [] })).rejects.toThrow('Pick at least one')
    await sendClientUpdate('p-p-1042', { subject: draft.subject, body: draft.body, toContactIds: draft.recipients.map((c) => c.id), statusReportId: draft.statusReportId })
    const email = read().outbox.find((o) => o.event === 'client.weeklyUpdate')!
    expect(email.channel).toBe('email')
    expect(email.to).toEqual(draft.recipients.map((c) => c.email))
    expect((await listClientUpdates('p-p-1042'))[0].subject).toBe(draft.subject)
    expect(daysSinceLastUpdate(read(), 'p-p-1042', TODAY)).toBe(0)
  })
})
